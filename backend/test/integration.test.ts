import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/utils/tokens.js';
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

let t: TestServer;

beforeAll(async () => {
  t = await startTestServer();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await resetDb(t.server);
});

describe('health + session lifecycle', () => {
  it('GET /api/health reports ok with a live DB', async () => {
    const res = await t.api.get('/api/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db).toBe('ok');
  });

  it('creates a session with 256-bit tokens, storing only their hashes', async () => {
    const session = await createSession(t.api, { resourceMode: 'low', modelName: 'a.glb' });
    expect(session.code).toMatch(/^QUBRO-\d{5}$/);
    expect(session.joinToken.length).toBe(43);
    expect(session.hostToken.length).toBe(43);
    expect(session.joinToken).not.toBe(session.hostToken);

    const row = await t.server.prisma.session.findUnique({ where: { id: session.id } });
    expect(row?.joinTokenHash).toBe(hashToken(session.joinToken));
    expect(row?.hostTokenHash).toBe(hashToken(session.hostToken));
    expect(row?.resourceMode).toBe('low');
    // TTL default 2 h
    const ttlMs = (row?.expiresAt.getTime() ?? 0) - (row?.createdAt.getTime() ?? 0);
    expect(Math.abs(ttlMs - 2 * 60 * 60 * 1000)).toBeLessThan(5000);
  });

  it('rejects an invalid create-session body (Zod)', async () => {
    await t.api.post('/api/sessions').send({ resourceMode: 'turbo' }).expect(400);
    await t.api
      .post('/api/sessions')
      .send({ transform: { type: 'scale' } })
      .expect(400);
  });

  it('GET session requires a valid host or join token', async () => {
    const session = await createSession(t.api);
    await t.api.get(`/api/sessions/${session.id}`).expect(401);
    await t.api
      .get(`/api/sessions/${session.id}`)
      .set('x-host-token', 'wrong-token-wrong-token-wrong-token-000')
      .expect(401);
    const byHost = await t.api
      .get(`/api/sessions/${session.id}`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(byHost.body.session.id).toBe(session.id);
    await t.api
      .get(`/api/sessions/${session.id}`)
      .set('x-join-token', session.joinToken)
      .expect(200);
  });

  it('expired sessions reject joins and reads with 410', async () => {
    const session = await createSession(t.api);
    await t.server.prisma.session.update({
      where: { id: session.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await t.api
      .post(`/api/sessions/${session.id}/join`)
      .send({
        joinToken: session.joinToken,
        deviceFingerprint: 'phone-1',
        capabilities: testCapabilities,
      })
      .expect(410);
    await t.api
      .get(`/api/sessions/${session.id}`)
      .set('x-host-token', session.hostToken)
      .expect(410);
  });

  it('DELETE session revokes it (host token required, then 410)', async () => {
    const session = await createSession(t.api);
    await t.api.delete(`/api/sessions/${session.id}`).expect(401);
    await t.api
      .delete(`/api/sessions/${session.id}`)
      .set('x-join-token', session.joinToken)
      .expect(401);
    await t.api
      .delete(`/api/sessions/${session.id}`)
      .set('x-host-token', session.hostToken)
      .expect(204);
    await t.api
      .post(`/api/sessions/${session.id}/join`)
      .send({
        joinToken: session.joinToken,
        deviceFingerprint: 'phone-1',
        capabilities: testCapabilities,
      })
      .expect(410);
  });
});

describe('node registration', () => {
  it('joins a node and lists it', async () => {
    const session = await createSession(t.api);
    const { nodeId, deduped } = await joinNode(t.api, session, 'phone-1');
    expect(deduped).toBe(false);
    const res = await t.api
      .get(`/api/sessions/${session.id}/nodes`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(res.body.nodes).toHaveLength(1);
    expect(res.body.nodes[0].id).toBe(nodeId);
    expect(res.body.nodes[0].status).toBe('online');
  });

  it('duplicate registration returns the same node (one record)', async () => {
    const session = await createSession(t.api);
    const first = await joinNode(t.api, session, 'phone-1');
    const second = await joinNode(t.api, session, 'phone-1');
    expect(second.nodeId).toBe(first.nodeId);
    expect(second.deduped).toBe(true);
    const count = await t.server.prisma.node.count({ where: { sessionId: session.id } });
    expect(count).toBe(1);
  });

  it('rejects a join with a wrong token', async () => {
    const session = await createSession(t.api);
    await t.api
      .post(`/api/sessions/${session.id}/join`)
      .send({
        joinToken: 'wrong-token-wrong-token-wrong-token-0000',
        deviceFingerprint: 'phone-1',
        capabilities: testCapabilities,
      })
      .expect(401);
  });

  it('heartbeat updates lastHeartbeat and requires the join token', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    await t.server.prisma.node.update({
      where: { id: nodeId },
      data: { lastHeartbeat: new Date(Date.now() - 60_000), status: 'offline' },
    });
    await t.api
      .post(`/api/nodes/${nodeId}/heartbeat`)
      .send({ joinToken: 'wrong-token-wrong-token-wrong-token-0000' })
      .expect(401);
    const res = await t.api
      .post(`/api/nodes/${nodeId}/heartbeat`)
      .send({ joinToken: session.joinToken })
      .expect(200);
    expect(res.body.node.status).toBe('online');
    expect(new Date(res.body.node.lastHeartbeat).getTime()).toBeGreaterThan(Date.now() - 5000);
  });
});

describe('task engine over REST', () => {
  it('create task requires the host token', async () => {
    const session = await createSession(t.api);
    await t.api.post('/api/tasks').send(taskBody(session.id)).expect(401);
    await t.api
      .post('/api/tasks')
      .set('x-join-token', session.joinToken)
      .send(taskBody(session.id))
      .expect(401);
  });

  it('assigns a task to a joined node; claim + correct result completes it', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const body = taskBody(session.id, 100);
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(body)
      .expect(201);
    const taskId = created.body.task.id;
    expect(created.body.task.status).toBe('assigned');
    expect(created.body.task.nodeId).toBe(nodeId);

    const claimed = await t.api
      .post(`/api/tasks/${taskId}/claim`)
      .send({ nodeId, joinToken: session.joinToken })
      .expect(200);
    expect(claimed.body.task.status).toBe('processing');
    expect(claimed.body.payload.vertexCount).toBe(100);

    const result = await correctResult(nodeId, session.joinToken, body);
    const submitted = await t.api
      .post(`/api/tasks/${taskId}/result`)
      .send(result)
      .expect(200);
    expect(submitted.body.validated).toBe(true);
    expect(submitted.body.task.status).toBe('completed');

    const row = await t.server.prisma.task.findUnique({
      where: { id: taskId },
      include: { result: true },
    });
    expect(row?.status).toBe('completed');
    expect(row?.result?.validated).toBe(true);
    expect(row?.result?.checksum).toBe(result.checksum);

    // Duplicate result submission is rejected.
    await t.api.post(`/api/tasks/${taskId}/result`).send(result).expect(409);
  });

  it('rejects a result from a node the task is not assigned to', async () => {
    const session = await createSession(t.api);
    const a = await joinNode(t.api, session, 'phone-a');
    const body = taskBody(session.id, 50);
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(body)
      .expect(201);
    expect(created.body.task.nodeId).toBe(a.nodeId);
    const b = await joinNode(t.api, session, 'phone-b');
    const result = await correctResult(b.nodeId, session.joinToken, body);
    await t.api.post(`/api/tasks/${created.body.task.id}/result`).send(result).expect(403);
  });

  it('invalid result requeues to a different node, which can then complete it', async () => {
    const session = await createSession(t.api);
    const a = await joinNode(t.api, session, 'phone-a');
    const b = await joinNode(t.api, session, 'phone-b');
    const body = taskBody(session.id, 50);
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(body)
      .expect(201);
    const taskId = created.body.task.id;
    const firstNode = created.body.task.nodeId as string;
    const otherNode = firstNode === a.nodeId ? b.nodeId : a.nodeId;

    const bad = await correctResult(firstNode, session.joinToken, body);
    bad.checksum = '0'.repeat(64);
    const rejected = await t.api.post(`/api/tasks/${taskId}/result`).send(bad).expect(200);
    expect(rejected.body.validated).toBe(false);
    // Requeued and redispatched to the other node (failed node excluded).
    expect(rejected.body.task.status).toBe('assigned');
    expect(rejected.body.task.nodeId).toBe(otherNode);
    expect(rejected.body.task.retryCount).toBe(1);

    const good = await correctResult(otherNode, session.joinToken, body);
    const done = await t.api.post(`/api/tasks/${taskId}/result`).send(good).expect(200);
    expect(done.body.task.status).toBe('completed');
  });

  it('concurrent task creation assigns each task to exactly one node (no duplicate assignment)', async () => {
    // Regression: concurrent POST /api/tasks calls (the host's Promise.all
    // distribution) each ran dispatchPending over the same pending list and
    // assignTask had no status guard, so one task was assigned to several
    // nodes (duplicate task:assigned activity rows, retry 0) and batches
    // were duplicate-executed.
    const session = await createSession(t.api); // balanced: 2 tasks/node
    for (let i = 0; i < 5; i++) await joinNode(t.api, session, `phone-${i}`);

    const taskCount = 9;
    const created = await Promise.all(
      Array.from({ length: taskCount }, (_, i) =>
        t.api
          .post('/api/tasks')
          .set('x-host-token', session.hostToken)
          .send(taskBody(session.id, 100, i * 100))
          .expect(201),
      ),
    );
    const taskIds = created.map((r) => r.body.task.id as string);
    expect(new Set(taskIds).size).toBe(taskCount);

    // Exactly one assignment event per task, however the dispatchers raced.
    const logs = await t.server.prisma.activityLog.findMany({
      where: { sessionId: session.id, type: 'task:assigned' },
    });
    expect(logs).toHaveLength(taskCount);
    const assignedTaskIds = logs.map((l) => l.message.split(' ')[1]);
    expect(new Set(assignedTaskIds).size).toBe(taskCount);
    expect(new Set(assignedTaskIds)).toEqual(new Set(taskIds));

    // Every task ended up assigned to exactly one node.
    const rows = await t.server.prisma.task.findMany({ where: { sessionId: session.id } });
    expect(rows).toHaveLength(taskCount);
    for (const row of rows) {
      expect(row.status).toBe('assigned');
      expect(row.nodeId).not.toBeNull();
      expect(row.retryCount).toBe(0);
    }
    // Balanced cap (2 concurrent tasks/node) also holds under the race:
    // dispatchers must not overfill one node from a stale load snapshot.
    const perNode = new Map<string, number>();
    for (const row of rows) perNode.set(row.nodeId!, (perNode.get(row.nodeId!) ?? 0) + 1);
    for (const count of perNode.values()) expect(count).toBeLessThanOrEqual(2);
  });

  it('respects the Low resource-mode concurrency cap', async () => {
    const session = await createSession(t.api, { resourceMode: 'low' });
    await joinNode(t.api, session, 'phone-1');
    const first = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 100, 0))
      .expect(201);
    const second = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 100, 100))
      .expect(201);
    expect(first.body.task.status).toBe('assigned');
    // Low = 1 concurrent task per node, so the second stays pending.
    expect(second.body.task.status).toBe('pending');
  });

  it('deleting a node requeues its unfinished tasks to remaining nodes', async () => {
    const session = await createSession(t.api);
    const a = await joinNode(t.api, session, 'phone-a');
    const body = taskBody(session.id, 50);
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(body)
      .expect(201);
    expect(created.body.task.nodeId).toBe(a.nodeId);
    const b = await joinNode(t.api, session, 'phone-b');

    await t.api
      .delete(`/api/nodes/${a.nodeId}`)
      .send({ hostToken: session.hostToken })
      .expect(204);

    const tasks = await t.api
      .get(`/api/sessions/${session.id}/tasks`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(tasks.body.tasks[0].status).toBe('assigned');
    expect(tasks.body.tasks[0].nodeId).toBe(b.nodeId);
    expect(tasks.body.tasks[0].retryCount).toBe(1);
  });

  it('fails a task after the retry cap and surfaces it as failed', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t.api, session, 'phone-1');
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    const taskId = created.body.task.id;
    // Drive requeueOrFail directly (ack-timeout path) past the cap of 3.
    for (let i = 0; i < 4; i++) {
      const task = await t.server.prisma.task.findUnique({ where: { id: taskId } });
      if (!task || task.status === 'failed') break;
      await t.server.services.tasks.requeueOrFail(task, 'test timeout');
    }
    const row = await t.server.prisma.task.findUnique({ where: { id: taskId } });
    expect(row?.status).toBe('failed');
    expect(row?.nodeId).toBeNull();
    void nodeId;
  });

  it('ack timeout requeues an unacknowledged task', async () => {
    const session = await createSession(t.api);
    await joinNode(t.api, session, 'phone-1');
    process.env.TASK_ACK_TIMEOUT_MS = '300';
    try {
      const created = await t.api
        .post('/api/tasks')
        .set('x-host-token', session.hostToken)
        .send(taskBody(session.id, 10))
        .expect(201);
      expect(created.body.task.status).toBe('assigned');
      // Wait past the ack timeout; the task must be requeued (retry 1)
      // and redispatched to the same (only) node.
      await new Promise((r) => setTimeout(r, 700));
      const row = await t.server.prisma.task.findUnique({
        where: { id: created.body.task.id },
      });
      expect(row?.retryCount).toBeGreaterThanOrEqual(1);
    } finally {
      process.env.TASK_ACK_TIMEOUT_MS = '60000';
    }
  });

  it('writes activity log rows for session/node/task transitions', async () => {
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

    const logs = await t.server.prisma.activityLog.findMany({
      where: { sessionId: session.id },
      orderBy: { createdAt: 'asc' },
    });
    const types = logs.map((l) => l.type);
    expect(types).toContain('session:created');
    expect(types).toContain('node:joined');
    expect(types).toContain('task:created');
    expect(types).toContain('task:assigned');
    expect(types).toContain('task:completed');
  });
});
