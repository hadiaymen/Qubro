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
  if (!lower.endsWith('.glb') && !lower.endsWith('.gltf')) {
    return 'Unsupported file type — upload a .glb (or .gltf) 3D model.';
  }
  return null;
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
  if (!isGlbMagic(buffer)) {
    throw new GlbError('Not a valid GLB file — the magic bytes are not "glTF". The file may be corrupted or not a binary glTF.');
  }
  const loader = new GLTFLoader();
  let gltf;
  try {
    gltf = await loader.parseAsync(buffer, '');
  } catch (e) {
    throw new GlbError(`Could not parse this GLB file: ${(e as Error).message}`);
  }
  const scene = gltf.scene;
  const base = collectStats(scene);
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
  // Extract all vertex positions in traversal order.
  const chunks: Float32Array[] = [];
  let total = 0;
  scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const pos = (obj as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (pos) {
        const arr = new Float32Array(pos.array as ArrayLike<number>);
        chunks.push(arr);
        total += arr.length;
      }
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
export function makeTestGlb(): ArrayBuffer {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const indices = new Uint16Array([0, 1, 2]);
  const json = {
    asset: { version: '2.0', generator: 'qubro-test' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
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
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  const binOff = 20 + jsonBytes.length + jsonPad;
  dv.setUint32(binOff, binBytes.length + binPad, true);
  dv.setUint32(binOff + 4, 0x004e4942, true);
  new Uint8Array(out, binOff + 8, binBytes.length).set(binBytes);
  return out;
}
