import { describe, it, expect } from 'vitest';
import { isGlbMagic, validateGlbFile, parseGlb, makeTestGlb } from '../utils/glb';
import { MAX_GLB_BYTES } from '@qubro/shared';

describe('GLB validation', () => {
  it('accepts the magic bytes of a valid GLB', () => {
    expect(isGlbMagic(makeTestGlb())).toBe(true);
  });

  it('rejects non-GLB bytes', () => {
    const buf = new TextEncoder().encode('hello world, not a glb').buffer as ArrayBuffer;
    expect(isGlbMagic(buf)).toBe(false);
  });

  it('rejects oversized files', () => {
    const f = new File([new ArrayBuffer(10)], 'big.glb', { type: 'model/gltf-binary' });
    Object.defineProperty(f, 'size', { value: MAX_GLB_BYTES + 1 });
    expect(validateGlbFile(f)).toMatch(/50 MB/);
  });

  it('rejects unsupported extensions', () => {
    const f = new File([new ArrayBuffer(100)], 'model.obj');
    expect(validateGlbFile(f)).toMatch(/Unsupported/);
  });

  it('parses the built-in test GLB and extracts its triangle', async () => {
    const { stats, vertices } = await parseGlb(makeTestGlb());
    expect(stats.vertices).toBe(3);
    expect(stats.triangles).toBe(1);
    expect(stats.meshes).toBe(1);
    expect(vertices.length).toBe(9);
    expect(vertices[3]).toBeCloseTo(1, 5);
    expect(vertices[7]).toBeCloseTo(1, 5);
  });

  it('throws a clear GlbError on corrupted input', async () => {
    const bad = new ArrayBuffer(64);
    new DataView(bad).setUint32(0, 0xdeadbeef, true);
    await expect(parseGlb(bad)).rejects.toThrow(/magic bytes/);
  });

  it('throws on a valid empty GLB with no geometry', async () => {
    await expect(parseGlb(makeTestGlb({ empty: true }))).rejects.toThrow(/no vertex geometry/);
  });

  it('throws clearly on truncated and compressed GLBs', async () => {
    const truncated = makeTestGlb().slice(0, 24);
    await expect(parseGlb(truncated)).rejects.toThrow(/truncated/);
    await expect(parseGlb(makeTestGlb({ extensionsRequired: ['KHR_draco_mesh_compression'] })))
      .rejects.toThrow(/Draco.*does not decode/);
    await expect(parseGlb(makeTestGlb({ extensionsRequired: ['EXT_meshopt_compression'] })))
      .rejects.toThrow(/meshopt.*does not decode/);
  });

  it('rejects NaN vertices and applies node world transforms', async () => {
    await expect(parseGlb(makeTestGlb({
      positions: new Float32Array([0, 0, 0, Number.NaN, 0, 0, 0, 1, 0]),
    }))).rejects.toThrow(/NaN or infinite/);
    const moved = await parseGlb(makeTestGlb({ node: { translation: [10, 2, -3] } }));
    expect([...moved.vertices.slice(0, 3)]).toEqual([10, 2, -3]);
    expect(moved.stats.boundingBox.min[0]).toBeCloseTo(10);
  });

  it('parses a larger generated model', async () => {
    const count = 30_000;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) positions.set([i % 100, Math.floor(i / 100), 0], i * 3);
    const parsed = await parseGlb(makeTestGlb({ positions }));
    expect(parsed.stats.vertices).toBe(count);
    expect(parsed.vertices).toHaveLength(count * 3);
  });
});
