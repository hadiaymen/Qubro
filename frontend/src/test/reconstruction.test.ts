import { describe, it, expect, beforeEach } from 'vitest';
import {
  checksumVertices,
  float32ToBase64,
  maxAbsDiff,
  transformVertices,
  FLOAT_TOLERANCE,
  type TaskInfo,
  type TaskPayload,
  type TaskResult,
  type TransformDescriptor,
} from '@qubro/shared';
import { useQubro } from '../store/qubro';
import { reconstructVertices, reconstructionReady } from '../lib/reconstruction';

/**
 * Regression: host reconstruction race (demo GLB, scale 1.5×, max diff
 * 1.50e+0). A fast node's result arrived over Socket.IO before
 * startDistribution()'s POST /api/tasks calls resolved, so the host had
 * the task + result while taskPayloads was still empty. The old effect
 * depended only on a results boolean, silently skipped the payload-less
 * batch, zero-filled it, and never re-ran when the payload arrived.
 */
const transform: TransformDescriptor = { type: 'scale', scale: [1.5, 1.5, 1.5] };
// Demo triangle: max local coordinate after 1.5× scale is exactly 1.5, so a
// zero-filled batch shows up as max diff 1.5 — the observed failure.
const vertices = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);

const task: TaskInfo = {
  id: 'task-1', sessionId: 'sess-1', nodeId: 'node-1', operation: 'vertex-transform',
  vertexOffset: 0, vertexCount: 3, status: 'completed', retryCount: 0,
  createdAt: new Date().toISOString(), completedAt: new Date().toISOString(),
};
const payload: TaskPayload = {
  taskId: 'task-1', sessionId: 'sess-1', operation: 'vertex-transform',
  vertexOffset: 0, vertexCount: 3, transform, data: float32ToBase64(vertices),
};

async function makeResult(): Promise<TaskResult> {
  const out = transformVertices(vertices, transform);
  return {
    taskId: 'task-1', sessionId: 'sess-1', nodeId: 'node-1', vertexCount: 3,
    checksum: await checksumVertices(out), data: float32ToBase64(out),
  };
}

describe('host reconstruction race', () => {
  beforeEach(() => {
    useQubro.setState({ tasks: [], taskPayloads: {}, results: {} });
  });

  it('is not ready when the result beats the payload, and ready once both are in', async () => {
    const s = useQubro.getState();
    // Race ordering: result over Socket.IO + task via polling, payload not
    // yet recorded because startDistribution()'s POSTs have not resolved.
    s.addResult(await makeResult());
    s.setTasks([task]);
    let state = useQubro.getState();
    expect(reconstructionReady(state.tasks, state.taskPayloads, state.results)).toBe(false);

    // Payloads land (atomically with tasks): now, and only now, reconstruct.
    s.setTasksAndPayloads([task], { 'task-1': payload });
    state = useQubro.getState();
    expect(reconstructionReady(state.tasks, state.taskPayloads, state.results)).toBe(true);

    const out = await reconstructVertices(
      vertices.length, state.tasks, state.taskPayloads, state.results,
    );
    const local = transformVertices(vertices, transform);
    expect(maxAbsDiff(out, local)).toBeLessThanOrEqual(FLOAT_TOLERANCE);
    expect(maxAbsDiff(out, local)).toBe(0);
  });

  it('never zero-fills a batch whose payload is missing — it throws', async () => {
    const result = await makeResult();
    await expect(
      reconstructVertices(vertices.length, [task], {}, { 'task-1': result }),
    ).rejects.toThrow(/missing its payload/);
    await expect(
      reconstructVertices(vertices.length, [task], { 'task-1': payload }, {}),
    ).rejects.toThrow(/missing its result/);
  });

  it('recording created tasks never downgrades a task already completed via socket', () => {
    const s = useQubro.getState();
    // Socket already advanced the task to completed while its POST was held.
    s.upsertTask(task);
    // The creation response then lands with the stale 'assigned' snapshot.
    s.setTasksAndPayloads([{ ...task, status: 'assigned', completedAt: null }], { 'task-1': payload });
    const state = useQubro.getState();
    expect(state.tasks).toHaveLength(1);
    expect(state.tasks[0].status).toBe('completed');
    expect(state.taskPayloads['task-1']).toBe(payload);
  });

  it('setTasksAndPayloads is one atomic update (no tasks-without-payloads snapshot)', () => {
    const snapshots: Array<{ tasks: number; payloads: number }> = [];
    const unsubscribe = useQubro.subscribe((state) => {
      snapshots.push({
        tasks: state.tasks.length,
        payloads: Object.keys(state.taskPayloads).length,
      });
    });
    try {
      useQubro.getState().setTasksAndPayloads([task], { 'task-1': payload });
    } finally {
      unsubscribe();
    }
    expect(snapshots).toEqual([{ tasks: 1, payloads: 1 }]);
  });
});
