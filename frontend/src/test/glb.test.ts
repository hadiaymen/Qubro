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

import * as THREE from 'three';
import { detectUnsupportedFeatures, inspectGlb } from '../utils/glb';

/** Assemble a GLB from arbitrary JSON + binary payload for feature tests. */
function buildGlb(json: Record<string, unknown>, bin: Uint8Array): ArrayBuffer {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const binPad = (4 - (bin.length % 4)) % 4;
  const total = 12 + 8 + jsonBytes.length + jsonPad + 8 + bin.length + binPad;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length + jsonPad, true);
  dv.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, jsonBytes.length + jsonPad).fill(0x20);
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  const binOff = 20 + jsonBytes.length + jsonPad;
  dv.setUint32(binOff, bin.length + binPad, true);
  dv.setUint32(binOff + 4, 0x004e4942, true);
  new Uint8Array(out, binOff + 8, bin.length).set(bin);
  return out;
}

describe('GLB geometry layout + unsupported features (SPEC-V5 §4)', () => {
  it('returns a traversal-order layout aligned with the packed vertices', async () => {
    const parsed = await parseGlb(
      makeTestGlb({ node: { name: 'Tri', translation: [10, 2, -3] } }),
    );
    expect(parsed.geometryLayout).toHaveLength(1);
    const [entry] = parsed.geometryLayout;
    expect(entry.meshName).toBe('Tri');
    expect(entry.vertexOffset).toBe(0);
    expect(entry.vertexCount).toBe(3);
    expect(entry.indexed).toBe(true);
    expect(entry.hasNormal).toBe(false);
    expect(entry.hasUv).toBe(false);
    expect(entry.matrixWorld).toHaveLength(16);
    // Column-major translation lives in elements 12..14.
    expect(entry.matrixWorld.slice(12, 15)).toEqual([10, 2, -3]);
    expect(parsed.stats.unsupportedFeatures).toEqual([]);
    expect(parsed.stats.notices).toEqual([]);
    expect(parsed.scene).toBeTruthy();
  });

  it('rejects unsupported required extensions, accepts supported ones', () => {
    expect(() =>
      inspectGlb(makeTestGlb({ extensionsRequired: ['EXT_some_unknown_thing'] })),
    ).toThrow(/does not support: EXT_some_unknown_thing/);
    expect(() =>
      inspectGlb(makeTestGlb({ extensionsRequired: ['KHR_materials_unlit'] })),
    ).not.toThrow();
  });

  it('reports point primitives and excludes them from the distributed vertices', async () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const indices = new Uint16Array([0, 1, 2]);
    const bin = new Uint8Array(positions.byteLength + indices.byteLength);
    bin.set(new Uint8Array(positions.buffer), 0);
    bin.set(new Uint8Array(indices.buffer), positions.byteLength);
    const glb = buildGlb(
      {
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0, 1] }],
        nodes: [
          { mesh: 0, name: 'TriMesh' },
          { mesh: 1, name: 'PointCloud' },
        ],
        meshes: [
          { primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] },
          { primitives: [{ attributes: { POSITION: 0 }, mode: 0 }] },
        ],
        accessors: [
          { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
          { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
        ],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
          { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
        ],
        buffers: [{ byteLength: bin.byteLength }],
      },
      bin,
    );
    const parsed = await parseGlb(glb);
    expect(parsed.vertices).toHaveLength(9);
    expect(parsed.geometryLayout).toHaveLength(1);
    expect(parsed.geometryLayout[0].meshName).toBe('TriMesh');
    expect(parsed.stats.unsupportedFeatures.join(' ')).toMatch(/Point\/line/);
    expect(parsed.stats.unsupportedFeatures.join(' ')).toContain('PointCloud');
    // Non-triangle primitives remain genuine blockers, not notices.
    expect(parsed.stats.notices).toEqual([]);
  });

  it('reports animation clips as a static-pose notice, not a blocker', async () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const indices = new Uint16Array([0, 1, 2]);
    const times = new Float32Array([0, 1]);
    const translations = new Float32Array([0, 0, 0, 0, 1, 0]);
    const parts = [positions, indices, times, translations];
    const bin = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
    let off = 0;
    const bufferViews = parts.map((p) => {
      const view = { buffer: 0, byteOffset: off, byteLength: p.byteLength };
      bin.set(new Uint8Array(p.buffer), off);
      off += p.byteLength;
      return view;
    });
    const glb = buildGlb(
      {
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0, name: 'Animated' }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        animations: [
          {
            name: 'Bob',
            channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
            samplers: [{ input: 2, output: 3, interpolation: 'LINEAR' }],
          },
        ],
        accessors: [
          { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
          { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
          { bufferView: 2, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
          { bufferView: 3, componentType: 5126, count: 2, type: 'VEC3' },
        ],
        bufferViews,
        buffers: [{ byteLength: bin.byteLength }],
      },
      bin,
    );
    const parsed = await parseGlb(glb);
    expect(parsed.stats.animations).toBe(1);
    // Animations are not played; the static pose is processed. That is
    // information for the user, not a CREATE blocker.
    expect(parsed.stats.unsupportedFeatures).toEqual([]);
    expect(parsed.stats.notices.join(' ')).toMatch(/Animation clip/);
    expect(parsed.stats.notices.join(' ')).toMatch(/static pose/);
  });

  it('detects skinned, morph, instanced, point and line objects in a scene', () => {
    const scene = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    const mat = new THREE.MeshStandardMaterial();

    const skinned = new THREE.SkinnedMesh(geo.clone(), mat);
    skinned.name = 'Hero';
    scene.add(skinned);

    const morphGeo = geo.clone();
    morphGeo.morphAttributes.position = [
      new THREE.BufferAttribute(new Float32Array(9), 3),
    ];
    const morph = new THREE.Mesh(morphGeo, mat);
    morph.name = 'Face';
    morph.morphTargetInfluences = [0];
    scene.add(morph);

    const instanced = new THREE.InstancedMesh(geo.clone(), mat, 2);
    instanced.name = 'Trees';
    scene.add(instanced);

    const points = new THREE.Points(geo.clone(), new THREE.PointsMaterial());
    points.name = 'Stars';
    scene.add(points);
    const line = new THREE.Line(geo.clone(), new THREE.LineBasicMaterial());
    line.name = 'Wire';
    scene.add(line);

    const features = detectUnsupportedFeatures(scene, {
      animationCount: 2,
      extensionsRequired: ['KHR_materials_unlit', 'EXT_unknown'],
    });
    const byKind = Object.fromEntries(features.map((f) => [f.kind, f]));
    expect(byKind['skinned-mesh'].meshNames).toContain('Hero');
    expect(byKind['morph-targets'].meshNames).toContain('Face');
    expect(byKind['instanced-mesh'].meshNames).toContain('Trees');
    expect(byKind['non-triangle-primitive'].count).toBe(2);
    expect(byKind['animations'].count).toBe(2);
    expect(byKind['unsupported-required-extension'].meshNames).toEqual(['EXT_unknown']);
    // Bakeable/static-pose features inform; the rest block CREATE.
    expect(byKind['skinned-mesh'].severity).toBe('notice');
    expect(byKind['morph-targets'].severity).toBe('notice');
    expect(byKind['animations'].severity).toBe('notice');
    expect(byKind['instanced-mesh'].severity).toBe('blocking');
    expect(byKind['non-triangle-primitive'].severity).toBe('blocking');
    expect(byKind['unsupported-required-extension'].severity).toBe('blocking');
  });
});
