import { transformVertices, checksumVertices, base64ToFloat32, float32ToBase64 } from '@qubro/shared';
import type { TaskPayload, TaskResult } from '@qubro/shared';

/**
 * The executor logic shared by the Web Worker and the host's local baseline.
 * Pure + testable: given a task payload, return the validated result.
 */
export async function executeTask(task: TaskPayload, nodeId: string): Promise<TaskResult> {
  const input = base64ToFloat32(task.data);
  if (input.length !== task.vertexCount * 3) {
    throw new Error(`task payload length ${input.length} != expected ${task.vertexCount * 3}`);
  }
  const out = transformVertices(input, task.transform);
  return {
    taskId: task.taskId,
    sessionId: task.sessionId,
    nodeId,
    vertexCount: task.vertexCount,
    checksum: await checksumVertices(out),
    data: float32ToBase64(out),
  };
}

/** Local baseline: transform the whole vertex array on the host (comparison reference). */
export function executeLocally(vertices: Float32Array, transform: TaskPayload['transform']): Float32Array {
  return transformVertices(vertices, transform);
}
