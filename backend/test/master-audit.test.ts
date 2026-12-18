import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createSession,
  joinNode,
  resetDb,
  startTestServer,
  taskBody,
  type TestServer,
} from './helpers.js';

/**
 * Master-audit fixes (18 Dec 2026):
 * 1. CORS preflight must allow PATCH — the browser workflow-config update
 *    (PATCH /api/sessions/:id/workflow) was blocked cross-origin because
 *    the cors `methods` list omitted PATCH.
 * 2. resourceMode may be changed on a live session via the workflow PATCH
 *    (scheduler reads it at dispatch), while minimumNodes /
 *    preparationSeconds still lock once tasks exist.
 * 3. Retention sweep deletes long-ended/expired sessions (cascade) so
 *    finished-session rows cannot grow the database forever; live and
 *    recently-ended sessions are kept.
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

describe('master audit: CORS preflight', () => {
  it('allows PATCH for the workflow-config update from the frontend origin', async () => {
    const session = await createSession(t.api);
    const res = await t.api
      .options(`/api/sessions/${session.id}/workflow`)
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'PATCH')
      .set('Access-Control-Request-Headers', 'content-type,x-host-token')
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-methods']).toContain('PATCH');
  });
});

describe('master audit: live resource-mode update', () => {
  it('changes resourceMode before and after tasks exist; other fields still lock', async () => {
    const session = await createSession(t.api, { resourceMode: 'balanced' });
    expect(session.session.resourceMode).toBe('balanced');

    const before = await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.hostToken)
      .send({ resourceMode: 'low' })
      .expect(200);
    expect(before.body.session.resourceMode).toBe('low');

    // Create a task so the session is mid-processing.
    await joinNode(t, session, 'phone-1');
    await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);

    // resourceMode still applies (new caps for new assignments)...
    const during = await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.hostToken)
      .send({ resourceMode: 'high' })
      .expect(200);
    expect(during.body.session.resourceMode).toBe('high');
    const row = await t.server.prisma.session.findUnique({ where: { id: session.id } });
    expect(row?.resourceMode).toBe('high');

    // ...but minimumNodes remains locked once tasks exist.
    await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.hostToken)
      .send({ minimumNodes: 2 })
      .expect(409);

    // Invalid mode is rejected by validation.
    await t.api
      .patch(`/api/sessions/${session.id}/workflow`)
      .set('x-host-token', session.hostToken)
      .send({ resourceMode: 'turbo' })
      .expect(400);
  });
});

describe('master audit: session retention pruning', () => {
  it('deletes long-ended sessions with cascade, keeps live and recent ones', async () => {
    const prisma = t.server.prisma;
    const old = await createSession(t.api);
    await joinNode(t, old, 'old-phone');
    await t.api
      .post('/api/tasks')
      .set('x-host-token', old.hostToken)
      .send(taskBody(old.id, 10))
      .expect(201);
    // End it and backdate expiry beyond the 24 h retention window.
    await prisma.session.update({
      where: { id: old.id },
      data: { status: 'ended', expiresAt: new Date(Date.now() - 48 * 3_600_000) },
    });

    const recent = await createSession(t.api);
    await prisma.session.update({
      where: { id: recent.id },
      data: { status: 'ended', expiresAt: new Date() },
    });

    const live = await createSession(t.api);

    const pruned = await t.server.services.sessions.pruneOldSessions();
    expect(pruned).toBe(1);

    expect(await prisma.session.findUnique({ where: { id: old.id } })).toBeNull();
    // Cascade: its nodes/tasks/activity rows are gone too.
    expect(await prisma.node.count({ where: { sessionId: old.id } })).toBe(0);
    expect(await prisma.task.count({ where: { sessionId: old.id } })).toBe(0);
    expect(await prisma.activityLog.count({ where: { sessionId: old.id } })).toBe(0);

    expect(await prisma.session.findUnique({ where: { id: recent.id } })).not.toBeNull();
    expect(await prisma.session.findUnique({ where: { id: live.id } })).not.toBeNull();
  });
});
