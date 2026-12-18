/**
 * Deterministic GLB fixture generator for the §20 acceptance test.
 *
 * The built-in demo model is a single triangle (3 vertices), which the
 * host splits into ONE batch — far too small to prove distribution across
 * three nodes or mid-processing reassignment. This generates a valid
 * binary glTF with `vertexCount` vertices (default 72,000 = 9 batches of
 * 8,000 at the default Balanced resource mode, 2 concurrent per node).
 *
 * Geometry: a wavy sheet of sequential triangles. Positions are a pure
 * function of the vertex index, so the fixture is byte-stable.
 */
export function makeGlb(vertexCount = 72_000): Buffer {
  if (vertexCount % 3 !== 0) throw new Error('vertexCount must be a multiple of 3');
  const positions = new Float32Array(vertexCount * 3);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertexCount; i++) {
    const x = (i % 300) / 100 - 1.5;
    const y = (Math.floor(i / 300) % 240) / 100 - 1.2;
    const z = Math.sin(i * 0.01) * 0.5;
    positions.set([x, y, z], i * 3);
    for (const [k, v] of [x, y, z].entries()) {
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const indices = new Uint32Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) indices[i] = i;

  const json = {
    asset: { version: '2.0', generator: 'qubro-e2e-fixture' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'e2e-sheet' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5125, count: vertexCount, type: 'SCALAR' },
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
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true); // version
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length + jsonPad, true);
  dv.setUint32(16, 0x4e4f534a, true); // "JSON"
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  // JSON chunk padding must be spaces (0x20).
  new Uint8Array(out, 20 + jsonBytes.length, jsonPad).fill(0x20);
  const binOff = 20 + jsonBytes.length + jsonPad;
  dv.setUint32(binOff, binBytes.length + binPad, true);
  dv.setUint32(binOff + 4, 0x004e4942, true); // "BIN\0"
  new Uint8Array(out, binOff + 8, binBytes.length).set(binBytes);
  return Buffer.from(out);
}

type FixturePart = {
  data: Uint8Array;
  componentType: number;
  type: string;
  count: number;
  min?: number[];
  max?: number[];
};

function toBytes(array: Float32Array | Uint16Array): Uint8Array {
  return new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
}

function assembleGlb(json: Record<string, unknown>, parts: FixturePart[]): Buffer {
  const binLength = parts.reduce((n, p) => n + p.data.byteLength, 0);
  const bin = new Uint8Array(binLength);
  const bufferViews: unknown[] = [];
  const accessors: unknown[] = [];
  let offset = 0;
  parts.forEach((p, i) => {
    bin.set(p.data, offset);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: p.data.byteLength });
    accessors.push({
      bufferView: i,
      componentType: p.componentType,
      count: p.count,
      type: p.type,
      ...(p.min ? { min: p.min } : {}),
      ...(p.max ? { max: p.max } : {}),
    });
    offset += p.data.byteLength;
  });
  const fullJson = { ...json, accessors, bufferViews, buffers: [{ byteLength: bin.byteLength }] };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(fullJson));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const binPad = (4 - (bin.byteLength % 4)) % 4;
  const total = 12 + 8 + jsonBytes.length + jsonPad + 8 + bin.byteLength + binPad;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length + jsonPad, true);
  dv.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  new Uint8Array(out, 20 + jsonBytes.length, jsonPad).fill(0x20);
  const binOff = 20 + jsonBytes.length + jsonPad;
  dv.setUint32(binOff, bin.byteLength + binPad, true);
  dv.setUint32(binOff + 4, 0x004e4942, true);
  new Uint8Array(out, binOff + 8, bin.byteLength).set(bin);
  return Buffer.from(out);
}

/**
 * Skinned + animated + morph GLB mirroring the user-reported
 * sas__cs2_agent_model_blue.glb: two skinned meshes sharing one skin
 * (authored pose rotated away from bind pose), a morph target at
 * default weight 0.5, and an animation clip. QUBRO must bake the
 * static pose and let CREATE proceed instead of blocking.
 */
export function makeSkinnedAnimatedGlb(vertexCount = 24_000): Buffer {
  if (vertexCount % 3 !== 0) throw new Error('vertexCount must be a multiple of 3');
  const half = Math.floor(vertexCount / 2);
  const counts = [half, vertexCount - half];
  const parts: FixturePart[] = [];
  const meshDefs: unknown[] = [];
  let accessorIndex = 0;
  const nextAccessor = () => accessorIndex++;

  counts.forEach((count, meshIdx) => {
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    const morph = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1);
      const x = -1.5 + 3 * t;
      const y = -1.2 + (2.4 * ((i * 7) % 101)) / 100;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = 0.35 * Math.sin(t * Math.PI * 6) + meshIdx * 0.4;
      normals[i * 3 + 2] = 1;
      const spineWeight = Math.min(1, Math.max(0, (y + 1.2) / 2.4));
      joints.set([0, 1, 0, 0], i * 4);
      weights.set([1 - spineWeight, spineWeight, 0, 0], i * 4);
      morph[i * 3 + 2] = 0.2;
    }
    const posAcc = nextAccessor();
    const normAcc = nextAccessor();
    const jointsAcc = nextAccessor();
    const weightsAcc = nextAccessor();
    const morphAcc = nextAccessor();
    parts.push(
      { data: toBytes(positions), componentType: 5126, type: 'VEC3', count, min: [-1.5, -1.2, -0.35], max: [1.5, 1.2, 0.75] },
      { data: toBytes(normals), componentType: 5126, type: 'VEC3', count },
      { data: toBytes(joints), componentType: 5123, type: 'VEC4', count },
      { data: toBytes(weights), componentType: 5126, type: 'VEC4', count },
      { data: toBytes(morph), componentType: 5126, type: 'VEC3', count, min: [0, 0, 0.2], max: [0, 0, 0.2] },
    );
    meshDefs.push({
      name: `Object_${7 + meshIdx}`,
      primitives: [
        {
          attributes: { POSITION: posAcc, NORMAL: normAcc, JOINTS_0: jointsAcc, WEIGHTS_0: weightsAcc },
          targets: [{ POSITION: morphAcc }],
        },
      ],
      weights: [0.5],
      extras: { targetNames: ['Bulge'] },
    });
  });

  // Inverse bind matrices: Hips bind world T(0,-1,0) -> IBM T(0,1,0);
  // Spine bind world T(0,1,0) -> IBM T(0,-1,0). Authored pose rotates
  // Spine +20° about Z, so posed vertices differ from bind positions.
  const ibm = new Float32Array([
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1,
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1,
  ]);
  const ibmAcc = nextAccessor();
  const timesAcc = nextAccessor();
  const rotationsAcc = nextAccessor();
  const halfAngle = (20 * Math.PI) / 360;
  parts.push(
    { data: toBytes(ibm), componentType: 5126, type: 'MAT4', count: 2 },
    { data: toBytes(new Float32Array([0, 1])), componentType: 5126, type: 'SCALAR', count: 2, min: [0], max: [1] },
    {
      data: toBytes(new Float32Array([0, 0, 0, 1, 0, 0, Math.sin(halfAngle), Math.cos(halfAngle)])),
      componentType: 5126,
      type: 'VEC4',
      count: 2,
    },
  );

  return assembleGlb(
    {
      asset: { version: '2.0', generator: 'qubro-e2e-skinned-fixture' },
      scene: 0,
      scenes: [{ nodes: [0, 1, 2] }],
      nodes: [
        { mesh: 0, skin: 0, name: 'Object_7' },
        { mesh: 1, skin: 0, name: 'Object_8' },
        { name: 'Hips', translation: [0, -1, 0], children: [3] },
        {
          name: 'Spine',
          translation: [0, 2, 0],
          rotation: [0, 0, Math.sin(halfAngle), Math.cos(halfAngle)],
        },
      ],
      meshes: meshDefs,
      skins: [{ name: 'AgentSkin', joints: [2, 3], inverseBindMatrices: ibmAcc, skeleton: 2 }],
      animations: [
        {
          name: 'Idle',
          channels: [{ sampler: 0, target: { node: 3, path: 'rotation' } }],
          samplers: [{ input: timesAcc, output: rotationsAcc, interpolation: 'LINEAR' }],
        },
      ],
    },
    parts,
  );
}

/** Multi-mesh variant: `meshCount` meshes of `verticesPerMesh` each. */
export function makeMultiMeshGlb(meshCount = 3, verticesPerMesh = 8_000): Buffer {
  const totalVertices = meshCount * verticesPerMesh;
  const positions = new Float32Array(totalVertices * 3);
  for (let i = 0; i < totalVertices; i++) {
    positions.set([(i % 200) / 100 - 1, (Math.floor(i / 200) % 120) / 100 - 0.6, Math.cos(i * 0.01) * 0.5], i * 3);
  }
  const indices = new Uint32Array(totalVertices);
  for (let i = 0; i < totalVertices; i++) indices[i] = i % verticesPerMesh;

  const accessors: unknown[] = [];
  const bufferViews: unknown[] = [];
  const meshes: unknown[] = [];
  const nodes: unknown[] = [];
  for (let m = 0; m < meshCount; m++) {
    accessors.push(
      { bufferView: m * 2, componentType: 5126, count: verticesPerMesh, type: 'VEC3', min: [-1, -0.6, -0.5], max: [1, 0.6, 0.5] },
      { bufferView: m * 2 + 1, componentType: 5125, count: verticesPerMesh, type: 'SCALAR' },
    );
    bufferViews.push(
      { buffer: 0, byteOffset: m * verticesPerMesh * 12, byteLength: verticesPerMesh * 12 },
      {
        buffer: 0,
        byteOffset: totalVertices * 12 + m * verticesPerMesh * 4,
        byteLength: verticesPerMesh * 4,
      },
    );
    meshes.push({ primitives: [{ attributes: { POSITION: m * 2 }, indices: m * 2 + 1 }] });
    nodes.push({ mesh: m, name: `mesh-${m}` });
  }
  const json = {
    asset: { version: '2.0', generator: 'qubro-e2e-fixture' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    accessors,
    bufferViews,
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
  new Uint8Array(out, 20 + jsonBytes.length, jsonPad).fill(0x20);
  const binOff = 20 + jsonBytes.length + jsonPad;
  dv.setUint32(binOff, binBytes.length + binPad, true);
  dv.setUint32(binOff + 4, 0x004e4942, true);
  new Uint8Array(out, binOff + 8, binBytes.length).set(binBytes);
  return Buffer.from(out);
}
