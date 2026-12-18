# QUBRO v6 — Skinned/animated GLB static-pose report

Date: 17 December 2026 (Asia/Kolkata)

Authority: user report — `sas__cs2_agent_model_blue.glb` uploaded on the live
site was rejected with “Unsupported GLB features detected: Skinned mesh(es)
detected… Animation clip(s) detected…”, CREATE blocked
(“Parsed · unsupported features must be resolved”). The user said:
“solve this issue also”.

Design authority: existing light-zinc zip-export UI
(`design/ZIP-EXPORT-DESIGN.md`), preserved exactly.

## Verdict

**Implemented and verified locally end to end with simulated mobile nodes.**

A skinned + animated + morph GLB now goes through the whole workflow in
its static pose: upload parses, CREATE is enabled, nodes process the baked
vertices, reconstruction shows the static pose, and distributed-vs-local
max diff is within `1e-5`.

Production frontend deployment is verified separately below. Production
session/QR creation remains **BLOCKED** until the Render backend receives
its `DATABASE_URL` (unchanged from V3–V5). Physical smartphone pairing
remains **NOT TESTED** because no physical phone is available in this VM
and the VM LAN is not the user's home network.

## What changed

### Static-pose baking at parse time (`frontend/src/utils/glb.ts`)

`parseGlb` now bakes skinned and morph geometry to the model's static
pose before any vertex is extracted, then distributes and reconstructs
that baked geometry through the existing genuine pipeline:

- Morphs are applied first, at their default weights, using the exact
  renderer formula (`baseInfluence` is `1` for relative morphs,
  `1 − Σ influences` for absolute morphs), for position, normal, and
  vertex color.
- Skinning is then applied with the renderer's own math: per vertex,
  `Σ wⱼ · (jointWorldⱼ · inverseBindⱼ) · position`, using the actual
  `bindMatrix` / `bindMatrixInverse` and refreshed `boneMatrices` —
  this replicates `WebGLProgram` skinning exactly, including nested
  joints and posed (non-bind) joint transforms.
- Normals are transformed with the same matrix (w = 0) and renormalized;
  tangents keep their handedness `w`.
- Each affected geometry is cloned before baking, so geometry shared
  between skinned meshes, or between a skinned and a plain mesh, is
  never corrupted.
- Each `SkinnedMesh` is replaced by a plain `THREE.Mesh` keeping name,
  local transform, material reference, userData, shadows, culling,
  render order, visibility, layers, and children. Joint nodes stay in
  the hierarchy, so attachments under joints keep working.
- Skin/morph attributes and morph influences are stripped from the baked
  geometry, so extraction, distribution, and reconstruction treat it as
  ordinary static geometry. The layout/bounding box now describe the
  posed model.
- A skinned mesh that cannot be baked faithfully (missing skeleton or
  bones, joint index out of range, non-finite result) throws a clear
  `GlbError` naming the mesh and the reason, instead of corrupting it
  silently.

### Blockers vs notices

`detectUnsupportedFeatures` now classifies each finding with a severity:

- **Notices (CREATE enabled):** skinned meshes baked to static pose,
  morph targets baked at default weights, animation clips not played.
  The UI shows them as an info alert: “the static pose is what
  connected nodes will process and what reconstruction will show.”
- **Blockers (CREATE still disabled):** non-triangle primitives,
  instanced meshes, missing `POSITION`, Draco/meshopt and other
  unsupported required extensions.
- `ModelStats.unsupportedFeatures` now carries blockers only;
  `ModelStats.notices` carries the informative messages. The
  SessionPage distribution guard follows the same split automatically.

### UI (`frontend/src/pages/ModelPage.tsx`)

- Upload status for a notices-only model reads
  “Validated · static pose baked, preview hidden” instead of
  “Parsed · unsupported features must be resolved”.
- The blocking error alert appears only for genuine blockers.
- The supported-subset copy now states that skinned/animated models
  are baked to their static pose (animations not played) and morph
  targets are baked at default weights.
- CREATE stays disabled while any blocker exists, including when a
  model also has notices.

### Reconstruction guard (`frontend/src/lib/reconstructionScene.ts`)

The refusal for raw unbaked skinned/morph/instanced geometry remains
as a safety net, with wording updated to say the geometry “was not
baked to a static pose at parse time”. Parsed GLBs never reach it in
that state.

## Verification

- Shared: 22/22.
- Backend: 78/78.
- Frontend: 94/94 (13 files; was 84/84 — 10 new skinned-pose tests,
  plus updated tests for the old blocking behaviour).
- Typecheck and lint clean for all workspaces; frontend and backend
  production builds pass.
- Playwright E2E: 8/8 (was 7/7 — new
  `tests/e2e/skinned-static-pose.spec.ts`).

### New tests

- `frontend/src/test/skinnedFixture.ts` — programmatically generated
  skinned + animated + morph GLB mirroring the user's file: two
  skinned meshes (`Object_7`, `Object_8`) sharing one skin, Spine
  joint rotated +90° away from bind pose, morph target at weight 0.5,
  one animation clip, one plain mesh.
- `frontend/src/test/skinnedPose.test.ts` — 10 tests:
  - parses with no blockers; notices name the meshes and the static
    pose / animations-not-played;
  - baked world vertices match an **independent** reference skinning
    computation (joint TRS + inverse bind matrices, not the production
    bake code) within 1e-5, and differ from bind pose;
  - normals baked consistently (morph delta, then skinning rotation,
    blended weights);
  - no `SkinnedMesh` / skin / morph attributes remain; hierarchy,
    materials, UVs, indices, and the posed bounding box preserved;
  - reconstruction shows the static pose; distributed-vs-local diff
    within 1e-5;
  - morph-only model baked at default weights with a notice;
  - matches `THREE.SkinnedMesh.applyBoneTransform` for a hand-built
    rig;
  - shared geometry between two skinned meshes and a plain mesh is
    not corrupted;
  - malformed skin (joint out of range, missing skeleton) throws a
    clear error;
  - instanced / non-triangle / missing-POSITION still block.
- Existing tests updated properly, not weakened: the animation test now
  asserts notices instead of blockers; the detection test asserts the
  blocker/notice severity split; the reconstruction refusal test asserts
  the updated wording.
- E2E fixture `tests/fixtures/glb.ts` (`makeSkinnedAnimatedGlb`,
  24,000 vertices) and spec `tests/e2e/skinned-static-pose.spec.ts`:
  uploads the fixture as `sas__cs2_agent_model_blue.glb`, asserts the
  static-pose notices, CREATE enabled, QR decodes exactly to the
  joining URL, one simulated node processes 3 batches, reconstruction
  reaches interactive, distributed-vs-local max diff within 1e-5, all
  3 tasks completed, no console/page/request/HTTP errors on host or
  node.

### Environment note

The VM's local PostgreSQL cluster had been reset (no `qubro` role or
`qubro_dev` database), so E2E first failed to start the backend. The
role and database were recreated from the project's own local
`backend/.env` credentials and migrations applied; no production
credentials or data were involved.

## Deployment

- GitHub: `https://github.com/hadiaymen/Qubro`, branch `main`, snapshot
  push, commit `1a5e16c5b30adf616046812cf0d4b50f919a111a`
  ("fix: bake skinned/animated GLBs to static pose so CREATE is
  enabled"), pushed 18 December 2026 after the user approved the
  write card; remote head and the new
  `tests/e2e/skinned-static-pose.spec.ts` verified on GitHub.
- Vercel: project `qubro`, production deployment
  `dpl_7iJ1HzwfPdhr412671yNtky9G2gQ` (READY, target production,
  aliased to `https://qubro.vercel.app`), built from commit
  `1a5e16c5`. Verified live 18 December 2026: routes `/`,
  `/dashboard`, `/dashboard/model`, `/settings`, and `/join/test123`
  all returned HTTP 200, and the live ModelPage/glb chunks contain
  the new static-pose copy ("Validated · static pose baked, preview
  hidden").

## Remaining limitations

- **Production backend still BLOCKED on `DATABASE_URL`.** Until the user
  sets it on Render, production sessions/QR creation cannot happen —
  this fix changes only the frontend parse/upload path, so the user's
  file will parse and CREATE will enable on the live site, but creating
  a real session still needs the backend healthy. The hourly backend
  watch remains active.
- Animations are genuinely not played: the model is processed and shown
  in its static pose, and the UI says so.
- Morph targets are baked only at their default weights; animated
  morph weight changes are not played.
- Instanced meshes, non-triangle primitives, missing `POSITION`, and
  Draco/meshopt still block CREATE.
- Physical smartphone pairing remains NOT TESTED.
- No GLB writer; transformed vertices still download as `.f32.bin`.
