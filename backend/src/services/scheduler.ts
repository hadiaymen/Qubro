import { RESOURCE_LIMITS, type Capabilities, type ResourceMode } from '@qubro/shared';

/**
 * Scheduler scoring (pure, unit-tested): capability match first, then fewest
 * active tasks, then latency, then success history (ARCH §4). Battery-aware
 * where the browser reports it. Resource-mode caps are hard limits, checked
 * separately in `nodeCanAccept`.
 */

export interface NodeCandidate {
  nodeId: string;
  capabilities: Capabilities;
  status: 'online' | 'offline' | 'busy';
  /** Tasks currently assigned/processing on this node. */
  activeTasks: number;
  /** Vertices across the node's active tasks. */
  verticesInFlight: number;
  tasksCompleted: number;
  tasksFailed: number;
  /** Round-trip latency estimate in ms; null when unknown. */
  latencyMs: number | null;
  /** True when the node has a live Socket.IO connection. */
  hasSocket: boolean;
}

export function scoreNode(node: NodeCandidate): number {
  let score = 0;
  const caps = node.capabilities;
  // Capability match: a Web Worker is required for the vertex-transform op.
  if (caps.webWorker) score += 50;
  else score -= 1000; // cannot execute; effectively excluded
  if (caps.webAssembly) score += 10;
  if (caps.webGpu) score += 5;
  // A live socket means the task can be pushed immediately.
  if (node.hasSocket) score += 15;
  // Fewest active tasks wins.
  score -= node.activeTasks * 20;
  // Latency: lower is better (unknown latency is neutral).
  if (node.latencyMs !== null) score -= Math.min(node.latencyMs, 1000) / 10;
  // Success history.
  const total = node.tasksCompleted + node.tasksFailed;
  const successRate = total === 0 ? 0.5 : node.tasksCompleted / total;
  score += successRate * 20;
  // Battery-aware: protect a nearly-flat, unplugged phone.
  if (caps.batteryLevel !== null && caps.batteryLevel < 0.2 && !caps.batteryCharging) {
    score -= 30;
  }
  if (caps.batteryCharging) score += 5;
  return score;
}

/**
 * Hard resource-mode caps (shared RESOURCE_LIMITS): Low 1 concurrent /
 * 2 000 vertices in flight; Balanced 2 / 8 000; High 4 / 20 000.
 * A task larger than the in-flight cap can still run on an idle node
 * (otherwise it could never run at all in Low mode).
 */
export function nodeCanAccept(
  node: NodeCandidate,
  taskVertexCount: number,
  mode: ResourceMode,
): boolean {
  if (node.status !== 'online' && node.status !== 'busy') return false;
  // Registration alone is not online: a task is only assigned when the
  // authenticated real-time connection is present to receive it.
  if (!node.hasSocket) return false;
  if (!node.capabilities.webWorker) return false;
  const limits = RESOURCE_LIMITS[mode];
  if (node.activeTasks >= limits.maxConcurrentTasksPerNode) return false;
  if (
    node.activeTasks > 0 &&
    node.verticesInFlight + taskVertexCount > limits.maxVerticesInFlightPerNode
  ) {
    return false;
  }
  return true;
}

/**
 * Pick the best node for a task: eligible (online, under caps, not in
 * `excludedNodeIds` — nodes that already failed this task), highest score.
 * Returns null when no node can take the task right now.
 */
export function pickNodeForTask(
  candidates: NodeCandidate[],
  taskVertexCount: number,
  mode: ResourceMode,
  excludedNodeIds: ReadonlySet<string> = new Set(),
): NodeCandidate | null {
  let best: NodeCandidate | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    if (excludedNodeIds.has(candidate.nodeId)) continue;
    if (!nodeCanAccept(candidate, taskVertexCount, mode)) continue;
    const score = scoreNode(candidate);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}
