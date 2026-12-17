/**
 * Vertex-transform math — pure, deterministic, dependency-free.
 * Matrices are 4x4 column-major (three.js Matrix4 layout), length 16.
 */
import type { Matrix4, TransformDescriptor } from './types.js';

export function identity(): Matrix4 {
  const m = new Float32Array(16);
  m[0] = 1; m[5] = 1; m[10] = 1; m[15] = 1;
  return m;
}

export function scaleMatrix(sx: number, sy: number, sz: number): Matrix4 {
  const m = identity();
  m[0] = sx; m[5] = sy; m[10] = sz;
  return m;
}

export function translateMatrix(tx: number, ty: number, tz: number): Matrix4 {
  const m = identity();
  m[12] = tx; m[13] = ty; m[14] = tz;
  return m;
}

function rotateXMatrix(a: number): Matrix4 {
  const m = identity();
  const c = Math.cos(a), s = Math.sin(a);
  m[5] = c; m[6] = s; m[9] = -s; m[10] = c;
  return m;
}

function rotateYMatrix(a: number): Matrix4 {
  const m = identity();
  const c = Math.cos(a), s = Math.sin(a);
  m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
  return m;
}

function rotateZMatrix(a: number): Matrix4 {
  const m = identity();
  const c = Math.cos(a), s = Math.sin(a);
  m[0] = c; m[1] = s; m[4] = -s; m[5] = c;
  return m;
}

/** Column-major 4x4 multiply: out = a * b. */
export function multiply(a: Matrix4, b: Matrix4): Matrix4 {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[k * 4 + row] * b[col * 4 + k];
      }
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

/** Build the matrix for a transform descriptor. Rotation uses XYZ order (Rz * Ry * Rx applied to the vertex, i.e. m = Rz·Ry·Rx). */
export function matrixFromDescriptor(d: TransformDescriptor): Matrix4 {
  switch (d.type) {
    case 'scale': {
      const [sx, sy, sz] = d.scale ?? [1, 1, 1];
      return scaleMatrix(sx, sy, sz);
    }
    case 'translate': {
      const [tx, ty, tz] = d.translate ?? [0, 0, 0];
      return translateMatrix(tx, ty, tz);
    }
    case 'rotate': {
      const r = d.rotate ?? { x: 0, y: 0, z: 0 };
      return multiply(multiply(rotateZMatrix(r.z), rotateYMatrix(r.y)), rotateXMatrix(r.x));
    }
    case 'custom-matrix': {
      if (!d.matrix || d.matrix.length !== 16) {
        throw new Error('custom-matrix transform requires exactly 16 numbers');
      }
      return Float32Array.from(d.matrix);
    }
    default:
      throw new Error(`unknown transform type: ${(d as { type: string }).type}`);
  }
}

/**
 * Apply a matrix to a packed vertex array (x,y,z triplets) and return a new
 * Float32Array. Input length must be a multiple of 3.
 */
export function applyMatrixToVertices(input: Float32Array, m: Matrix4): Float32Array {
  if (input.length % 3 !== 0) throw new Error('vertex array length must be a multiple of 3');
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += 3) {
    const x = input[i], y = input[i + 1], z = input[i + 2];
    out[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  return out;
}

/** Convenience: transform vertices with a descriptor, returning a new array. */
export function transformVertices(input: Float32Array, d: TransformDescriptor): Float32Array {
  return applyMatrixToVertices(input, matrixFromDescriptor(d));
}

/** Max absolute component-wise difference between two vertex arrays. */
export function maxAbsDiff(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > max) max = d;
  }
  return max;
}

/** Split a vertex range into batches of at most `batchSize` vertices. */
export function splitBatches(
  totalVertices: number,
  batchSize: number,
): Array<{ vertexOffset: number; vertexCount: number }> {
  if (
    !Number.isInteger(totalVertices) ||
    !Number.isInteger(batchSize) ||
    totalVertices < 0 ||
    batchSize <= 0
  ) {
    throw new Error('invalid batch args');
  }
  const out: Array<{ vertexOffset: number; vertexCount: number }> = [];
  for (let offset = 0; offset < totalVertices; offset += batchSize) {
    out.push({ vertexOffset: offset, vertexCount: Math.min(batchSize, totalVertices - offset) });
  }
  return out;
}
