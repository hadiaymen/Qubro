import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MAX_GLB_BYTES } from '@qubro/shared';

/**
 * Supported GLB subset for distributed vertex transformation + faithful
 * reconstruction (SPEC-V5 §4):
 *  - binary glTF 2.0, static triangle meshes (indexed or non-indexed),
 *  - arbitrary node hierarchy / node transforms, shared geometry (cloned
 *    per mesh occurrence during reconstruction, never mutated in place),
 *  - materials/textures, UVs, normals, vertex colours and indices, all
 *    preserved untouched by the writeback in lib/reconstructionScene.ts,
 *  - the required extensions in SUPPORTED_REQUIRED_EXTENSIONS below.
 * Anything outside that subset is detected and reported in
 * `stats.unsupportedFeatures` (skinned meshes, morph targets, animations,
 * point/line primitives, instanced meshes) or rejected outright when it
 * cannot be interpreted safely (Draco/meshopt compression and any other
 * unsupported *required* extension). Nothing is silently corrupted: the
 * reconstruction helper refuses skinned/morph scenes, and point/line
 * primitives are preserved untransformed rather than fed to the workers.
 */
export type UnsupportedFeatureKind =
  | 'skinned-mesh'
  | 'morph-targets'
  | 'animations'
  | 'non-triangle-primitive'
  | 'instanced-mesh'
  | 'missing-position'
  | 'unsupported-required-extension';

export interface UnsupportedFeature {
  kind: UnsupportedFeatureKind;
  /** Human-readable explanation safe to show in the UI. */
  message: string;
  /** First affected mesh/node names (capped), when applicable. */
  meshNames?: string[];
  /** How many scene objects are affected, when applicable. */
  count?: number;
}

/**
 * One triangle mesh's slice of the packed world-space vertex array, in
 * scene traversal order — the same order `vertices` was extracted in and
 * the order reconstruction walks the cloned scene. `matrixWorld` is the
 * mesh node's world matrix (16 column-major elements) at parse time;
 * reconstruction inverts it to write transformed world vertices back into
 * the mesh's local space.
 */
export interface GeometryLayoutEntry {
  /** Position in traversal order (0-based). */
  index: number;
  meshName: string;
  /** Offset of this mesh's first vertex in the packed array (in vertices). */
  vertexOffset: number;
  vertexCount: number;
  /** 16 column-major elements of the mesh node's matrixWorld. */
  matrixWorld: number[];
  indexed: boolean;
  hasNormal: boolean;
  hasUv: boolean;
  hasColor: boolean;
}

export interface ModelStats {
  vertices: number;
  triangles: number;
  meshes: number;
  textures: number;
  materials: number;
  animations: number;
  hierarchy: string[];
  boundingBox: { min: [number, number, number]; max: [number, number, number]; size: [number, number, number] };
  /**
   * Human-readable descriptions of features outside the supported
   * subset; empty for a fully supported model. Structured detail is
   * available from detectUnsupportedFeatures().
   */
  unsupportedFeatures: string[];
}

export interface ParsedModel {
  stats: ModelStats;
  /** Packed world-space vertex positions (x,y,z), traversal order. */
  vertices: Float32Array;
  scene: THREE.Group;
  /** Per-mesh slices of `vertices`, traversal order. */
  geometryLayout: GeometryLayoutEntry[];
}

export class GlbError extends Error {}

/** Magic-byte check: a binary GLB starts with ASCII "glTF" (0x46546C67). */
export function isGlbMagic(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 12) return false;
  const v = new DataView(buffer);
  return v.getUint32(0, true) === 0x46546c67;
}

export function validateGlbFile(file: File): string | null {
  if (file.size > MAX_GLB_BYTES) {
    return `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB — the limit is 50 MB.`;
  }
  if (file.size < 12) return 'File is too small to be a GLB model.';
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.glb')) {
    return 'Unsupported file type — upload a binary .glb 3D model (JSON .gltf is not accepted).';
  }
  return null;
}

const MAX_VERTICES = 10_000_000;

/**
 * Required glTF extensions QUBRO can interpret faithfully: GLTFLoader
 * handles them natively and none of them changes how positions are
 * written back. Any other entry in `extensionsRequired` is rejected —
 * per the glTF spec a required extension must be understood, and
 * guessing would risk silently corrupting the model.
 */
export const SUPPORTED_REQUIRED_EXTENSIONS: ReadonlySet<string> = new Set([
  'KHR_texture_transform',
  'KHR_mesh_quantization',
  'KHR_lights_punctual',
  'KHR_materials_unlit',
  'KHR_materials_emissive_strength',
  'KHR_materials_ior',
  'KHR_materials_specular',
  'KHR_materials_transmission',
  'KHR_materials_volume',
  'KHR_materials_clearcoat',
  'KHR_materials_sheen',
  'KHR_materials_iridescence',
  'KHR_materials_anisotropy',
  'KHR_materials_dispersion',
  'EXT_texture_webp',
]);

interface GlbJson {
  extensionsRequired?: string[];
  meshes?: unknown[];
  scenes?: unknown[];
  nodes?: unknown[];
}

/** Structural GLB validation before GLTFLoader, with clear user errors. */
export function inspectGlb(buffer: ArrayBuffer): GlbJson {
  if (!isGlbMagic(buffer)) {
    throw new GlbError('Not a valid GLB file — the magic bytes are not "glTF". The file may be corrupted or not a binary glTF.');
  }
  const view = new DataView(buffer);
  const version = view.getUint32(4, true);
  if (version !== 2) throw new GlbError(`Unsupported GLB version ${version}; QUBRO accepts binary glTF 2.0.`);
  const declaredLength = view.getUint32(8, true);
  if (declaredLength > buffer.byteLength) {
    throw new GlbError('This GLB is truncated: its header declares more bytes than the file contains.');
  }
  if (buffer.byteLength < 20) throw new GlbError('This GLB is truncated before its JSON chunk.');
  const jsonLength = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== 0x4e4f534a) throw new GlbError('This GLB is corrupted: the first chunk is not JSON.');
  if (20 + jsonLength > buffer.byteLength) throw new GlbError('This GLB is truncated inside its JSON chunk.');
  let json: GlbJson;
  try {
    json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)).replace(/\0+$/g, '').trim()) as GlbJson;
  } catch {
    throw new GlbError('This GLB is corrupted: its JSON chunk cannot be parsed.');
  }
  const required = json.extensionsRequired ?? [];
  if (required.includes('KHR_draco_mesh_compression')) {
    throw new GlbError('This GLB uses Draco mesh compression, which QUBRO does not decode yet. Export it without Draco compression and upload again.');
  }
  if (required.includes('EXT_meshopt_compression')) {
    throw new GlbError('This GLB uses meshopt compression, which QUBRO does not decode yet. Export it without meshopt compression and upload again.');
  }
  const unsupportedRequired = required.filter((e) => !SUPPORTED_REQUIRED_EXTENSIONS.has(e));
  if (unsupportedRequired.length > 0) {
    throw new GlbError(
      `This GLB requires glTF extension${unsupportedRequired.length > 1 ? 's' : ''} QUBRO does not support: ` +
        `${unsupportedRequired.join(', ')}. Re-export it without ${unsupportedRequired.length > 1 ? 'those extensions' : 'that extension'} and upload again.`,
    );
  }
  return json;
}

function collectStats(scene: THREE.Group): Omit<ModelStats, 'boundingBox'> {
  let vertices = 0;
  let triangles = 0;
  let meshes = 0;
  const textures = new Set<string>();
  const materials = new Set<string>();
  const hierarchy: string[] = [];
  scene.traverse((obj) => {
    hierarchy.push(`${'  '.repeat(Math.min(obj.parent ? depthOf(obj) : 0, 6))}${obj.type}${obj.name ? ` — ${obj.name}` : ''}`);
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      meshes += 1;
      const geo = mesh.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute('position');
      if (pos) {
        vertices += pos.count;
        triangles += geo.index ? geo.index.count / 3 : pos.count / 3;
      }
      const mat = mesh.material as THREE.Material | THREE.Material[];
      const mats = Array.isArray(mat) ? mat : [mat];
      for (const m of mats) {
        if (m) {
          materials.add(m.uuid);
          const rec = m as unknown as Record<string, unknown>;
          for (const v of Object.values(rec)) {
            if (v && (v as THREE.Texture).isTexture) textures.add((v as THREE.Texture).uuid);
          }
        }
      }
    }
  });
  return {
    vertices,
    triangles: Math.floor(triangles),
    meshes,
    textures: textures.size,
    materials: materials.size,
    animations: 0,
    hierarchy: hierarchy.slice(0, 200),
    unsupportedFeatures: [],
  };
}

function depthOf(obj: THREE.Object3D): number {
  let d = 0;
  let p = obj.parent;
  while (p) {
    d += 1;
    p = p.parent;
  }
  return d;
}

const UNSUPPORTED_MESSAGES: Record<UnsupportedFeatureKind, string> = {
  'skinned-mesh':
    'Skinned mesh(es) detected: skeletal animation is outside the supported subset, so distributed vertex transformation would not be applied faithfully.',
  'morph-targets':
    'Morph target(s) detected: morphing is outside the supported subset, so distributed vertex transformation would not be applied faithfully.',
  animations:
    'Animation clip(s) detected: QUBRO does not play GLB animations; the reconstructed model is shown in its static pose.',
  'non-triangle-primitive':
    'Point/line primitive(s) detected: only triangle meshes are distributed to nodes; point/line geometry is preserved untransformed.',
  'instanced-mesh':
    'Instanced mesh(es) detected: GPU instancing is outside the supported subset, so per-instance geometry cannot be transformed faithfully.',
  'missing-position':
    'Mesh(es) without a POSITION attribute detected: they carry no vertices to process and are preserved as-is.',
  'unsupported-required-extension':
    'Unsupported required glTF extension(s) detected.',
};

/**
 * Detect scene features outside the supported subset (see the subset
 * definition at the top of this file). Pure scene walk — also used by
 * the reconstruction helper to refuse scenes it cannot write back
 * faithfully. Findings are aggregated by kind so a model with hundreds
 * of skinned meshes reports one entry, not hundreds.
 */
export function detectUnsupportedFeatures(
  scene: THREE.Object3D,
  options: { animationCount?: number; extensionsRequired?: string[] } = {},
): UnsupportedFeature[] {
  const found = new Map<UnsupportedFeatureKind, { count: number; meshNames: string[] }>();
  const note = (kind: UnsupportedFeatureKind, name: string) => {
    const entry = found.get(kind) ?? { count: 0, meshNames: [] };
    entry.count += 1;
    if (name && entry.meshNames.length < 5 && !entry.meshNames.includes(name)) {
      entry.meshNames.push(name);
    }
    found.set(kind, entry);
  };
  scene.traverse((obj) => {
    const anyObj = obj as THREE.Object3D & {
      isPoints?: boolean; isLine?: boolean; isSkinnedMesh?: boolean; isInstancedMesh?: boolean;
    };
    if (anyObj.isPoints || anyObj.isLine) {
      note('non-triangle-primitive', obj.name);
      return;
    }
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const geo = mesh.geometry as THREE.BufferGeometry;
    if (anyObj.isSkinnedMesh || geo?.getAttribute?.('skinIndex') || geo?.getAttribute?.('skinWeight')) {
      note('skinned-mesh', obj.name);
    }
    if (anyObj.isInstancedMesh) note('instanced-mesh', obj.name);
    const morphs = geo?.morphAttributes ? Object.values(geo.morphAttributes).flat() : [];
    if (morphs.length > 0 || (mesh.morphTargetInfluences?.length ?? 0) > 0) {
      note('morph-targets', obj.name);
    }
    if (!geo?.getAttribute?.('position')) note('missing-position', obj.name);
  });
  const out: UnsupportedFeature[] = [];
  for (const [kind, { count, meshNames }] of found) {
    out.push({ kind, message: UNSUPPORTED_MESSAGES[kind], count, meshNames });
  }
  if ((options.animationCount ?? 0) > 0) {
    out.push({
      kind: 'animations',
      message: UNSUPPORTED_MESSAGES.animations,
      count: options.animationCount,
    });
  }
  const unsupportedRequired = (options.extensionsRequired ?? []).filter(
    (e) => !SUPPORTED_REQUIRED_EXTENSIONS.has(e),
  );
  if (unsupportedRequired.length > 0) {
    out.push({
      kind: 'unsupported-required-extension',
      message: `Unsupported required glTF extension(s): ${unsupportedRequired.join(', ')}.`,
      count: unsupportedRequired.length,
      meshNames: unsupportedRequired,
    });
  }
  return out;
}

/** Parse a GLB ArrayBuffer with GLTFLoader and extract stats + packed vertices. */
export async function parseGlb(buffer: ArrayBuffer): Promise<ParsedModel> {
  const json = inspectGlb(buffer);
  const loader = new GLTFLoader();
  let gltf;
  try {
    gltf = await loader.parseAsync(buffer, '');
  } catch (e) {
    throw new GlbError(`Could not parse this GLB file: ${(e as Error).message}`);
  }
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const base = collectStats(scene);
  if (base.vertices > MAX_VERTICES) {
    throw new GlbError(`This GLB has ${base.vertices.toLocaleString()} vertices; QUBRO accepts at most ${MAX_VERTICES.toLocaleString()} vertices per model.`);
  }
  base.animations = gltf.animations.length;
  base.unsupportedFeatures = detectUnsupportedFeatures(scene, {
    animationCount: gltf.animations.length,
    extensionsRequired: json.extensionsRequired ?? [],
  }).map((f) =>
    f.meshNames && f.meshNames.length > 0
      ? `${f.message} Affected: ${f.meshNames.join(', ')}${(f.count ?? 0) > f.meshNames.length ? ` (+${(f.count ?? 0) - f.meshNames.length} more)` : ''}.`
      : f.message,
  );
  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  box.getSize(size);
  const stats: ModelStats = {
    ...base,
    boundingBox: {
      min: [box.min.x, box.min.y, box.min.z],
      max: [box.max.x, box.max.y, box.max.z],
      size: [size.x, size.y, size.z],
    },
  };
  // Extract world-space vertex positions in traversal order. Applying
  // each mesh node's matrixWorld keeps distributed output aligned with
  // the rendered scene for translated/rotated/scaled multi-node models.
  const chunks: Float32Array[] = [];
  const geometryLayout: GeometryLayoutEntry[] = [];
  let total = 0;
  const vertex = new THREE.Vector3();
  scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos) return;
      if (pos.itemSize !== 3) throw new GlbError('This GLB has a POSITION attribute that is not 3D (VEC3).');
      const indexCount = mesh.geometry.index?.count ?? pos.count;
      if (indexCount % 3 !== 0) throw new GlbError('This GLB has a non-triangle index count and cannot be processed as a triangle mesh.');
      const arr = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        vertex.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y) || !Number.isFinite(vertex.z)) {
          throw new GlbError('This GLB contains NaN or infinite vertex coordinates.');
        }
        arr[i * 3] = vertex.x;
        arr[i * 3 + 1] = vertex.y;
        arr[i * 3 + 2] = vertex.z;
      }
      geometryLayout.push({
        index: geometryLayout.length,
        meshName: mesh.name,
        vertexOffset: total / 3,
        vertexCount: pos.count,
        matrixWorld: [...mesh.matrixWorld.elements],
        indexed: mesh.geometry.index != null,
        hasNormal: mesh.geometry.getAttribute('normal') != null,
        hasUv: mesh.geometry.getAttribute('uv') != null,
        hasColor: mesh.geometry.getAttribute('color') != null,
      });
      chunks.push(arr);
      total += arr.length;
    }
  });
  const vertices = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    vertices.set(c, off);
    off += c.length;
  }
  if (vertices.length === 0) {
    throw new GlbError('This GLB contains no vertex geometry to process.');
  }
  return { stats, vertices, scene, geometryLayout };
}

/** Build a minimal valid GLB (one triangle) in memory — used by tests and the demo model. */
export function makeTestGlb(options: {
  positions?: Float32Array;
  node?: Record<string, unknown>;
  extensionsRequired?: string[];
  empty?: boolean;
} = {}): ArrayBuffer {
  const positions = options.positions ?? new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const indices = new Uint16Array([0, 1, 2]);
  const json = {
    asset: { version: '2.0', generator: 'qubro-test' },
    ...(options.extensionsRequired ? { extensionsRequired: options.extensionsRequired } : {}),
    scene: 0,
    scenes: [{ nodes: options.empty ? [] : [0] }],
    nodes: options.empty ? [] : [{ mesh: 0, ...(options.node ?? {}) }],
    meshes: options.empty ? [] : [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
    ],
    buffers: [{ byteLength: positions.byteLength + indices.byteLength }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const binBytes = new Uint8Array(positions.byteLength + indices.byteLength);
  binBytes.set(new Uint8Array(positions.buffer), 0);
  binBytes.set(new Uint8Array(indices.buffer), positions.byteLength);
  const binPad = (4 - (binBytes.length % 4)) % 4;
  const total = 12 + 8 + jsonBytes.length + jsonPad + 8 + binBytes.length + binPad;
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
  dv.setUint32(binOff, binBytes.length + binPad, true);
  dv.setUint32(binOff + 4, 0x004e4942, true);
  new Uint8Array(out, binOff + 8, binBytes.length).set(binBytes);
  return out;
}
