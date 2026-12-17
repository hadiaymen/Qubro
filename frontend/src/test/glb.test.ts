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

  it('throws on a GLB with no geometry', async () => {
    // Valid magic but garbage JSON chunk -> GLTFLoader fails with a clear error.
    const buf = new ArrayBuffer(32);
    const dv = new DataView(buf);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, 32, true);
    dv.setUint32(12, 12, true);
    dv.setUint32(16, 0x4e4f534a, true);
    await expect(parseGlb(buf)).rejects.toThrow();
  });
});
