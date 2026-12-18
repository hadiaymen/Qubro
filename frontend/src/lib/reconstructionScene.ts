import * as THREE from 'three';
import { matrixFromDescriptor, type TransformDescriptor } from '@qubro/shared';
import {
  detectUnsupportedFeatures,
  type GeometryLayoutEntry,
} from '../utils/glb';

/**
 * Reconstruction engine (SPEC-V5 §1 steps 5–6, §4): writes the
 * distributed, world-space transformed vertices back into a cloned copy
 * of the original GLB scene so the final viewer shows the real model —
 * same hierarchy, materials, textures, UVs, indices and scene structure —
 * with only the supported POSITION (and NORMAL) attributes changed.
 *
 * Safety rules:
 *  - The original scene is never mutated. Every mesh gets its own cloned
 *    geometry (so geometry shared between meshes cannot corrupt a sibling
 *    when each occurrence receives its own transformed slice) and cloned
 *    materials (so the viewer's clipping planes never leak into the
 *    original). Textures stay shared by reference — they are read-only.
 *  - Local positions are recovered with the inverse of each mesh node's
 *    world matrix from the geometry layout, so nested translated /
 *    rotated / scaled nodes reconstruct exactly where they were.
 *  - Skinned meshes, morph targets and instanced meshes are refused with
 *    a clear error instead of being silently corrupted. Parsed GLBs
 *    never reach here in that state — parseGlb bakes skinned/morph
 *    geometry to the static pose first — so this guards scenes built
 *    elsewhere whose layout vertices were not baked. Point/line
 *    primitives are preserved untouched (they were reported as
 *    unsupported at parse time and never sent to the nodes).
 */

export class ReconstructionError extends Error {}

/** User-facing model transform applied to the viewer group (SPEC-V5 §2). */
export interface ModelTransform {
  scale: { x: number; y: number; z: number };
  /** Rotation in degrees in the UI/state; converted to radians for Three.js. */
  rotation: { x: number; y: number; z: number };
  position: { x: number; y: number; z: number };
  /** When true, editing any scale axis sets all three. */
  uniformScale: boolean;
}

export const DEFAULT_MODEL_TRANSFORM: ModelTransform = {
  scale: { x: 1, y: 1, z: 1 },
  rotation: { x: 0, y: 0, z: 0 },
  position: { x: 0, y: 0, z: 0 },
  uniformScale: false,
};

export interface ReconstructedScene {
  /** Cloned scene with transformed vertices written back. */
  scene: THREE.Group;
  /** World-space bounds of the reconstructed scene (before modelTransform). */
  bounds: THREE.Box3;
  center: THREE.Vector3;
  size: THREE.Vector3;
}

/** Triangle meshes with a POSITION attribute, in traversal order. */
function layoutMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry?.getAttribute?.('position')) meshes.push(mesh);
    }
  });
  return meshes;
}

function validateInputs(
  geometryLayout: GeometryLayoutEntry[],
  transformedVertices: Float32Array,
): void {
  if (transformedVertices.length % 3 !== 0) {
    throw new ReconstructionError(
      `Transformed vertex array length ${transformedVertices.length} is not a multiple of 3.`,
    );
  }
  let expectedOffset = 0;
  for (const entry of geometryLayout) {
    if (!Number.isInteger(entry.vertexCount) || entry.vertexCount < 0) {
      throw new ReconstructionError(
        `Geometry layout entry ${entry.index} ("${entry.meshName}") has an invalid vertex count ${entry.vertexCount}.`,
      );
    }
    if (entry.vertexOffset !== expectedOffset) {
      throw new ReconstructionError(
        `Geometry layout is not contiguous: entry ${entry.index} ("${entry.meshName}") starts at vertex ` +
          `${entry.vertexOffset}, expected ${expectedOffset}. The layout does not match the packed vertex array.`,
      );
    }
    if (entry.matrixWorld.length !== 16 || entry.matrixWorld.some((n) => !Number.isFinite(n))) {
      throw new ReconstructionError(
        `Geometry layout entry ${entry.index} ("${entry.meshName}") has an invalid world matrix.`,
      );
    }
    expectedOffset += entry.vertexCount;
  }
  if (transformedVertices.length !== expectedOffset * 3) {
    throw new ReconstructionError(
      `Transformed vertex array has ${transformedVertices.length / 3} vertices but the geometry layout ` +
        `expects ${expectedOffset}. Refusing to reconstruct a mismatched result.`,
    );
  }
  for (let i = 0; i < transformedVertices.length; i++) {
    if (!Number.isFinite(transformedVertices[i])) {
      throw new ReconstructionError(
        'Transformed vertex array contains NaN or infinite coordinates; refusing to reconstruct.',
      );
    }
  }
}

/**
 * Normal matrix (inverse-transpose of the upper 3×3) for a 4×4, or null
 * when the linear part is singular (e.g. a zero scale axis) and normals
 * must be recomputed from the new positions instead.
 */
function normalMatrixOf(m: THREE.Matrix4): THREE.Matrix3 | null {
  if (Math.abs(m.determinant()) < 1e-12) return null;
  return new THREE.Matrix3().getNormalMatrix(m);
}

/**
 * Apply distributed world-space transformed vertices to a clone of the
 * original scene.
 *
 * `transform` is the descriptor the nodes executed; it is used to rotate
 * existing normals analytically (inverse-transpose). When it is omitted,
 * or when a mesh has no normals, normals are recomputed from the
 * reconstructed positions so lighting always matches the geometry.
 */
export function reconstructScene(
  originalScene: THREE.Object3D,
  geometryLayout: GeometryLayoutEntry[],
  transformedVertices: Float32Array,
  transform?: TransformDescriptor | null,
): ReconstructedScene {
  validateInputs(geometryLayout, transformedVertices);

  const blockers = detectUnsupportedFeatures(originalScene).filter(
    (f) => f.kind === 'skinned-mesh' || f.kind === 'morph-targets' || f.kind === 'instanced-mesh',
  );
  if (blockers.length > 0) {
    const detail = blockers
      .map((b) => `${b.kind}${b.meshNames?.length ? ` (${b.meshNames.join(', ')})` : ''}`)
      .join('; ');
    throw new ReconstructionError(
      `Cannot reconstruct this model faithfully: it contains geometry that was not baked to a static pose at parse time: ${detail}.`,
    );
  }

  const scene = originalScene.clone(true) as THREE.Group;
  const meshes = layoutMeshes(scene);
  if (meshes.length !== geometryLayout.length) {
    throw new ReconstructionError(
      `Scene has ${meshes.length} triangle meshes with positions but the geometry layout has ` +
        `${geometryLayout.length} entries. The layout was not produced from this scene.`,
    );
  }

  // World-space normal transform from the distributed descriptor, built
  // with the shared matrix code so host and nodes agree exactly.
  let descriptorNormal: THREE.Matrix3 | null = null;
  if (transform) {
    const m = new THREE.Matrix4().fromArray([...matrixFromDescriptor(transform)]);
    descriptorNormal = normalMatrixOf(m);
  }

  const vertex = new THREE.Vector3();
  const normal = new THREE.Vector3();

  meshes.forEach((mesh, i) => {
    const entry = geometryLayout[i];
    // Clone geometry per occurrence: shared geometry must never let one
    // mesh's writeback corrupt another mesh using the same geometry.
    const geometry = mesh.geometry.clone();
    mesh.geometry = geometry;
    // Clone materials so viewer clipping planes stay local to this copy.
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((m) => m.clone())
      : mesh.material.clone();

    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    if (pos.count !== entry.vertexCount) {
      throw new ReconstructionError(
        `Mesh "${entry.meshName}" has ${pos.count} vertices but the geometry layout expects ` +
          `${entry.vertexCount}. The layout was not produced from this scene.`,
      );
    }

    const world = new THREE.Matrix4().fromArray(entry.matrixWorld);
    if (Math.abs(world.determinant()) < 1e-12) {
      throw new ReconstructionError(
        `Mesh "${entry.meshName}" has a singular world matrix (a zero scale axis in its node hierarchy); ` +
          'its local positions cannot be recovered.',
      );
    }
    const inverseWorld = world.clone().invert();

    const base = entry.vertexOffset * 3;
    for (let v = 0; v < entry.vertexCount; v++) {
      vertex
        .set(
          transformedVertices[base + v * 3],
          transformedVertices[base + v * 3 + 1],
          transformedVertices[base + v * 3 + 2],
        )
        .applyMatrix4(inverseWorld);
      pos.setXYZ(v, vertex.x, vertex.y, vertex.z);
    }
    pos.needsUpdate = true;

    const normalAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (normalAttr && descriptorNormal) {
      // local normal -> world normal (mesh world matrix) -> transformed
      // world normal (descriptor) -> back to local (inverse mesh world).
      const toWorld = normalMatrixOf(world);
      const toLocal = normalMatrixOf(inverseWorld);
      if (toWorld && toLocal) {
        for (let v = 0; v < entry.vertexCount; v++) {
          normal
            .fromBufferAttribute(normalAttr, v)
            .applyMatrix3(toWorld)
            .applyMatrix3(descriptorNormal)
            .applyMatrix3(toLocal)
            .normalize();
          normalAttr.setXYZ(v, normal.x, normal.y, normal.z);
        }
        normalAttr.needsUpdate = true;
      } else {
        geometry.computeVertexNormals();
      }
    } else {
      // No normals in the source, no descriptor to transform them with,
      // or a singular descriptor: derive them from the new positions.
      geometry.computeVertexNormals();
    }

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  });

  // Point/line primitives: clone their geometry/materials too so the
  // viewer can clip them with the reveal plane without touching the
  // original scene. Their positions are preserved untransformed.
  scene.traverse((obj) => {
    const anyObj = obj as THREE.Object3D & { isPoints?: boolean; isLine?: boolean };
    if (anyObj.isPoints || anyObj.isLine) {
      const drawable = obj as THREE.Points | THREE.Line;
      drawable.geometry = drawable.geometry.clone();
      drawable.material = Array.isArray(drawable.material)
        ? drawable.material.map((m) => m.clone())
        : drawable.material.clone();
    }
  });

  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(scene);
  if (bounds.isEmpty()) {
    throw new ReconstructionError('Reconstructed scene has empty bounds; there is no geometry to display.');
  }
  return {
    scene,
    bounds,
    center: bounds.getCenter(new THREE.Vector3()),
    size: bounds.getSize(new THREE.Vector3()),
  };
}

/** Dispose cloned geometries/materials. Textures are shared with the original and left alone. */
export function disposeReconstructedScene(scene: THREE.Object3D): void {
  scene.traverse((obj) => {
    const drawable = obj as THREE.Mesh;
    if (drawable.geometry) drawable.geometry.dispose();
    const materials = Array.isArray(drawable.material)
      ? drawable.material
      : drawable.material
        ? [drawable.material]
        : [];
    for (const m of materials) m.dispose();
  });
}

/**
 * Y threshold of the top-to-bottom reveal at `progress` (0 = nothing
 * revealed yet, threshold just above the top; 1 = fully revealed,
 * threshold just below the bottom). Pure and testable; the viewer feeds
 * the result into a Three.js clipping plane so the actual geometry is
 * revealed, never an image or DOM layer.
 */
export function revealClipThresholdY(minY: number, maxY: number, progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  const margin = Math.max((maxY - minY) * 0.001, 1e-6);
  const top = maxY + margin;
  const bottom = minY - margin;
  return top + (bottom - top) * p;
}

/** Clipping plane keeping geometry at or above the reveal threshold. */
export function createRevealClippingPlane(
  bounds: THREE.Box3,
  progress: number,
): THREE.Plane {
  return new THREE.Plane(
    new THREE.Vector3(0, 1, 0),
    -revealClipThresholdY(bounds.min.y, bounds.max.y, progress),
  );
}

/** Apply a ModelTransform to an Object3D (group) — degrees become radians. */
export function applyModelTransform(object: THREE.Object3D, t: ModelTransform): void {
  object.scale.set(t.scale.x, t.scale.y, t.scale.z);
  object.rotation.set(
    THREE.MathUtils.degToRad(t.rotation.x),
    THREE.MathUtils.degToRad(t.rotation.y),
    THREE.MathUtils.degToRad(t.rotation.z),
  );
  object.position.set(t.position.x, t.position.y, t.position.z);
  object.updateMatrixWorld(true);
}

/** Bounds of `bounds` after a ModelTransform — the reveal's world-space Y range. */
export function transformedBounds(bounds: THREE.Box3, t: ModelTransform): THREE.Box3 {
  const holder = new THREE.Object3D();
  applyModelTransform(holder, t);
  return bounds.clone().applyMatrix4(holder.matrixWorld);
}
