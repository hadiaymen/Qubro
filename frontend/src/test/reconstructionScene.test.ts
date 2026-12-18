import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { transformVertices, type TransformDescriptor } from '@qubro/shared';
import type { GeometryLayoutEntry } from '../utils/glb';
import {
  applyModelTransform,
  createRevealClippingPlane,
  reconstructScene,
  revealClipThresholdY,
  transformedBounds,
  DEFAULT_MODEL_TRANSFORM,
} from '../lib/reconstructionScene';

/** Mirror parseGlb: packed world vertices + layout in traversal order. */
function extract(scene: THREE.Object3D): {
  vertices: Float32Array;
  layout: GeometryLayoutEntry[];
} {
  scene.updateMatrixWorld(true);
  const layout: GeometryLayoutEntry[] = [];
  const chunks: number[] = [];
  const v = new THREE.Vector3();
  scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const pos = mesh.geometry.getAttribute('position');
      if (!pos) return;
      layout.push({
        index: layout.length,
        meshName: mesh.name,
        vertexOffset: chunks.length / 3,
        vertexCount: pos.count,
        matrixWorld: [...mesh.matrixWorld.elements],
        indexed: mesh.geometry.index != null,
        hasNormal: mesh.geometry.getAttribute('normal') != null,
        hasUv: mesh.geometry.getAttribute('uv') != null,
        hasColor: mesh.geometry.getAttribute('color') != null,
      });
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        chunks.push(v.x, v.y, v.z);
      }
    }
  });
  return { vertices: new Float32Array(chunks), layout };
}

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

function worldPositions(root: THREE.Object3D): Float32Array {
  return extract(root).vertices;
}

/** Nested scene: root -> rotated/translated group -> two meshes sharing one geometry. */
function buildScene() {
  const scene = new THREE.Group();
  scene.name = 'Root';
  const group = new THREE.Group();
  group.name = 'Arm';
  group.position.set(2, 1, -1);
  group.rotation.z = Math.PI / 4;
  scene.add(group);

  const geometry = new THREE.BoxGeometry(1, 2, 1);
  const texture = new THREE.Texture();
  const matA = new THREE.MeshStandardMaterial({ color: '#ff0000', map: texture });
  const meshA = new THREE.Mesh(geometry, matA);
  meshA.name = 'Hand';
  group.add(meshA);

  const matB = new THREE.MeshStandardMaterial({ color: '#0000ff' });
  const meshB = new THREE.Mesh(geometry, matB); // shared geometry
  meshB.name = 'Foot';
  meshB.position.set(3, 0, 0);
  meshB.rotation.y = Math.PI / 2;
  scene.add(meshB);
  return { scene, geometry, matA, matB, texture };
}

describe('reconstructScene (SPEC-V5 §4 geometry preservation)', () => {
  it('preserves hierarchy, materials, textures, UVs and indices; original untouched', () => {
    const { scene, geometry, matA, texture } = buildScene();
    const { vertices, layout } = extract(scene);
    const transform: TransformDescriptor = { type: 'translate', translate: [1, 0.5, 0] };
    const transformed = transformVertices(vertices, transform);
    const originalPositions = [...geometry.getAttribute('position').array];

    const { scene: cloned, bounds } = reconstructScene(scene, layout, transformed, transform);

    // Hierarchy + names preserved.
    expect(cloned.name).toBe('Root');
    expect(cloned.children[0].name).toBe('Arm');
    expect(meshesOf(cloned).map((m) => m.name)).toEqual(['Hand', 'Foot']);

    // World positions of the clone are exactly the distributed result.
    const roundTripped = worldPositions(cloned);
    expect(roundTripped).toHaveLength(transformed.length);
    for (let i = 0; i < transformed.length; i++) {
      expect(roundTripped[i]).toBeCloseTo(transformed[i], 5);
    }
    expect(bounds.isEmpty()).toBe(false);

    const [cloneA] = meshesOf(cloned);
    // Material cloned (clipping-safe) but properties/texture preserved.
    expect(cloneA.material).not.toBe(matA);
    const cloneMat = cloneA.material as THREE.MeshStandardMaterial;
    expect(cloneMat.color.getHexString()).toBe('ff0000');
    expect(cloneMat.map).toBe(texture);
    // UVs and indices byte-identical to the source geometry.
    expect([...cloneA.geometry.getAttribute('uv').array]).toEqual([
      ...geometry.getAttribute('uv').array,
    ]);
    expect([...cloneA.geometry.index!.array]).toEqual([...geometry.index!.array]);

    // Original scene/geometry never mutated.
    expect([...geometry.getAttribute('position').array]).toEqual(originalPositions);
  });

  it('clones shared geometry per occurrence so writebacks cannot corrupt siblings', () => {
    const { scene, geometry } = buildScene();
    const { vertices, layout } = extract(scene);
    const transform: TransformDescriptor = { type: 'scale', scale: [2, 1, 1] };
    const transformed = transformVertices(vertices, transform);

    const { scene: cloned } = reconstructScene(scene, layout, transformed, transform);
    const [cloneA, cloneB] = meshesOf(cloned);
    expect(cloneA.geometry).not.toBe(cloneB.geometry);
    expect(cloneA.geometry).not.toBe(geometry);
    // Different node transforms => different local writebacks from the
    // same source geometry; neither equals the untouched original.
    const a = [...cloneA.geometry.getAttribute('position').array];
    const b = [...cloneB.geometry.getAttribute('position').array];
    const orig = [...geometry.getAttribute('position').array];
    expect(a).not.toEqual(b);
    expect(a).not.toEqual(orig);
    expect(b).not.toEqual(orig);
    // Mutating one clone leaves the other and the original alone.
    cloneA.geometry.getAttribute('position').setX(0, 999);
    expect(cloneB.geometry.getAttribute('position').getX(0)).not.toBe(999);
    expect(geometry.getAttribute('position').getX(0)).not.toBe(999);
  });

  it('rotates existing normals with the descriptor (shared matrix math)', () => {
    const scene = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2), // normals +Z
      new THREE.MeshStandardMaterial(),
    );
    mesh.name = 'Panel';
    scene.add(mesh);
    const { vertices, layout } = extract(scene);
    const transform: TransformDescriptor = {
      type: 'rotate',
      rotate: { x: 0, y: Math.PI / 2, z: 0 },
    };
    const { scene: cloned } = reconstructScene(
      scene,
      layout,
      transformVertices(vertices, transform),
      transform,
    );
    const normal = meshesOf(cloned)[0].geometry.getAttribute('normal');
    // +Z rotated +90° about Y becomes +X.
    expect(normal.getX(0)).toBeCloseTo(1, 5);
    expect(normal.getY(0)).toBeCloseTo(0, 5);
    expect(normal.getZ(0)).toBeCloseTo(0, 5);
  });

  it('computes normals when the source geometry has none', () => {
    const scene = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
    );
    geo.setIndex([0, 1, 2]);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
    mesh.name = 'Tri';
    scene.add(mesh);
    const { vertices, layout } = extract(scene);
    expect(layout[0].hasNormal).toBe(false);
    const { scene: cloned } = reconstructScene(scene, layout, vertices, {
      type: 'scale',
      scale: [1, 1, 1],
    });
    const normal = meshesOf(cloned)[0].geometry.getAttribute('normal');
    expect(normal).toBeTruthy();
    expect(Math.abs(normal.getZ(0))).toBeCloseTo(1, 5);
  });

  it('preserves point primitives untransformed instead of corrupting them', () => {
    const { scene } = buildScene();
    const pointsGeo = new THREE.BufferGeometry();
    pointsGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([9, 9, 9]), 3),
    );
    const points = new THREE.Points(pointsGeo, new THREE.PointsMaterial());
    points.name = 'Stars';
    scene.add(points);
    const { vertices, layout } = extract(scene);
    const { scene: cloned } = reconstructScene(scene, layout, vertices, {
      type: 'translate',
      translate: [5, 0, 0],
    });
    let clonedPoints: THREE.Points | null = null;
    cloned.traverse((o) => {
      if ((o as THREE.Points).isPoints) clonedPoints = o as THREE.Points;
    });
    expect(clonedPoints).toBeTruthy();
    expect(clonedPoints!.geometry).not.toBe(pointsGeo);
    expect(clonedPoints!.geometry.getAttribute('position').getX(0)).toBe(9);
  });

  it('throws clear errors on mismatched layout, counts and non-finite data', () => {
    const { scene } = buildScene();
    const { vertices, layout } = extract(scene);
    expect(() => reconstructScene(scene, layout, vertices.slice(0, 3))).toThrow(
      /geometry layout expects/,
    );
    const broken = layout.map((e) => ({ ...e }));
    broken[1].vertexOffset += 1;
    expect(() => reconstructScene(scene, broken, vertices)).toThrow(/not contiguous/);
    const nan = new Float32Array(vertices);
    nan[0] = Number.NaN;
    expect(() => reconstructScene(scene, layout, nan)).toThrow(/NaN or infinite/);
    expect(() => reconstructScene(scene, layout.slice(0, 1), vertices.slice(0, layout[0].vertexCount * 3))).toThrow(
      /layout has 1 entries|not produced from this scene/,
    );
  });

  it('refuses raw unbaked skinned/morph scenes instead of silently corrupting them', () => {
    const scene = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    const skinned = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    skinned.name = 'Hero';
    scene.add(skinned);
    const { vertices, layout } = extract(scene);
    // Parsed GLBs are baked at parse time and never reach reconstruction
    // like this; a hand-built unbaked scene must still be refused.
    expect(() => reconstructScene(scene, layout, vertices)).toThrow(
      /Cannot reconstruct.*not baked to a static pose.*skinned-mesh \(Hero\)/,
    );
  });
});

describe('reveal clipping helpers', () => {
  it('sweeps the threshold from above the top to below the bottom', () => {
    expect(revealClipThresholdY(0, 10, 0)).toBeGreaterThan(10);
    expect(revealClipThresholdY(0, 10, 0.5)).toBeCloseTo(5, 5);
    expect(revealClipThresholdY(0, 10, 1)).toBeLessThan(0);
    // Progress is clamped.
    expect(revealClipThresholdY(0, 10, -1)).toBe(revealClipThresholdY(0, 10, 0));
    expect(revealClipThresholdY(0, 10, 2)).toBe(revealClipThresholdY(0, 10, 1));
    // Monotonic top-to-bottom.
    let prev = Number.POSITIVE_INFINITY;
    for (let p = 0; p <= 1.0001; p += 0.1) {
      const y = revealClipThresholdY(-2, 3, p);
      expect(y).toBeLessThan(prev);
      prev = y;
    }
  });

  it('builds a plane that keeps geometry above the threshold', () => {
    const bounds = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 10, 1));
    const plane = createRevealClippingPlane(bounds, 0.5);
    expect(plane.distanceToPoint(new THREE.Vector3(0, 9, 0))).toBeGreaterThan(0);
    expect(plane.distanceToPoint(new THREE.Vector3(0, 1, 0))).toBeLessThan(0);
  });

  it('applies modelTransform degrees/scale/position to an Object3D', () => {
    const obj = new THREE.Object3D();
    applyModelTransform(obj, {
      scale: { x: 2, y: 3, z: 4 },
      rotation: { x: 90, y: 0, z: -90 },
      position: { x: 1, y: 2, z: 3 },
      uniformScale: false,
    });
    expect(obj.scale.toArray()).toEqual([2, 3, 4]);
    expect(obj.rotation.x).toBeCloseTo(Math.PI / 2);
    expect(obj.rotation.z).toBeCloseTo(-Math.PI / 2);
    expect(obj.position.toArray()).toEqual([1, 2, 3]);

    const bounds = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 1, 1));
    const moved = transformedBounds(bounds, {
      ...DEFAULT_MODEL_TRANSFORM,
      position: { x: 10, y: 0, z: 0 },
    });
    expect(moved.min.x).toBeCloseTo(10);
    expect(moved.max.x).toBeCloseTo(11);
  });
});
