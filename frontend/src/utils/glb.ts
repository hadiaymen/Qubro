import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MAX_GLB_BYTES } from '@qubro/shared';

export interface ModelStats {
  vertices: number;
  triangles: number;
  meshes: number;
  textures: number;
  materials: number;
  animations: number;
  hierarchy: string[];
  boundingBox: { min: [number, number, number]; max: [number, number, number]; size: [number, number, number] };
}

export interface ParsedModel {
  stats: ModelStats;
  vertices: Float32Array;
  scene: THREE.Group;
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

/** Parse a GLB ArrayBuffer with GLTFLoader and extract stats + packed vertices. */
export async function parseGlb(buffer: ArrayBuffer): Promise<ParsedModel> {
  inspectGlb(buffer);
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
  return { stats, vertices, scene };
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
