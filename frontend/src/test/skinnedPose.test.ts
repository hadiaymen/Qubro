import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { transformVertices, type TransformDescriptor } from '@qubro/shared';
import {
  bakeStaticPose,
  detectUnsupportedFeatures,
  parseGlb,
} from '../utils/glb';
import { reconstructScene } from '../lib/reconstructionScene';
import {
  SKINNED_FIXTURE,
  makeMorphOnlyGlb,
  makeSkinnedAnimatedGlb,
} from './skinnedFixture';

/**
 * Independent reference skinning, computed straight from the fixture's
 * glTF inputs (joint TRS + inverse bind matrices + morph deltas) with
 * plain matrix math — deliberately not using THREE.Skeleton or the
 * production bake code, so a bug there cannot hide here.
 *
 * World posed vertex = Σⱼ wⱼ · (jointWorldⱼ · IBMⱼ) · morphBakedPos
 * (glTF model-space skinning; mesh nodes are identity-transformed).
 */
function referenceBoneMatrices(): THREE.Matrix4[] {
  const f = SKINNED_FIXTURE;
  const hipsWorld = new THREE.Matrix4().makeTranslation(...f.hips.translation);
  const spineLocal = new THREE.Matrix4().compose(
    new THREE.Vector3(...f.spine.translation),
    new THREE.Quaternion(...f.spine.rotation),
    new THREE.Vector3(1, 1, 1),
  );
  const spineWorld = hipsWorld.clone().multiply(spineLocal);
  const jointWorlds = [hipsWorld, spineWorld];
  return jointWorlds.map((world, j) =>
    world.clone().multiply(new THREE.Matrix4().fromArray([...f.inverseBindMatrices[j]])),
  );
}

function referencePosed(
  positions: ReadonlyArray<readonly number[]>,
  weights: ReadonlyArray<readonly [number, number]>,
  morph: { weight: number; delta: readonly number[] } | null,
): THREE.Vector3[] {
  const bones = referenceBoneMatrices();
  return positions.map((pos, i) => {
    const base = new THREE.Vector3(pos[0], pos[1], pos[2]);
    if (morph) {
      base.x += morph.delta[0] * morph.weight;
      base.y += morph.delta[1] * morph.weight;
      base.z += morph.delta[2] * morph.weight;
    }
    const out = new THREE.Vector3();
    weights[i].forEach((w, j) => {
      if (w === 0) return;
      out.add(base.clone().applyMatrix4(bones[j]).multiplyScalar(w));
    });
    return out;
  });
}

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

describe('skinned/animated GLB static-pose baking (user file: sas__cs2_agent_model_blue.glb)', () => {
  it('parses without blockers, reports static-pose notices, CREATE can proceed', async () => {
    const parsed = await parseGlb(makeSkinnedAnimatedGlb());
    expect(parsed.stats.animations).toBe(1);
    expect(parsed.stats.meshes).toBe(3);
    expect(parsed.stats.vertices).toBe(12);
    // The exact user failure: skinned + animation used to block CREATE.
    expect(parsed.stats.unsupportedFeatures).toEqual([]);
    const notices = parsed.stats.notices.join(' ');
    expect(notices).toMatch(/Skinned mesh\(es\) detected: QUBRO baked the model.s static pose/);
    expect(notices).toContain('Object_7');
    expect(notices).toContain('Object_8');
    expect(notices).toMatch(/Morph target\(s\) detected: QUBRO baked them at their default weights/);
    expect(notices).toMatch(/Animation clip\(s\) detected: QUBRO does not play GLB animations/);
    expect(notices).toMatch(/static pose/);
  });

  it('bakes posed world vertices matching an independent reference within 1e-5', async () => {
    const f = SKINNED_FIXTURE;
    const parsed = await parseGlb(makeSkinnedAnimatedGlb());

    const expected7 = referencePosed(f.object7.positions, f.object7.weights, {
      weight: f.morphWeight,
      delta: f.morphPositionDelta,
    });
    const expected8 = referencePosed(f.object8.positions, f.object8.weights, null);
    const expectedProp = f.prop.positions.map(
      (p) => new THREE.Vector3(p[0] + f.prop.nodeTranslation[0], p[1], p[2]),
    );
    const expected = [...expected7, ...expected8, ...expectedProp];

    expect(parsed.vertices).toHaveLength(expected.length * 3);
    let maxDiff = 0;
    expected.forEach((v, i) => {
      maxDiff = Math.max(
        maxDiff,
        Math.abs(parsed.vertices[i * 3] - v.x),
        Math.abs(parsed.vertices[i * 3 + 1] - v.y),
        Math.abs(parsed.vertices[i * 3 + 2] - v.z),
      );
    });
    expect(maxDiff).toBeLessThanOrEqual(1e-5);

    // Baking was actually applied: posed vertices differ from bind pose.
    // Object_7 v3 bind (1,2,0) -> posed (0,3,1) (spine rotation + morph z).
    expect(parsed.vertices[9]).toBeCloseTo(0, 5);
    expect(parsed.vertices[10]).toBeCloseTo(3, 5);
    expect(parsed.vertices[11]).toBeCloseTo(1, 5);
    // Layout aligns with traversal order.
    expect(parsed.geometryLayout.map((e) => e.meshName)).toEqual(['Object_7', 'Object_8', 'Prop']);
    expect(parsed.geometryLayout.map((e) => e.vertexOffset)).toEqual([0, 6, 9]);
  });

  it('bakes normals consistently (morph delta then skinning rotation)', async () => {
    const parsed = await parseGlb(makeSkinnedAnimatedGlb());
    const [object7] = meshesOf(parsed.scene);
    const normal = object7.geometry.getAttribute('normal');
    // v0: base (0,0,1) + 0.5*(2,0,0) = (1,0,1), hips identity, normalized.
    expect(normal.getX(0)).toBeCloseTo(Math.SQRT1_2, 5);
    expect(normal.getY(0)).toBeCloseTo(0, 5);
    expect(normal.getZ(0)).toBeCloseTo(Math.SQRT1_2, 5);
    // v3: base (1,0,0) + (1,0,0) = (2,0,0), spine Rz90 -> (0,2,0) -> (0,1,0).
    expect(normal.getX(3)).toBeCloseTo(0, 5);
    expect(normal.getY(3)).toBeCloseTo(1, 5);
    expect(normal.getZ(3)).toBeCloseTo(0, 5);
    // v5: base (1,0,0)+(1,0,0)=(2,0,0); blended 0.25*I + 0.75*Rz90
    // applied to (2,0,0) = (0.5, 1.5, 0), normalized.
    const len = Math.hypot(0.5, 1.5);
    expect(normal.getX(5)).toBeCloseTo(0.5 / len, 5);
    expect(normal.getY(5)).toBeCloseTo(1.5 / len, 5);
    expect(normal.getZ(5)).toBeCloseTo(0, 5);
  });

  it('leaves a plain static scene: no SkinnedMesh, no skin/morph attributes, hierarchy/material/UV/index preserved', async () => {
    const parsed = await parseGlb(makeSkinnedAnimatedGlb());
    let skinnedCount = 0;
    parsed.scene.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinnedCount += 1;
    });
    expect(skinnedCount).toBe(0);
    const meshes = meshesOf(parsed.scene);
    expect(meshes.map((m) => m.name)).toEqual(['Object_7', 'Object_8', 'Prop']);
    for (const mesh of meshes) {
      expect(mesh.geometry.getAttribute('skinIndex')).toBeUndefined();
      expect(mesh.geometry.getAttribute('skinWeight')).toBeUndefined();
      expect(Object.keys(mesh.geometry.morphAttributes)).toEqual([]);
      expect(mesh.morphTargetInfluences).toBeUndefined();
    }
    const [object7] = meshes;
    expect([...object7.geometry.index!.array]).toEqual([...SKINNED_FIXTURE.object7.indices]);
    expect(object7.geometry.getAttribute('uv')).toBeTruthy();
    const material = object7.material as THREE.MeshStandardMaterial;
    expect(material.name).toBe('AgentBlue');
    expect(material.color.r).toBeCloseTo(0.1, 5);
    // Joint nodes remain in the hierarchy.
    const names: string[] = [];
    parsed.scene.traverse((o) => names.push(o.name));
    expect(names).toContain('Hips');
    expect(names).toContain('Spine');
    // Posed bounding box reflects the static pose, not bind pose.
    expect(parsed.stats.boundingBox.max[1]).toBeCloseTo(4, 5); // Object_8 posed top
    expect(parsed.stats.boundingBox.min[0]).toBeCloseTo(-2, 5); // Object_8 posed left
  });

  it('reconstructs the static pose; distributed-vs-local within 1e-5', async () => {
    const parsed = await parseGlb(makeSkinnedAnimatedGlb());
    const transform: TransformDescriptor = { type: 'translate', translate: [0.5, -0.25, 2] };
    const transformed = transformVertices(parsed.vertices, transform);
    const { scene: cloned, bounds } = reconstructScene(
      parsed.scene,
      parsed.geometryLayout,
      transformed,
      transform,
    );
    expect(bounds.isEmpty()).toBe(false);
    // World positions of the clone are exactly the distributed result.
    cloned.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let maxDiff = 0;
    let offset = 0;
    for (const mesh of meshesOf(cloned)) {
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        maxDiff = Math.max(
          maxDiff,
          Math.abs(v.x - transformed[offset]),
          Math.abs(v.y - transformed[offset + 1]),
          Math.abs(v.z - transformed[offset + 2]),
        );
        offset += 3;
      }
    }
    expect(offset).toBe(transformed.length);
    expect(maxDiff).toBeLessThanOrEqual(1e-5);
    // Identity transform reconstructs the posed model itself.
    const identity = reconstructScene(parsed.scene, parsed.geometryLayout, parsed.vertices, {
      type: 'scale',
      scale: [1, 1, 1],
    });
    expect(identity.bounds.max.y).toBeCloseTo(4, 5);
  });

  it('bakes morph-only models at default weights with a notice, no blockers', async () => {
    const parsed = await parseGlb(makeMorphOnlyGlb());
    expect(parsed.stats.unsupportedFeatures).toEqual([]);
    expect(parsed.stats.notices.join(' ')).toMatch(/Morph target\(s\) detected/);
    expect(parsed.stats.notices.join(' ')).toContain('Face');
    // z = 0 + 0.25 * 4 = 1 for every vertex.
    for (let i = 0; i < 3; i++) expect(parsed.vertices[i * 3 + 2]).toBeCloseTo(1, 5);
    const [face] = meshesOf(parsed.scene);
    const normal = face.geometry.getAttribute('normal');
    // (0,0,1) + 0.25*(4,0,0) = (1,0,1) normalized.
    expect(normal.getX(0)).toBeCloseTo(Math.SQRT1_2, 5);
    expect(normal.getZ(0)).toBeCloseTo(Math.SQRT1_2, 5);
    expect(Object.keys(face.geometry.morphAttributes)).toEqual([]);
  });

  it('matches THREE.SkinnedMesh.applyBoneTransform for a hand-built rig', () => {
    const scene = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'Hips';
    hips.position.set(0, 1, 0);
    const spine = new THREE.Bone();
    spine.name = 'Spine';
    spine.position.set(0, 1, 0);
    spine.rotation.z = Math.PI / 3;
    hips.add(spine);
    scene.add(hips);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 1, 0, 1, 2, 0, 0, 3, 0]), 3),
    );
    geo.setAttribute(
      'skinIndex',
      new THREE.BufferAttribute(new Uint16Array([0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0]), 4),
    );
    geo.setAttribute(
      'skinWeight',
      new THREE.BufferAttribute(new Float32Array([0.5, 0.5, 0, 0, 1, 0, 0, 0, 0.25, 0.75, 0, 0]), 4),
    );
    geo.setIndex([0, 1, 2]);
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    mesh.name = 'Hero';
    scene.add(mesh);
    const skeleton = new THREE.Skeleton(
      [hips, spine],
      [
        new THREE.Matrix4().makeTranslation(0, -1, 0),
        new THREE.Matrix4().makeTranslation(0, -2, 0),
      ],
    );
    mesh.bind(skeleton);
    scene.updateMatrixWorld(true);
    skeleton.update();

    // Reference: three's own CPU skinning, per vertex, before baking.
    const source = geo.getAttribute('position');
    const reference: THREE.Vector3[] = [];
    for (let i = 0; i < source.count; i++) {
      reference.push(
        mesh.applyBoneTransform(i, new THREE.Vector3().fromBufferAttribute(source, i)),
      );
    }

    const report = bakeStaticPose(scene);
    expect(report.skinnedMeshes).toBe(1);
    expect(report.skinnedMeshNames).toEqual(['Hero']);
    const [baked] = meshesOf(scene);
    expect((baked as THREE.SkinnedMesh).isSkinnedMesh).toBeUndefined();
    const pos = baked.geometry.getAttribute('position');
    reference.forEach((expected, i) => {
      expect(pos.getX(i)).toBeCloseTo(expected.x, 5);
      expect(pos.getY(i)).toBeCloseTo(expected.y, 5);
      expect(pos.getZ(i)).toBeCloseTo(expected.z, 5);
    });
    // Original geometry object was cloned, not mutated.
    expect(source.getX(1)).toBe(1);
    expect(source.getY(1)).toBe(2);
  });

  it('does not corrupt siblings sharing geometry (skinned + plain, two skeletons)', () => {
    const scene = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
    );
    geo.setAttribute(
      'skinIndex',
      new THREE.BufferAttribute(new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 4),
    );
    geo.setAttribute(
      'skinWeight',
      new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
    );
    geo.setIndex([0, 1, 2]);
    const mat = new THREE.MeshStandardMaterial();

    const boneA = new THREE.Bone();
    boneA.position.set(0, 2, 0);
    scene.add(boneA);
    const skinnedA = new THREE.SkinnedMesh(geo, mat);
    skinnedA.name = 'A';
    scene.add(skinnedA);
    skinnedA.bind(new THREE.Skeleton([boneA], [new THREE.Matrix4()]));

    const boneB = new THREE.Bone();
    boneB.position.set(10, 0, 0);
    scene.add(boneB);
    const skinnedB = new THREE.SkinnedMesh(geo, mat);
    skinnedB.name = 'B';
    scene.add(skinnedB);
    skinnedB.bind(new THREE.Skeleton([boneB], [new THREE.Matrix4()]));

    const plain = new THREE.Mesh(geo, mat);
    plain.name = 'Plain';
    plain.position.set(0, 0, 5);
    scene.add(plain);

    const report = bakeStaticPose(scene);
    expect(report.skinnedMeshes).toBe(2);
    const byName = Object.fromEntries(meshesOf(scene).map((m) => [m.name, m]));
    // A posed by boneA (+2y), B by boneB (+10x), plain untouched.
    expect(byName.A.geometry.getAttribute('position').getY(0)).toBeCloseTo(2, 5);
    expect(byName.B.geometry.getAttribute('position').getX(0)).toBeCloseTo(10, 5);
    expect(byName.Plain.geometry).toBe(geo);
    expect(geo.getAttribute('position').getX(0)).toBe(0);
    expect(geo.getAttribute('position').getY(0)).toBe(0);
  });

  it('throws a clear error for a skinned mesh that cannot be baked faithfully', () => {
    const scene = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    geo.setAttribute(
      'skinIndex',
      new THREE.BufferAttribute(new Uint16Array([7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 4),
    );
    geo.setAttribute(
      'skinWeight',
      new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
    );
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    mesh.name = 'Broken';
    scene.add(mesh);
    const bone = new THREE.Bone();
    scene.add(bone);
    mesh.bind(new THREE.Skeleton([bone], [new THREE.Matrix4()]));
    expect(() => bakeStaticPose(scene)).toThrow(/references joint 7.*cannot be baked faithfully/);

    const noSkeleton = new THREE.Group();
    const orphan = new THREE.SkinnedMesh(geo.clone(), new THREE.MeshStandardMaterial());
    orphan.name = 'Orphan';
    noSkeleton.add(orphan);
    expect(() => bakeStaticPose(noSkeleton)).toThrow(/missing its skeleton.*cannot be baked faithfully/);
  });

  it('keeps genuine blockers blocking (instanced, non-triangle, missing position)', () => {
    const scene = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    const mat = new THREE.MeshStandardMaterial();
    const instanced = new THREE.InstancedMesh(geo.clone(), mat, 2);
    instanced.name = 'Trees';
    scene.add(instanced);
    const points = new THREE.Points(geo.clone(), new THREE.PointsMaterial());
    points.name = 'Stars';
    scene.add(points);
    const empty = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    empty.name = 'Empty';
    scene.add(empty);

    const features = detectUnsupportedFeatures(scene);
    const byKind = Object.fromEntries(features.map((f) => [f.kind, f]));
    expect(byKind['instanced-mesh'].severity).toBe('blocking');
    expect(byKind['non-triangle-primitive'].severity).toBe('blocking');
    expect(byKind['missing-position'].severity).toBe('blocking');
  });
});
