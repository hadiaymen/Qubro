/** Checksum + result-validation helpers (dependency-free, Web Crypto). */
import type { TaskPayload, TaskResult, TransformDescriptor } from './types.js';
import { transformVertices, maxAbsDiff } from './transform.js';
import { FLOAT_TOLERANCE } from './types.js';

/** SHA-256 hex of raw bytes. Works in browsers (crypto.subtle) and Node 19+. */
export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 hex of a Float32Array's bytes. */
export async function checksumVertices(vertices: Float32Array): Promise<string> {
  return sha256Hex(new Uint8Array(vertices.buffer, vertices.byteOffset, vertices.byteLength));
}

export function float32ToBase64(v: Float32Array): string {
  const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToFloat32(b64: string): Float32Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (bytes.byteLength % 4 !== 0) throw new Error('base64 payload is not a Float32Array');
  return new Float32Array(bytes.buffer);
}

export interface ValidationFailure {
  reason: string;
}

export interface ValidationSuccess {
  ok: true;
  /** Max abs diff of the spot-check sample vs local execution. */
  spotCheckMaxDiff: number;
}

/**
 * Validate a node's submitted result against the original task.
 * Checks: vertex count, checksum, and a spot-check of up to 16 vertices
 * recomputed locally. Returns { ok: true } or { ok: false, reason }.
 */
export async function validateTaskResult(
  task: TaskPayload,
  result: TaskResult,
): Promise<ValidationSuccess | { ok: false; reason: string }> {
  if (result.taskId !== task.taskId) return { ok: false, reason: 'task id mismatch' };
  if (result.vertexCount !== task.vertexCount) {
    return { ok: false, reason: `vertex count ${result.vertexCount} != expected ${task.vertexCount}` };
  }
  let returned: Float32Array;
  try {
    returned = base64ToFloat32(result.data);
  } catch {
    return { ok: false, reason: 'result data is not valid base64 Float32Array' };
  }
  if (returned.length !== task.vertexCount * 3) {
    return { ok: false, reason: `result length ${returned.length} != expected ${task.vertexCount * 3}` };
  }
  const actualChecksum = await checksumVertices(returned);
  if (actualChecksum !== result.checksum) {
    return { ok: false, reason: 'checksum mismatch' };
  }
  // Spot-check: recompute up to 16 vertices locally and compare.
  const input = base64ToFloat32(task.data);
  const expected = transformVertices(input, task.transform);
  const sample = Math.min(16, task.vertexCount);
  let spotCheckMaxDiff = 0;
  for (let s = 0; s < sample; s++) {
    const i = Math.floor((s / sample) * task.vertexCount) * 3;
    for (let k = 0; k < 3; k++) {
      const d = Math.abs(returned[i + k] - expected[i + k]);
      if (d > spotCheckMaxDiff) spotCheckMaxDiff = d;
    }
  }
  if (spotCheckMaxDiff > FLOAT_TOLERANCE) {
    return { ok: false, reason: `spot-check diff ${spotCheckMaxDiff} exceeds tolerance ${FLOAT_TOLERANCE}` };
  }
  return { ok: true, spotCheckMaxDiff };
}

/** Validate a transform descriptor's shape (used by both sides). */
export function validateTransformDescriptor(d: TransformDescriptor): string | null {
  if (!d || typeof d.type !== 'string') return 'missing transform type';
  switch (d.type) {
    case 'scale':
      if (!d.scale || d.scale.length !== 3 || d.scale.some((n) => !Number.isFinite(n))) return 'scale needs 3 finite numbers';
      return null;
    case 'rotate':
      if (!d.rotate || !['x', 'y', 'z'].every((k) => Number.isFinite(d.rotate![k as 'x' | 'y' | 'z']))) return 'rotate needs finite x/y/z radians';
      return null;
    case 'translate':
      if (!d.translate || d.translate.length !== 3 || d.translate.some((n) => !Number.isFinite(n))) return 'translate needs 3 finite numbers';
      return null;
    case 'custom-matrix':
      if (!d.matrix || d.matrix.length !== 16 || d.matrix.some((n) => !Number.isFinite(n))) return 'custom-matrix needs 16 finite numbers';
      return null;
    default:
      return `unknown transform type ${(d as { type: string }).type}`;
  }
}
