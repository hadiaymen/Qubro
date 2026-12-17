import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import { API_URL, getNodes, getTasks, waitFor } from './helpers';

/**
 * Negative case (spec §17): an invalid result — tampered vertex data with
 * a checksum that MATCHES the tampered bytes, so the checksum check alone
 * passes — must be rejected by the backend's spot-check, the task
 * requeued to a DIFFERENT node (the offending node is excluded), and the
 * honest node's correct result then completes it.
 *
 * Driven over the real REST + Socket.IO contracts with two simulated
 * socket nodes (a browser node runs the honest worker and cannot be made
 * to lie without modifying app code, which this suite must not do).
 * The final result data is compared independently in this test against a
 * local execution of the same transform.
 */
const CAPS = {
  webWorker: true,
  webAssembly: true,
  webGpu: false,
  hardwareConcurrency: 4,
  deviceMemoryGb: null,
  batteryLevel: null,
  batteryCharging: null,
  online: true,
};

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
function f32ToB64(v: Float32Array): string {
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
}
function b64ToF32(b64: string): Float32Array {
  const buf = Buffer.from(b64, 'base64');
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

interface Assignment {
  task: { taskId: string; vertexCount: number; data: string; transform: unknown };
  deadline?: string;
}

test('invalid result (tampered data, matching checksum) is rejected and the task requeued to another node', async () => {
  const sockets: Socket[] = [];
  let sessionId = '';
  let hostToken = '';
  try {
    // --- session + two nodes via REST ---
    const created = await fetch(`${API_URL}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resourceMode: 'balanced',
        modelName: 'e2e-negative.glb',
        vertexCount: 3_000,
        transform: { type: 'scale', scale: [1.5, 1.5, 1.5] },
      }),
    }).then(async (r) => {
      expect(r.status).toBe(201);
      return r.json() as Promise<{ session: { id: string }; joinToken: string; hostToken: string }>;
    });
    sessionId = created.session.id;
    hostToken = created.hostToken;
    const { joinToken } = created;

    const joinNode = async (label: string) => {
      const r = await fetch(`${API_URL}/api/sessions/${sessionId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          joinToken,
          deviceFingerprint: `e2e-${label}-${Date.now()}`,
          deviceLabel: label,
          capabilities: CAPS,
          deviceInfo: {
            browser: 'Chromium', browserVersion: '131', operatingSystem: 'Linux',
            platform: 'Linux', deviceType: 'mobile', networkType: null,
            language: 'en-IN', timezone: 'Asia/Kolkata',
            screen: { width: 390, height: 844, pixelRatio: 2 },
          },
        }),
      });
      expect(r.status).toBe(201);
      return (await r.json()) as { node: { id: string } };
    };
    const nodeA = (await joinNode('sim-node-A')).node;
    const nodeB = (await joinNode('sim-node-B')).node;

    // --- sockets: host observer + both nodes, assignments queued ---
    const assignments = new Map<string, Assignment[]>();
    const connect = (auth: Record<string, string>, nodeId?: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = io(API_URL, { transports: ['websocket'], auth, reconnection: false, timeout: 10_000 });
        sockets.push(s);
        if (nodeId) {
          assignments.set(nodeId, []);
          s.on('task:assigned', (p: Assignment) => assignments.get(nodeId)!.push(p));
        }
        s.on('connect', () => resolve(s));
        s.on('connect_error', reject);
      });
    const hostSocket = await connect({ hostToken, sessionId });
    const completedEvents: Array<{ task: { id: string }; result: { nodeId: string; data: string } }> = [];
    hostSocket.on('task:completed', (p) => completedEvents.push(p));
    const socketByNode = new Map<string, Socket>([
      [nodeA.id, await connect({ joinToken, nodeId: nodeA.id }, nodeA.id)],
      [nodeB.id, await connect({ joinToken, nodeId: nodeB.id }, nodeB.id)],
    ]);

    // --- one task: 3,000 vertices, scale 1.5 ---
    const input = new Float32Array(3_000 * 3);
    for (let i = 0; i < input.length; i++) input[i] = Math.sin(i * 0.001) * 2;
    const expected = new Float32Array(input.length);
    for (let i = 0; i < input.length; i++) expected[i] = input[i] * 1.5;

    const taskRes = await fetch(`${API_URL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-host-token': hostToken },
      body: JSON.stringify({
        sessionId,
        vertexOffset: 0,
        vertexCount: 3_000,
        transform: { type: 'scale', scale: [1.5, 1.5, 1.5] },
        data: f32ToB64(input),
      }),
    });
    expect(taskRes.status).toBe(201);
    const task = ((await taskRes.json()) as { task: { id: string } }).task;

    // Whichever node the scheduler picked becomes the liar.
    const first = await waitFor('initial task assignment', async () => {
      for (const [nodeId, list] of assignments) {
        if (list.length > 0) return { nodeId, assignment: list[0] };
      }
      return null;
    });
    const liarId = first.nodeId;
    const honestId = liarId === nodeA.id ? nodeB.id : nodeA.id;
    expect(first.assignment.task.taskId).toBe(task.id);
    console.log(`[negative] task assigned to node ${liarId.slice(0, 8)}… (will submit tampered result)`);

    // --- tampered result: every vertex +10, checksum over the tampered bytes ---
    const tampered = new Float32Array(expected.length);
    for (let i = 0; i < expected.length; i++) tampered[i] = expected[i] + 10;
    const liarSocket = socketByNode.get(liarId)!;
    const ackPromise = new Promise<{ task: { status: string; retryCount: number; nodeId: string | null }; validated: boolean }>(
      (resolve) => liarSocket.once('task:result:ack', resolve),
    );
    liarSocket.emit('task:result', {
      taskId: task.id,
      joinToken,
      vertexCount: 3_000,
      checksum: sha256Hex(new Uint8Array(tampered.buffer)),
      data: f32ToB64(tampered),
    });
    const ack = await ackPromise;
    console.log(
      `[negative] tampered result ack: validated=${ack.validated} status=${ack.task.status} retryCount=${ack.task.retryCount}`,
    );
    expect(ack.validated, 'tampered result must NOT validate').toBe(false);
    expect(ack.task.retryCount, 'task must be requeued (retryCount 1)').toBe(1);
    expect(ack.task.status).not.toBe('completed');

    // --- requeued to the OTHER node (liar excluded), honest result completes ---
    const second = await waitFor('reassignment to the honest node', async () => {
      const list = assignments.get(honestId)!;
      return list.length > 0 ? list[0] : null;
    });
    expect(second.task.taskId).toBe(task.id);
    const honestSocket = socketByNode.get(honestId)!;
    const ack2Promise = new Promise<{ task: { status: string; retryCount: number }; validated: boolean }>(
      (resolve) => honestSocket.once('task:result:ack', resolve),
    );
    honestSocket.emit('task:result', {
      taskId: task.id,
      joinToken,
      vertexCount: 3_000,
      checksum: sha256Hex(new Uint8Array(expected.buffer)),
      data: f32ToB64(expected),
    });
    const ack2 = await ack2Promise;
    expect(ack2.validated).toBe(true);
    expect(ack2.task.status).toBe('completed');
    expect(ack2.task.retryCount).toBe(1);

    // --- host received the validated result; verify it independently ---
    await waitFor('host task:completed event', async () =>
      completedEvents.length > 0 ? completedEvents[0] : null,
    );
    expect(completedEvents).toHaveLength(1);
    expect(completedEvents[0].result.nodeId).toBe(honestId);
    const returned = b64ToF32(completedEvents[0].result.data);
    let maxDiff = 0;
    for (let i = 0; i < expected.length; i++) maxDiff = Math.max(maxDiff, Math.abs(returned[i] - expected[i]));
    console.log(`[negative] honest result vs local execution max diff = ${maxDiff}`);
    expect(maxDiff).toBeLessThanOrEqual(1e-5);

    const tasks = await getTasks(sessionId, joinToken);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].status).toBe('completed');
    expect(tasks[0].retryCount).toBe(1);
    expect(tasks[0].nodeId).toBe(honestId);
    const nodes = await getNodes(sessionId, joinToken);
    expect(nodes.find((n) => n.id === liarId)?.tasksFailed).toBe(1);
    expect(nodes.find((n) => n.id === honestId)?.tasksCompleted).toBe(1);
  } finally {
    for (const s of sockets) s.disconnect();
    if (sessionId && hostToken) {
      await fetch(`${API_URL}/api/sessions/${sessionId}`, {
        method: 'DELETE',
        headers: { 'x-host-token': hostToken },
      }).catch(() => undefined);
    }
  }
});
