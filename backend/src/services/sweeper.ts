import { SocketEvents } from '@qubro/shared';
import type { Emitter } from './emitter.js';
import type { NodeService } from './nodeService.js';
import type { SessionService } from './sessionService.js';
import type { TaskService } from './taskService.js';

export interface SweeperDeps {
  nodes: NodeService;
  tasks: TaskService;
  emitter: Emitter;
  /** Optional for existing test call sites; the app always passes it. */
  sessions?: SessionService;
}

/**
 * Periodic cleanup sweep (every 5 s in production):
 * 1. Expired sessions are transitioned (tasks failed, nodes offline,
 *    sockets dropped) even if nobody touches them again.
 * 2. Long-ended/expired sessions past the retention window are deleted
 *    (cascade) so finished-session rows cannot grow the database forever.
 * 3. Nodes missing 3 heartbeats (default 3 × 15 s) are marked offline
 *    and their unfinished tasks requeued immediately.
 * 4. Assigned/processing tasks past their deadline are requeued —
 *    the DB-backed backstop for the in-memory ack timers (server
 *    restarts lose timers; deadlines survive).
 * Returns the stale-node count (existing call-site contract).
 * `sweepOnce` is exported for tests.
 */
export async function sweepOnce(deps: SweeperDeps): Promise<number> {
  if (deps.sessions) {
    await deps.sessions.cleanupExpiredSessions();
    await deps.sessions.pruneOldSessions();
  }
  const stale = await deps.nodes.findStaleNodes();
  for (const node of stale) {
    await deps.nodes.markOffline(node.id, 'missed heartbeats');
    const requeued = await deps.tasks.requeueNodeTasks(node.id, 'node missed heartbeats');
    deps.emitter.toSession(node.sessionId, SocketEvents.nodeLeft, {
      nodeId: node.id,
      reason: 'missed-heartbeats',
      requeuedTasks: requeued,
    });
  }
  await deps.tasks.sweepOverdueTasks();
  return stale.length;
}

export function startSweeper(deps: SweeperDeps, intervalMs = 5_000): () => void {
  const timer = setInterval(() => {
    sweepOnce(deps).catch((err) => console.error('[qubro] sweeper failed', err));
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}
