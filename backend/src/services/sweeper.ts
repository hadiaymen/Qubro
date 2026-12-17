import { SocketEvents } from '@qubro/shared';
import type { Emitter } from './emitter.js';
import type { NodeService } from './nodeService.js';
import type { TaskService } from './taskService.js';

/**
 * Heartbeat sweeper: nodes missing 3 heartbeats (default 3 × 15 s) are
 * marked offline and their unfinished tasks are requeued immediately.
 * Returns a stop function. `sweepOnce` is exported for tests.
 */
export async function sweepOnce(deps: {
  nodes: NodeService;
  tasks: TaskService;
  emitter: Emitter;
}): Promise<number> {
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
  return stale.length;
}

export function startSweeper(
  deps: { nodes: NodeService; tasks: TaskService; emitter: Emitter },
  intervalMs = 5_000,
): () => void {
  const timer = setInterval(() => {
    sweepOnce(deps).catch((err) => console.error('[qubro] sweeper failed', err));
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}
