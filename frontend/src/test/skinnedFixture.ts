/**
 * Skinned + animated + morph GLB fixture mirroring the user-reported
 * file shape (sas__cs2_agent_model_blue.glb): several skinned meshes
 * sharing one skin, an animation clip, and morph targets. The authored
 * pose differs from the bind pose (Spine joint rotated +90° about Z),
 * so static-pose baking is measurably applied — baked vertices differ
 * from the raw POSITION data.
 *
 * Rig (model space):
 *  - Joint "Hips"  node translation [0,1,0], no rotation.
 *    Bind world = T(0,1,0); inverse bind = T(0,-1,0). Bone matrix = I.
 *  - Joint "Spine" child of Hips, translation [0,1,0], rotation Rz(+90°).
 *    Bind world = T(0,2,0); inverse bind = T(0,-2,0).
 *    Bone matrix = rotation about point (0,2,0) by +90°:
 *    (x,y,z) -> (2-y, 2+x, z).
 *  - Mesh "Object_7" (skinned, morph target weight 0.5, delta
 *    position [0,0,2] / normal [2,0,0] for every vertex).
 *  - Mesh "Object_8" (skinned, fully Spine-weighted triangle).
 *  - Mesh "Prop" (plain static triangle on a translated node).
 *  - Animation clip rotating Spine (never played; static pose rules).
 */

export const SKINNED_FIXTURE = {
  hips: { translation: [0, 1, 0] as const },
  spine: {
    translation: [0, 1, 0] as const,
    /** Quaternion xyzw for Rz(+90°). */
    rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] as const,
  },
  /** Inverse bind matrices, column-major, per joint [Hips, Spine]. */
  inverseBindMatrices: [
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1],
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -2, 0, 1],
  ] as const,
  morphWeight: 0.5,
  morphPositionDelta: [0, 0, 2] as const,
  morphNormalDelta: [2, 0, 0] as const,
  object7: {
    positions: [
      [0, 1, 0],
      [1, 1, 0],
      [0, 2, 0],
      [1, 2, 0],
      [0, 3, 0],
      [1, 3, 0],
    ] as const,
    normals: [
      [0, 0, 1],
      [0, 0, 1],
      [0, 0, 1],
      [1, 0, 0],
      [0, 0, 1],
      [1, 0, 0],
    ] as const,
    /** [hipsWeight, spineWeight] per vertex. */
    weights: [
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
      [0.5, 0.5],
      [0.25, 0.75],
    ] as const,
    indices: [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5] as const,
  },
  object8: {
    positions: [
      [0, 2, 0],
      [2, 2, 0],
      [0, 4, 0],
    ] as const,
    normals: [
      [0, 0, 1],
      [0, 0, 1],
      [0, 0, 1],
    ] as const,
    weights: [
      [0, 1],
      [0, 1],
      [0, 1],
    ] as const,
    indices: [0, 1, 2] as const,
  },
  prop: {
    nodeTranslation: [5, 0, 0] as const,
    positions: [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ] as const,
    indices: [0, 1, 2] as const,
  },
};

type Part = { data: Uint8Array; view: Record<string, unknown>; accessor: Record<string, unknown> };

function f32(values: number[]): Float32Array {
  return new Float32Array(values);
}

function part(
  array: Float32Array | Uint16Array | Uint8Array,
  componentType: number,
  type: string,
  count: number,
  extra: Record<string, unknown> = {},
): Part {
  return {
    data: new Uint8Array(array.buffer, array.byteOffset, array.byteLength),
    view: {},
    accessor: { componentType, count, type, ...extra },
  };
}

function assemble(json: Record<string, unknown>, parts: Part[]): ArrayBuffer {
  const binLength = parts.reduce((n, p) => n + p.data.byteLength, 0);
  const bin = new Uint8Array(binLength);
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  let offset = 0;
  parts.forEach((p, i) => {
    bin.set(p.data, offset);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: p.data.byteLength, ...p.view });
    accessors.push({ bufferView: i, ...p.accessor });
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
  new Uint8Array(out, 20, jsonBytes.length + jsonPad).fill(0x20);
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  const binOff = 20 + jsonBytes.length + jsonPad;
  dv.setUint32(binOff, bin.byteLength + binPad, true);
  dv.setUint32(binOff + 4, 0x004e4942, true);
  new Uint8Array(out, binOff + 8, bin.byteLength).set(bin);
  return out;
}

function jointsAndWeights(weights: ReadonlyArray<readonly [number, number]>): {
  joints: Uint8Array;
  weights: Float32Array;
} {
  const joints = new Uint8Array(weights.length * 4);
  const w = new Float32Array(weights.length * 4);
  weights.forEach(([hips, spine], i) => {
    joints.set([0, 1, 0, 0], i * 4);
    w.set([hips, spine, 0, 0], i * 4);
  });
  return { joints, weights: w };
}

export function makeSkinnedAnimatedGlb(): ArrayBuffer {
  const f = SKINNED_FIXTURE;
  const o7 = jointsAndWeights(f.object7.weights);
  const o8 = jointsAndWeights(f.object8.weights);
  const morphPos = f32(f.object7.positions.flatMap(() => [...f.morphPositionDelta]));
  const morphNormal = f32(f.object7.positions.flatMap(() => [...f.morphNormalDelta]));
  const uvs7 = f32(f.object7.positions.flatMap((_, i) => [i / 5, 0]));
  const uvs8 = f32([0, 0, 1, 0, 0, 1]);

  // Accessor indices (order matters; referenced from JSON below):
  // 0 o7 POSITION, 1 o7 NORMAL, 2 o7 TEXCOORD_0, 3 o7 JOINTS_0,
  // 4 o7 WEIGHTS_0, 5 o7 indices, 6 o7 morph POSITION, 7 o7 morph NORMAL,
  // 8 o8 POSITION, 9 o8 NORMAL, 10 o8 TEXCOORD_0, 11 o8 JOINTS_0,
  // 12 o8 WEIGHTS_0, 13 o8 indices, 14 prop POSITION, 15 prop indices,
  // 16 inverse bind matrices, 17 anim times, 18 anim rotations.
  const parts: Part[] = [
    part(f32(f.object7.positions.flat()), 5126, 'VEC3', 6, { min: [0, 1, 0], max: [1, 3, 0] }),
    part(f32(f.object7.normals.flat()), 5126, 'VEC3', 6),
    part(uvs7, 5126, 'VEC2', 6),
    part(o7.joints, 5121, 'VEC4', 6),
    part(o7.weights, 5126, 'VEC4', 6),
    part(new Uint16Array(f.object7.indices), 5123, 'SCALAR', f.object7.indices.length),
    part(morphPos, 5126, 'VEC3', 6, { min: [...f.morphPositionDelta], max: [...f.morphPositionDelta] }),
    part(morphNormal, 5126, 'VEC3', 6),
    part(f32(f.object8.positions.flat()), 5126, 'VEC3', 3, { min: [0, 2, 0], max: [2, 4, 0] }),
    part(f32(f.object8.normals.flat()), 5126, 'VEC3', 3),
    part(uvs8, 5126, 'VEC2', 3),
    part(o8.joints, 5121, 'VEC4', 3),
    part(o8.weights, 5126, 'VEC4', 3),
    part(new Uint16Array(f.object8.indices), 5123, 'SCALAR', 3),
    part(f32(f.prop.positions.flat()), 5126, 'VEC3', 3, { min: [0, 0, 0], max: [1, 1, 0] }),
    part(new Uint16Array(f.prop.indices), 5123, 'SCALAR', 3),
    part(f32(f.inverseBindMatrices.flat()), 5126, 'MAT4', 2),
    part(f32([0, 1]), 5126, 'SCALAR', 2, { min: [0], max: [1] }),
    part(f32([0, 0, 0, 1, ...f.spine.rotation]), 5126, 'VEC4', 2),
  ];

  return assemble(
    {
      asset: { version: '2.0', generator: 'qubro-skinned-fixture' },
      scene: 0,
      scenes: [{ nodes: [0, 3, 4, 1] }],
      nodes: [
        { mesh: 0, skin: 0, name: 'Object_7' },
        { name: 'Hips', translation: [...f.hips.translation], children: [2] },
        { name: 'Spine', translation: [...f.spine.translation], rotation: [...f.spine.rotation] },
        { mesh: 1, skin: 0, name: 'Object_8' },
        { mesh: 2, name: 'Prop', translation: [...f.prop.nodeTranslation] },
      ],
      meshes: [
        {
          name: 'Object_7',
          primitives: [
            {
              attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 },
              indices: 5,
              material: 0,
              targets: [{ POSITION: 6, NORMAL: 7 }],
            },
          ],
          weights: [f.morphWeight],
          extras: { targetNames: ['Bulge'] },
        },
        {
          name: 'Object_8',
          primitives: [
            {
              attributes: { POSITION: 8, NORMAL: 9, TEXCOORD_0: 10, JOINTS_0: 11, WEIGHTS_0: 12 },
              indices: 13,
              material: 0,
            },
          ],
        },
        {
          name: 'Prop',
          primitives: [{ attributes: { POSITION: 14 }, indices: 15, material: 0 }],
        },
      ],
      materials: [
        {
          name: 'AgentBlue',
          pbrMetallicRoughness: { baseColorFactor: [0.1, 0.2, 0.9, 1], metallicFactor: 0, roughnessFactor: 0.8 },
        },
      ],
      skins: [{ name: 'AgentSkin', joints: [1, 2], inverseBindMatrices: 16, skeleton: 1 }],
      animations: [
        {
          name: 'Idle',
          channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }],
          samplers: [{ input: 17, output: 18, interpolation: 'LINEAR' }],
        },
      ],
    },
    parts,
  );
}

/** Morph-only (unskinned) GLB: one triangle, one morph target, default weight 0.25. */
export function makeMorphOnlyGlb(): ArrayBuffer {
  const positions = f32([0, 0, 0, 2, 0, 0, 0, 2, 0]);
  const normals = f32([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const morphPos = f32([0, 0, 4, 0, 0, 4, 0, 0, 4]);
  const morphNormal = f32([4, 0, 0, 4, 0, 0, 4, 0, 0]);
  const indices = new Uint16Array([0, 1, 2]);
  return assemble(
    {
      asset: { version: '2.0', generator: 'qubro-morph-fixture' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: 'Face' }],
      meshes: [
        {
          name: 'Face',
          primitives: [
            {
              attributes: { POSITION: 0, NORMAL: 1 },
              indices: 4,
              targets: [{ POSITION: 2, NORMAL: 3 }],
            },
          ],
          weights: [0.25],
          extras: { targetNames: ['Smile'] },
        },
      ],
    },
    [
      part(positions, 5126, 'VEC3', 3, { min: [0, 0, 0], max: [2, 2, 0] }),
      part(normals, 5126, 'VEC3', 3),
      part(morphPos, 5126, 'VEC3', 3, { min: [0, 0, 4], max: [0, 0, 4] }),
      part(morphNormal, 5126, 'VEC3', 3),
      part(indices, 5123, 'SCALAR', 3),
    ],
  );
}
