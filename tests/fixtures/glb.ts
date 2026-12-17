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
