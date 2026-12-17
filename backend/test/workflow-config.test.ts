import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createSession,
  joinNode,
  resetDb,
  sleep,
  startTestServer,
  taskBody,
  type TestServer,
} from './helpers.js';

/**
 * SPEC-V5 workflow configuration: minimumNodes (connected nodes required
 * before the first task; default 1, 0 = legacy queue-before-join) and
 * preparationSeconds (default 45), settable at creation and via the
 * host-only PATCH /api/sessions/:id/workflow until tasks exist.
 *
 * Note: the createSession() test helper defaults minimumNodes to 0 to
 * preserve pre-v5 queue-before-join tests, so default-value assertions
 * here POST /api/sessions directly.
 */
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

describe('workflow config: creation defaults and persistence', () => {
  it('defaults to minimumNodes=1 and preparationSeconds=45', async () => {
    const res = await t.api.post('/api/sessions').send({}).expect(201);
    expect(res.body.session.minimumNodes).toBe(1);
    expect(res.body.session.preparationSeconds).toBe(45);

    const row = await t.server.prisma.session.findUnique({
      where: { id: res.body.session.id },
    });
    expect(row?.minimumNodes).toBe(1);
    expect(row?.preparationSeconds).toBe(45);

    const got = await t.api
      .get(`/api/sessions/${res.body.session.id}`)
      .set('x-host-token', res.body.hostToken)
      .expect(200);
    expect(got.body.session.minimumNodes).toBe(1);
    expect(got.body.session.preparationSeconds).toBe(45);
  });

  it('persists a custom minimumNodes/preparationSeconds', async () => {
    const session = await createSession(t.api, { minimumNodes: 3, preparationSeconds: 90 });
    expect(session.session.minimumNodes).toBe(3);
    expect(session.session.preparationSeconds).toBe(90);

    const row = await t.server.prisma.session.findUnique({ where: { id: session.id } });
    expect(row?.minimumNodes).toBe(3);
    expect(row?.preparationSeconds).toBe(90);

    const got = await t.api
      .get(`/api/sessions/${session.id}`)
      .set('x-join-token', session.joinToken)
      .expect(200);
    expect(got.body.session.minimumNodes).toBe(3);
    expect(got.body.session.preparationSeconds).toBe(90);
  });

  it('accepts boundary values (0/20 nodes, 0/300 seconds)', async () => {
    const legacy = await createSession(t.api, { minimumNodes: 0, preparationSeconds: 0 });
    expect(legacy.session.minimumNodes).toBe(0);
    expect(legacy.session.preparationSeconds).toBe(0);

    const max = await createSession(t.api, { minimumNodes: 20, preparationSeconds: 300 });
    expect(max.session.minimumNodes).toBe(20);
    expect(max.session.preparationSeconds).toBe(300);
  });

  it('rejects invalid workflow values on create', async () => {
    const invalidBodies: Record<string, unknown>[] = [
      { minimumNodes: -1 },
      { minimumNodes: 21 },
      { minimumNodes: 1.5 },
      { minimumNodes: '2' },
      { preparationSeconds: -1 },
      { preparationSeconds: 301 },
      { preparationSeconds: 44.5 },
      { preparationSeconds: '45' },
    ];
    for (const body of invalidBodies) {
      await t.api.post('/api/sessions').send(body).expect(400);
    }
    expect(await t.server.prisma.session.count()).toBe(0);
  });
});

describe('workflow config: PATCH /api/sessions/:id/workflow', () => {
  it('updates config before any tasks exist, field by field', async () => {
    const session = await createSession(t.api, { minimumNodes: 2, preparationSeconds: 45 });

    const onlyMinimum = await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.hostToken)
      .send({ minimumNodes: 1 })
      .expect(200);
    expect(onlyMinimum.body.session.minimumNodes).toBe(1);
    // Untouched field keeps its previous value.
    expect(onlyMinimum.body.session.preparationSeconds).toBe(45);

    const onlyPreparation = await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.hostToken)
      .send({ preparationSeconds: 120 })
      .expect(200);
    expect(onlyPreparation.body.session.minimumNodes).toBe(1);
    expect(onlyPreparation.body.session.preparationSeconds).toBe(120);

    const row = await t.server.prisma.session.findUnique({ where: { id: session.id } });
    expect(row?.minimumNodes).toBe(1);
    expect(row?.preparationSeconds).toBe(120);
  });

  it('is host-only and validates the body', async () => {
    const session = await createSession(t.api, { minimumNodes: 2 });

    // No token, and the join token is not a host token.
    await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .send({ minimumNodes: 1 })
      .expect(401);
    await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.joinToken)
      .send({ minimumNodes: 1 })
      .expect(401);

    // Empty body and out-of-range / non-integer values are 400s.
    for (const body of [
      {},
      { minimumNodes: -1 },
      { minimumNodes: 21 },
      { minimumNodes: 0.5 },
      { preparationSeconds: 301 },
      { preparationSeconds: -5 },
    ]) {
      await t.api
        .patch(`/api/sessions/${session.id}/workflow`)
        .set('x-host-token', session.hostToken)
        .send(body)
        .expect(400);
    }

    const row = await t.server.prisma.session.findUnique({ where: { id: session.id } });
    expect(row?.minimumNodes).toBe(2);
    expect(row?.preparationSeconds).toBe(45);
  });

  it('rejects updates once tasks exist (409) and leaves config unchanged', async () => {
    // minimumNodes=0 (legacy) so the first task can queue with no nodes.
    const session = await createSession(t.api, { minimumNodes: 0, preparationSeconds: 45 });
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id))
      .expect(201);

    const res = await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.hostToken)
      .send({ minimumNodes: 2, preparationSeconds: 10 })
      .expect(409);
    expect(res.body.error.message).toMatch(/cannot be changed after processing tasks/);

    const row = await t.server.prisma.session.findUnique({ where: { id: session.id } });
    expect(row?.minimumNodes).toBe(0);
    expect(row?.preparationSeconds).toBe(45);
  });

  it('rejects updates for an ended session', async () => {
    const session = await createSession(t.api, { minimumNodes: 2 });
    await t.api
      .delete(`/api/sessions/${session.id}`)
      .set('x-host-token', session.hostToken)
      .expect(204);
    await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.hostToken)
      .send({ minimumNodes: 1 })
      .expect(410);
  });
});

describe('workflow config: first-task minimum-node gate', () => {
  it('blocks the first task below the minimum, allows it at the minimum', async () => {
    const session = await createSession(t.api, { minimumNodes: 2 });

    // Zero connected nodes: blocked, and no task row is created.
    const blockedEmpty = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id))
      .expect(409);
    expect(blockedEmpty.body.error.message).toMatch(
      /at least 2 connected node\(s\) required.*0 currently connected/,
    );
    expect(await t.server.prisma.task.count({ where: { sessionId: session.id } })).toBe(0);

    // One of two required nodes connected: still blocked.
    await joinNode(t, session, 'phone-a');
    const blockedOne = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id))
      .expect(409);
    expect(blockedOne.body.error.message).toMatch(/1 currently connected/);
    expect(await t.server.prisma.task.count({ where: { sessionId: session.id } })).toBe(0);

    // Second node connects: the minimum is met and creation succeeds.
    await joinNode(t, session, 'phone-b');
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id))
      .expect(201);
    expect(await t.server.prisma.task.count({ where: { sessionId: session.id } })).toBe(1);
  });

  it('does not count a registered-but-disconnected node', async () => {
    const session = await createSession(t.api, { minimumNodes: 1 });
    // Registration without socket + heartbeat leaves the node offline.
    await joinNode(t, session, 'phone-offline', { connectSocket: false });
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id))
      .expect(409);
  });

  it('does not gate subsequent batches after processing has started', async () => {
    const session = await createSession(t.api, { minimumNodes: 1 });
    const { socket } = await joinNode(t, session, 'phone-a');
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 100, 0))
      .expect(201);

    // The only node disconnects; further batches must still be accepted
    // (they queue/requeue via the normal scheduler paths).
    socket?.disconnect();
    for (let i = 0; i < 50; i++) {
      const online = await t.server.prisma.node.count({
        where: { sessionId: session.id, status: { in: ['online', 'busy'] } },
      });
      if (online === 0) break;
      await sleep(20);
    }
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 100, 100))
      .expect(201);
    expect(await t.server.prisma.task.count({ where: { sessionId: session.id } })).toBe(2);
  });

  it('preserves legacy queue-before-join when minimumNodes=0', async () => {
    const session = await createSession(t.api, { minimumNodes: 0 });
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id))
      .expect(201);
  });
});
