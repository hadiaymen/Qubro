import { describe, it, expect } from 'vitest';
import { executeTask, executeLocally } from '../utils/executor';
import { splitBatches, float32ToBase64, base64ToFloat32, maxAbsDiff, validateTaskResult, checksumVertices } from '@qubro/shared';
import type { TaskPayload } from '@qubro/shared';

function task(over: Partial<TaskPayload> = {}): TaskPayload {
  const input = new Float32Array([1, 2, 3, -1, 0.5, 2]);
  return {
    taskId: 'task-1',
    sessionId: 'sess-1',
    operation: 'vertex-transform',
    vertexOffset: 0,
    vertexCount: 2,
    transform: { type: 'scale', scale: [2, 2, 2] },
    data: float32ToBase64(input),
    ...over,
  };
}

describe('worker executor math (same code the Web Worker runs)', () => {
  it('scales vertices', async () => {
    const r = await executeTask(task(), 'node-1');
    expect(Array.from(base64ToFloat32(r.data))).toEqual([2, 4, 6, -2, 1, 4]);
    expect(r.vertexCount).toBe(2);
  });

  it('matches the local baseline exactly', async () => {
    const input = new Float32Array([0.3, -1.2, 5, 2, 2, 2]);
    const t = task({ data: float32ToBase64(input), vertexCount: 2, transform: { type: 'rotate', rotate: { x: 0.4, y: -0.7, z: 1.1 } } });
    const r = await executeTask(t, 'node-1');
    const local = executeLocally(input, t.transform);
    expect(maxAbsDiff(base64ToFloat32(r.data), local)).toBeLessThanOrEqual(1e-5);
  });

  it('rejects a payload with the wrong vertex count', async () => {
    await expect(executeTask(task({ vertexCount: 5 }), 'node-1')).rejects.toThrow(/length/);
  });

  it('validates a good result and rejects a tampered one', async () => {
    const t = task();
    const good = await executeTask(t, 'node-1');
    expect((await validateTaskResult(t, good)).ok).toBe(true);
    const tampered = { ...good, data: float32ToBase64(new Float32Array([9, 9, 9, 9, 9, 9])) };
    const bad = await validateTaskResult(t, tampered);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toMatch(/checksum|spot-check/);
  });

  it('checksums are stable for the same vertices', async () => {
    const v = new Float32Array([1, 2, 3]);
    expect(await checksumVertices(v)).toBe(await checksumVertices(v));
  });

  it('splitBatches covers every vertex exactly once', () => {
    const batches = splitBatches(10001, 8000);
    expect(batches).toEqual([
      { vertexOffset: 0, vertexCount: 8000 },
      { vertexOffset: 8000, vertexCount: 2001 },
    ]);
    const total = batches.reduce((a, b) => a + b.vertexCount, 0);
    expect(total).toBe(10001);
    expect(splitBatches(0, 8000)).toEqual([]);
  });
});
