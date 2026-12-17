import { base64ToFloat32, validateTaskResult } from '@qubro/shared';
import type { TaskInfo, TaskPayload, TaskResult } from '@qubro/shared';

/**
 * Host-side reconstruction of the distributed result.
 *
 * Race this guards against: a fast node's result can arrive over Socket.IO
 * before startDistribution()'s POST /api/tasks calls resolve, i.e. before
 * the host has recorded the tasks and the payloads it sent. Reconstruction
 * must therefore wait until every task has BOTH its result and its payload
 * — reconstructing with a missing payload used to silently skip that batch
 * and zero-fill it, producing a wrong output (max diff 1.5 for the demo
 * triangle at scale 1.5×) that never got recomputed.
 */
export function reconstructionReady(
  tasks: TaskInfo[],
  taskPayloads: Record<string, TaskPayload>,
  results: Record<string, TaskResult>,
): boolean {
  return (
    tasks.length > 0 &&
    tasks.every((t) => taskPayloads[t.id] !== undefined && results[t.id] !== undefined)
  );
}

/**
 * Identity of one reconstruction attempt: the task set plus the exact
 * results being assembled. Lets the caller avoid re-reconstructing the
 * same run on every poll/socket update, while still reconstructing a new
 * distribution (new task ids) or a corrected result (new checksum).
 */
export function reconstructionKey(
  tasks: TaskInfo[],
  results: Record<string, TaskResult>,
): string {
  return tasks.map((t) => `${t.id}:${results[t.id]?.checksum ?? ''}`).join('|');
}

/**
 * Validate every batch result against its payload (checksum + spot-check)
 * and place the vertices at their offsets, in task order.
 *
 * Throws — never silently skips — when a payload or result is missing or a
 * result fails validation, so a partial output can never be presented as
 * the reconstructed model.
 */
export async function reconstructVertices(
  vertexFloatCount: number,
  tasks: TaskInfo[],
  taskPayloads: Record<string, TaskPayload>,
  results: Record<string, TaskResult>,
): Promise<Float32Array> {
  const out = new Float32Array(vertexFloatCount);
  for (const task of tasks) {
    const payload = taskPayloads[task.id];
    const result = results[task.id];
    if (!payload || !result) {
      throw new Error(
        `Cannot reconstruct: task ${task.id.slice(0, 12)}… is missing its ` +
          `${!payload ? 'payload' : 'result'} on the host. Waiting for it instead of zero-filling that batch.`,
      );
    }
    const v = await validateTaskResult(payload, result);
    if (!v.ok) {
      throw new Error(
        `Result for task ${task.id.slice(0, 12)}… failed validation: ${v.reason}. That batch needs requeueing.`,
      );
    }
    out.set(base64ToFloat32(result.data), task.vertexOffset * 3);
  }
  return out;
}
