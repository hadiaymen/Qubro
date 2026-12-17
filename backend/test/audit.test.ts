import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { env } from '../src/config/env.js';
import { sweepOnce } from '../src/services/sweeper.js';
import {
  correctResult,
  createSession,
  joinNode,
  resetDb,
  startTestServer,
  taskBody,
  testCapabilities,
  type TestServer,
} from './helpers.js';

/**
 * Regression tests for the QUBRO v2 backend/distributed-engine audit:
 * session cleanup, QR join races, task-state naming, duplicate-result
 * races, stop/results endpoints, socket payload/origin validation,
 * and HTTP hardening (413/400 JSON, security headers, create limit).
 */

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

describe('QR join validation', () => {
  it('concurrent duplicate joins from one device yield one node, no 500s', async () => {
    const session = await createSession(t.api);
    const joins = await Promise.all(
      Array.from({ length: 5 }, () =>
        t.api.post(`/api/sessions/${session.id}/join`).send({
          joinToken: session.joinToken,
          deviceFingerprint: 'same-phone',
          deviceLabel: 'Same phone',
          capabilities: testCapabilities,
        }),
      ),
    );
    for (const res of joins) expect([200, 201]).toContain(res.status);
    const nodeIds = new Set(joins.map((r) => r.body.node.id));
    expect(nodeIds.size).toBe(1);
    const rows = await t.server.prisma.node.findMany({ where: { sessionId: session.id } });
    expect(rows).toHaveLength(1);
  });

  it('multiple distinct devices can join one session', async () => {
    const session = await createSession(t.api);
    const a = await joinNode(t.api, session, 'phone-a');
    const b = await joinNode(t.api, session, 'phone-b');
    const c = await joinNode(t.api, session, 'phone-c');
    expect(new Set([a.nodeId, b.nodeId, c.nodeId]).size).toBe(3);
  });

  it('terminated sessions cannot be joined (410)', async () => {
    const session = await createSession(t.api);
    await t.api
      .delete(`/api/sessions/${session.id}`)
      .set('x-host-token', session.hostToken)
      .expect(204);
    await t.api
      .post(`/api/sessions/${session.id}/join`)
      .send({
        joinToken: session.joinToken,
        deviceFingerprint: 'late-phone',
        capabilities: testCapabilities,
      })
      .expect(410);
  });
});

describe('session lifecycle cleanup', () => {
  it('sweeper expires untouched sessions: tasks failed, nodes offline, join 410', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    expect(created.body.task.status).toBe('assigned');

    // Session TTL passes with nobody touching it again.
    await t.server.prisma.session.update({
      where: { id: session.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await sweepOnce({
      nodes: t.server.services.nodes,
      tasks: t.server.services.tasks,
      sessions: t.server.services.sessions,
      emitter: t.server.emitter,
    });

    const row = await t.server.prisma.session.findUnique({ where: { id: session.id } });
    expect(row?.status).toBe('expired');
    const task = await t.server.prisma.task.findUnique({
      where: { id: created.body.task.id },
    });
    expect(task?.status).toBe('failed');
    expect(task?.lastError).toBe('session expired');
    const node = await t.server.prisma.node.findUnique({ where: { id: nodeId } });
    expect(node?.status).toBe('offline');

    await t.api
      .post(`/api/sessions/${session.id}/join`)
      .send({
        joinToken: session.joinToken,
        deviceFingerprint: 'late-phone',
        capabilities: testCapabilities,
      })
      .expect(410);
  });

  it('overdue assigned tasks are requeued by the sweep (restart backstop)', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    // Simulate a lost ack timer (server restart): deadline in the past,
    // node offline so the task cannot immediately redispatch.
    await t.server.prisma.node.update({ where: { id: nodeId }, data: { status: 'offline' } });
    await t.server.prisma.task.update({
      where: { id: created.body.task.id },
      data: { deadline: new Date(Date.now() - 1000) },
    });
    await sweepOnce({
      nodes: t.server.services.nodes,
      tasks: t.server.services.tasks,
      sessions: t.server.services.sessions,
      emitter: t.server.emitter,
    });
    const task = await t.server.prisma.task.findUnique({
      where: { id: created.body.task.id },
    });
    // Spec state Reassigned == wire status 'requeued' (not 'pending').
    expect(task?.status).toBe('requeued');
    expect(task?.retryCount).toBe(1);
    expect(task?.nodeId).toBeNull();
  });
});

describe('task engine hardening', () => {
  it('rejects task creation when data does not match vertexCount', async () => {
    const session = await createSession(t.api);
    await joinNode(t.api, session, 'phone-1');
    const body = taskBody(session.id, 10);
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send({ ...body, vertexCount: 999 })
      .expect(400);
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send({ ...body, data: '!!!not-base64!!!' })
      .expect(400);
    const tasks = await t.server.prisma.task.findMany({ where: { sessionId: session.id } });
    expect(tasks).toHaveLength(0);
  });

  it('concurrent duplicate results: exactly one 200, the rest 409 (never 500)', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const body = taskBody(session.id, 20);
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(body)
      .expect(201);
    const result = await correctResult(nodeId, session.joinToken, body);
    const responses = await Promise.all([
      t.api.post(`/api/tasks/${created.body.task.id}/result`).send(result),
      t.api.post(`/api/tasks/${created.body.task.id}/result`).send(result),
      t.api.post(`/api/tasks/${created.body.task.id}/result`).send(result),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    const node = await t.server.prisma.node.findUnique({ where: { id: nodeId } });
    expect(node?.tasksCompleted).toBe(1);
    const results = await t.server.prisma.taskResult.findMany();
    expect(results).toHaveLength(1);
  });

  it('a late requeue never resurrects a completed task', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const body = taskBody(session.id, 10);
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(body)
      .expect(201);
    const result = await correctResult(nodeId, session.joinToken, body);
    await t.api.post(`/api/tasks/${created.body.task.id}/result`).send(result).expect(200);

    const completed = await t.server.prisma.task.findUnique({
      where: { id: created.body.task.id },
    });
    expect(completed?.status).toBe('completed');
    // Ack timer / disconnect cleanup firing after completion:
    const after = await t.server.services.tasks.requeueOrFail(completed!, 'late timeout');
    expect(after.status).toBe('completed');
    expect(after.retryCount).toBe(0);
  });

  it('heartbeat revival dispatches pending tasks to the revived node', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    await t.server.prisma.node.update({ where: { id: nodeId }, data: { status: 'offline' } });
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    expect(created.body.task.status).toBe('pending');

    await t.api
      .post(`/api/nodes/${nodeId}/heartbeat`)
      .send({ joinToken: session.joinToken })
      .expect(200);
    const task = await t.server.prisma.task.findUnique({
      where: { id: created.body.task.id },
    });
    expect(task?.status).toBe('assigned');
    expect(task?.nodeId).toBe(nodeId);
  });

  it('stop cancels unfinished tasks, keeps the session live, host-only', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    // Balanced cap is 2 concurrent: third task stays pending.
    for (let i = 0; i < 3; i++) {
      await t.api
        .post('/api/tasks')
        .set('x-host-token', session.hostToken)
        .send(taskBody(session.id, 10, i * 10))
        .expect(201);
    }
    await t.api
      .post(`/api/sessions/${session.id}/stop`)
      .set('x-host-token', session.joinToken)
      .expect(401);
    const stopped = await t.api
      .post(`/api/sessions/${session.id}/stop`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(stopped.body.cancelledTasks).toBe(3);

    const tasks = await t.api
      .get(`/api/sessions/${session.id}/tasks`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    for (const task of tasks.body.tasks) {
      expect(task.status).toBe('failed');
      expect(task.lastError).toBe('computation stopped by host');
    }
    // Session still live and a new computation can start in it.
    await t.api
      .get(`/api/sessions/${session.id}`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    const again = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    expect(again.body.task.status).toBe('assigned');
    expect(again.body.task.nodeId).toBe(nodeId);
  });

  it('results are readable after completion and survive node removal', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const body = taskBody(session.id, 10);
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(body)
      .expect(201);
    await t.api
      .post(`/api/tasks/${created.body.task.id}/claim`)
      .send({ nodeId, joinToken: session.joinToken })
      .expect(200);
    const result = await correctResult(nodeId, session.joinToken, body);
    await t.api.post(`/api/tasks/${created.body.task.id}/result`).send(result).expect(200);

    // Measured performance fields are exposed on the task.
    const tasks = await t.api
      .get(`/api/sessions/${session.id}/tasks`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(tasks.body.tasks[0].assignedAt).toBeTruthy();
    expect(tasks.body.tasks[0].startedAt).toBeTruthy();
    expect(tasks.body.tasks[0].durationMs).toBeGreaterThanOrEqual(0);

    await t.api.get(`/api/sessions/${session.id}/results`).expect(401);
    const listed = await t.api
      .get(`/api/sessions/${session.id}/results`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(listed.body.results).toHaveLength(1);
    expect(listed.body.results[0].data).toBe(result.data);
    expect(listed.body.results[0].nodeId).toBe(nodeId);

    await t.api
      .delete(`/api/nodes/${nodeId}`)
      .send({ hostToken: session.hostToken })
      .expect(204);
    const afterRemoval = await t.api
      .get(`/api/sessions/${session.id}/results`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(afterRemoval.body.results).toHaveLength(1);
    expect(afterRemoval.body.results[0].nodeId).toBeNull();
  });
});

describe('HTTP hardening', () => {
  it('oversized body is 413 JSON and malformed JSON is 400 JSON (not 500)', async () => {
    const session = await createSession(t.api);
    const huge = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send({ ...taskBody(session.id, 10), data: 'A'.repeat(11 * 1024 * 1024) });
    expect(huge.status).toBe(413);
    expect(huge.body.error.code).toBe('payload_too_large');

    const malformed = await t.api
      .post('/api/sessions')
      .set('Content-Type', 'application/json')
      .send('{not json');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('bad_request');
  });

  it('security headers and no-store on token-bearing responses', async () => {
    const res = await t.api.post('/api/sessions').send({}).expect(201);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('session creation has its own stricter per-IP rate limit', async () => {
    const mutable = env as { rateLimitCreateMax: number };
    const original = mutable.rateLimitCreateMax;
    mutable.rateLimitCreateMax = 3;
    const fresh = await startTestServer();
    try {
      for (let i = 0; i < 3; i++) {
        await fresh.api.post('/api/sessions').send({}).expect(201);
      }
      const limited = await fresh.api.post('/api/sessions').send({});
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('rate_limited');
    } finally {
      mutable.rateLimitCreateMax = original;
      await fresh.close();
    }
  });
});

describe('socket hardening', () => {
  it('rejects browser sockets from a foreign origin', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const socket = ioClient(t.baseUrl, {
      auth: { joinToken: session.joinToken, nodeId },
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { Origin: 'https://evil.example' },
    });
    openSockets.push(socket);
    const err = await new Promise<Error>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no connect_error')), 5000);
      socket.once('connect_error', (e: Error) => {
        clearTimeout(timer);
        resolve(e);
      });
      socket.once('connect', () => {
        clearTimeout(timer);
        reject(new Error('foreign-origin socket connected'));
      });
    });
    expect(err.message).toContain('origin');
  });

  it('malformed result payload is a client error, not an invalid result', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    expect(created.body.task.nodeId).toBe(nodeId);

    const socket = ioClient(t.baseUrl, {
      auth: { joinToken: session.joinToken, nodeId },
      transports: ['websocket'],
      reconnection: false,
    });
    openSockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    const errorPromise = new Promise<{ code: string }>((resolve) => {
      socket.once('error', resolve);
    });
    socket.emit('task:result', { taskId: created.body.task.id });
    const err = await errorPromise;
    expect(err.code).toBe('bad_request');

    const task = await t.server.prisma.task.findUnique({
      where: { id: created.body.task.id },
    });
    expect(task?.status).toBe('assigned');
    expect(task?.retryCount).toBe(0);
    const node = await t.server.prisma.node.findUnique({ where: { id: nodeId } });
    expect(node?.tasksFailed).toBe(0);
  });

  it('self-reported latency is clamped before scheduler scoring', () => {
    const nodes = t.server.services.nodes;
    nodes.recordLatency('n1', -99_999);
    expect(nodes.latencyMs('n1')).toBe(0);
    nodes.recordLatency('n1', 1e12);
    expect(nodes.latencyMs('n1')).toBe(60_000);
    nodes.recordLatency('n1', Number.NaN);
    expect(nodes.latencyMs('n1')).toBe(60_000);
  });
});
