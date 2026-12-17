/** Verification for @qubro/shared: transform math, batching, checksum, validation. */
import {
  matrixFromDescriptor,
  transformVertices,
  applyMatrixToVertices,
  maxAbsDiff,
  splitBatches,
  float32ToBase64,
  base64ToFloat32,
  checksumVertices,
  validateTaskResult,
  validateTransformDescriptor,
  TASK_STATE_LABELS,
} from '../src/index.js';
import type { TaskPayload, TaskResult } from '../src/index.js';

let failures = 0;
function check(name: string, cond: boolean, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra}`);
  if (!cond) failures++;
}
function approx(a: Float32Array, b: number[], tol = 1e-6): boolean {
  return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < tol);
}

// scale
check('scale 2x', approx(transformVertices(new Float32Array([1, 2, 3]), { type: 'scale', scale: [2, 2, 2] }), [2, 4, 6]));
// translate
check('translate', approx(transformVertices(new Float32Array([1, 2, 3]), { type: 'translate', translate: [10, -1, 0.5] }), [11, 1, 3.5]));
// rotate Z 90°: (1,0,0) -> (0,1,0)
check('rotate Z 90°', approx(transformVertices(new Float32Array([1, 0, 0]), { type: 'rotate', rotate: { x: 0, y: 0, z: Math.PI / 2 } }), [0, 1, 0]));
// rotate X 90°: (0,1,0) -> (0,0,1)
check('rotate X 90°', approx(transformVertices(new Float32Array([0, 1, 0]), { type: 'rotate', rotate: { x: Math.PI / 2, y: 0, z: 0 } }), [0, 0, 1]));
// custom matrix = identity
check('custom identity', approx(transformVertices(new Float32Array([3, -2, 5]), { type: 'custom-matrix', matrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] }), [3, -2, 5]));
// matrix * matrix: scale(2) then translate(1,0,0) — M = T·S, vertex (1,0,0) -> (3,0,0)
{
  const m = matrixFromDescriptor({ type: 'translate', translate: [1, 0, 0] });
  const s = matrixFromDescriptor({ type: 'scale', scale: [2, 2, 2] });
  const { multiply } = await import('../src/transform.js');
  check('T·S composition', approx(applyMatrixToVertices(new Float32Array([1, 0, 0]), multiply(m, s)), [3, 0, 0]));
}
// batching
{
  const b = splitBatches(10000, 3000);
  check('batching 10000/3000', b.length === 4 && b[3].vertexCount === 1000 && b[0].vertexOffset === 0 && b[1].vertexOffset === 3000);
  check('batching exact', splitBatches(6000, 3000).length === 2);
  check('batching empty', splitBatches(0, 3000).length === 0);
}
// base64 round-trip
{
  const v = new Float32Array([0.1, -2.5, 3.14159, 1e6]);
  check('base64 round-trip', maxAbsDiff(base64ToFloat32(float32ToBase64(v)), v) === 0);
}
// checksum + full validation path (happy path and tamper rejection)
{
  const input = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 4]);
  const transform = { type: 'scale', scale: [2, 3, 4] } as const;
  const task: TaskPayload = {
    taskId: 't1', sessionId: 's1', operation: 'vertex-transform',
    vertexOffset: 0, vertexCount: 4, transform,
    data: float32ToBase64(input),
  };
  const out = transformVertices(input, transform);
  const good: TaskResult = {
    taskId: 't1', sessionId: 's1', nodeId: 'n1', vertexCount: 4,
    checksum: await checksumVertices(out), data: float32ToBase64(out),
  };
  const r1 = await validateTaskResult(task, good);
  check('validateTaskResult happy path', r1.ok === true, r1.ok ? ` spot diff ${r1.spotCheckMaxDiff}` : ` ${(r1 as { reason: string }).reason}`);
  const badData = new Float32Array(out); badData[0] += 1;
  const bad: TaskResult = { ...good, checksum: await checksumVertices(badData), data: float32ToBase64(badData) };
  const r2 = await validateTaskResult(task, bad);
  check('validateTaskResult rejects tampered data', r2.ok === false);
  const wrongChecksum: TaskResult = { ...good, checksum: '0'.repeat(64) };
  const r3 = await validateTaskResult(task, wrongChecksum);
  check('validateTaskResult rejects wrong checksum', r3.ok === false);
}
// descriptor validation
check('descriptor validation ok', validateTransformDescriptor({ type: 'rotate', rotate: { x: 0, y: 0, z: 1 } }) === null);
check('descriptor validation bad', validateTransformDescriptor({ type: 'scale', scale: [1, NaN, 1] }) !== null);

// spec state-name mapping (SPEC-V2 Phase 6; wire values unchanged)
check(
  'TASK_STATE_LABELS maps to spec names',
  TASK_STATE_LABELS.pending === 'Pending' &&
    TASK_STATE_LABELS.assigned === 'Assigned' &&
    TASK_STATE_LABELS.processing === 'Running' &&
    TASK_STATE_LABELS.completed === 'Completed' &&
    TASK_STATE_LABELS.failed === 'Failed' &&
    TASK_STATE_LABELS.requeued === 'Reassigned',
);
// batching rejects non-integer args
check('batching rejects fractional batch size', (() => { try { splitBatches(10, 2.5); return false; } catch { return true; } })());
check('batching rejects fractional total', (() => { try { splitBatches(10.5, 2); return false; } catch { return true; } })());

// validation hardening: NaN output, short task input, uppercase checksum
{
  const input = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 4]);
  const transform = { type: 'scale', scale: [2, 3, 4] } as const;
  const task: TaskPayload = {
    taskId: 't2', sessionId: 's1', operation: 'vertex-transform',
    vertexOffset: 0, vertexCount: 4, transform,
    data: float32ToBase64(input),
  };
  const out = transformVertices(input, transform);
  const nanOut = new Float32Array(out); nanOut[1] = NaN;
  const nanResult: TaskResult = {
    taskId: 't2', sessionId: 's1', nodeId: 'n1', vertexCount: 4,
    checksum: await checksumVertices(nanOut), data: float32ToBase64(nanOut),
  };
  check('validateTaskResult rejects NaN output', (await validateTaskResult(task, nanResult)).ok === false);
  const infOut = new Float32Array(out); infOut[0] = Infinity;
  const infResult: TaskResult = {
    taskId: 't2', sessionId: 's1', nodeId: 'n1', vertexCount: 4,
    checksum: await checksumVertices(infOut), data: float32ToBase64(infOut),
  };
  check('validateTaskResult rejects Infinity output', (await validateTaskResult(task, infResult)).ok === false);
  // Task payload shorter than the declared vertex count must not validate.
  const shortTask: TaskPayload = { ...task, data: float32ToBase64(new Float32Array([1, 2, 3])) };
  const anyResult: TaskResult = {
    taskId: 't2', sessionId: 's1', nodeId: 'n1', vertexCount: 4,
    checksum: await checksumVertices(out), data: float32ToBase64(out),
  };
  check('validateTaskResult rejects short task input', (await validateTaskResult(shortTask, anyResult)).ok === false);
  const upper: TaskResult = { ...anyResult, checksum: anyResult.checksum.toUpperCase() };
  check('validateTaskResult accepts uppercase checksum', (await validateTaskResult(task, upper)).ok === true);
}

if (failures > 0) { console.error(`\n${failures} FAILURES`); process.exit(1); }
console.log('\nAll shared checks passed.');
