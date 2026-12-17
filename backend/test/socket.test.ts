import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { sweepOnce } from '../src/services/sweeper.js';
import {
  correctResult,
  createSession,
  joinNode,
  resetDb,
  sleep,
  startTestServer,
  taskBody,
  type TestServer,
} from './helpers.js';

let t: TestServer;
const openSockets: Socket[] = [];

beforeAll(async () => {
  t = await startTestServer();
});
afterAll(async () => {
  for (const s of openSockets) s.disconnect();
  await t.close();
});
beforeEach(async () => {
  for (const s of openSockets) s.disconnect();
  openSockets.length = 0;
  await resetDb(t.server);
});

function connect(auth: Record<string, string>): Socket {
  const socket = ioClient(t.baseUrl, { auth, transports: ['websocket'], reconnection: false });
  openSockets.push(socket);
  return socket;
}

function waitFor(socket: Socket, event: string, timeoutMs = 5000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timed out waiting for ${event}`)),
      timeoutMs,
    );
    socket.once(event, (data: unknown) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

async function connected(socket: Socket): Promise<void> {
  if (socket.connected) return;
  await waitFor(socket, 'connect');
}

describe('socket gateway', () => {
  it('rejects sockets with a bad token', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t, session, 'phone-1', { connectSocket: false });
    const bad = connect({ joinToken: 'wrong-token-wrong-token-wrong-token-0000', nodeId });
    const err = (await waitFor(bad, 'connect_error')) as Error;
    expect(err.message).toMatch(/unauthorized/);
  });

  it('join → assign → result flow over sockets, host sees completion', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t, session, 'phone-1', { connectSocket: false });

    const host = connect({ hostToken: session.hostToken, sessionId: session.id });
    await connected(host);
    const node = connect({ joinToken: session.joinToken, nodeId });
    await connected(node);

    const assignedPromise = waitFor(node, 'task:assigned') as Promise<{
      task: { taskId: string; vertexCount: number };
    }>;
    const body = taskBody(session.id, 64);
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(body)
      .expect(201);
    const assigned = await assignedPromise;
    expect(assigned.task.taskId).toBe(created.body.task.id);
    expect(assigned.task.vertexCount).toBe(64);

    const completedPromise = waitFor(host, 'task:completed') as Promise<{
      task: { id: string; status: string };
      result: { checksum: string };
    }>;
    const result = await correctResult(nodeId, session.joinToken, body);
    node.emit('task:result', { taskId: created.body.task.id, ...result });
    const completed = await completedPromise;
    expect(completed.task.id).toBe(created.body.task.id);
    expect(completed.task.status).toBe('completed');
    expect(completed.result.checksum).toBe(result.checksum);
  });

  it('node disconnect redistributes its unfinished tasks to another node', async () => {
    const session = await createSession(t.api);
    const a = await joinNode(t, session, 'phone-a', { connectSocket: false });
    const b = await joinNode(t, session, 'phone-b', { connectSocket: false });

    const socketA = connect({ joinToken: session.joinToken, nodeId: a.nodeId });
    await connected(socketA);
    const socketB = connect({ joinToken: session.joinToken, nodeId: b.nodeId });
    await connected(socketB);

    // Balanced mode = 2 concurrent per node; create 4 tasks so both nodes
    // hold work, then disconnect whichever node holds a task.
    const taskIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const created = await t.api
        .post('/api/tasks')
        .set('x-host-token', session.hostToken)
        .send(taskBody(session.id, 10, i * 10))
        .expect(201);
      taskIds.push(created.body.task.id);
    }
    const before = await t.server.prisma.task.findMany({ where: { sessionId: session.id } });
    const aTasks = before.filter((x) => x.nodeId === a.nodeId);
    const bTasks = before.filter((x) => x.nodeId === b.nodeId);
    expect(aTasks.length + bTasks.length).toBe(4);
    expect(aTasks.length).toBeGreaterThan(0);
    expect(bTasks.length).toBeGreaterThan(0);

    // Complete B's tasks so B has free capacity, then drop A.
    for (const task of bTasks) {
      const body = taskBody(session.id, 10, task.vertexOffset);
      const result = await correctResult(b.nodeId, session.joinToken, body);
      await t.api.post(`/api/tasks/${task.id}/result`).send(result).expect(200);
    }

    const reassigned = waitFor(socketB, 'task:assigned', 8000);
    socketA.disconnect();
    await reassigned;
    await sleep(300);

    const after = await t.server.prisma.task.findMany({ where: { sessionId: session.id } });
    const nodeARow = await t.server.prisma.node.findUnique({ where: { id: a.nodeId } });
    expect(nodeARow?.status).toBe('offline');
    // A's unfinished tasks moved to B (retryCount bumped), none lost.
    for (const task of aTasks) {
      const row = after.find((x) => x.id === task.id);
      expect(row?.nodeId).toBe(b.nodeId);
      expect(row?.status).toBe('assigned');
      expect(row?.retryCount).toBe(1);
    }
  });

  it('heartbeat sweeper marks stale nodes offline and requeues their tasks', async () => {
    const session = await createSession(t.api);
    const a = await joinNode(t, session, 'phone-a', );
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    expect(created.body.task.nodeId).toBe(a.nodeId);
    const b = await joinNode(t, session, 'phone-b', );

    // Simulate 3 missed heartbeats (45 s) for node A.
    await t.server.prisma.node.update({
      where: { id: a.nodeId },
      data: { lastHeartbeat: new Date(Date.now() - 46_000) },
    });
    const swept = await sweepOnce({
      nodes: t.server.services.nodes,
      tasks: t.server.services.tasks,
      emitter: t.server.emitter,
    });
    expect(swept).toBe(1);

    const nodeARow = await t.server.prisma.node.findUnique({ where: { id: a.nodeId } });
    expect(nodeARow?.status).toBe('offline');
    const task = await t.server.prisma.task.findUnique({
      where: { id: created.body.task.id },
    });
    expect(task?.nodeId).toBe(b.nodeId);
    expect(task?.status).toBe('assigned');
    expect(task?.retryCount).toBe(1);
  });

  it('session end emits session:ended and drops sockets', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t, session, 'phone-1', { connectSocket: false });
    const host = connect({ hostToken: session.hostToken, sessionId: session.id });
    await connected(host);
    const node = connect({ joinToken: session.joinToken, nodeId });
    await connected(node);

    const endedPromise = waitFor(host, 'session:ended');
    await t.api
      .delete(`/api/sessions/${session.id}`)
      .set('x-host-token', session.hostToken)
      .expect(204);
    const ended = (await endedPromise) as { sessionId: string };
    expect(ended.sessionId).toBe(session.id);
    await sleep(200);
    expect(node.connected).toBe(false);
  });
});
