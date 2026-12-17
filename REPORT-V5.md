# QUBRO v5 — QR-first distributed 3D model processing report

Date: 17 December 2026 (Asia/Kolkata)

Authority: `SPEC-V5.md`

Design authority: existing light-zinc zip-export UI (`design/ZIP-EXPORT-DESIGN.md`), preserved.

## Verdict

**Implemented and verified locally end to end with simulated mobile nodes.**

Production frontend deployment is verified separately below. Production
session/QR creation remains **BLOCKED** until the Render backend receives its
`DATABASE_URL`; the health endpoint timed out after 60 seconds with zero bytes
received during this run. Physical smartphone pairing remains **NOT TESTED**
because no physical phone is available in this VM and the VM LAN is not the
user's home network.

## Implemented workflow

### Stage 1 — Upload

- GLB upload by drag/drop, file picker, or the existing demo triangle.
- Filename, size, validation status, telemetry, validation checklist, scene
  graph metadata, replace, and remove are shown.
- Format, 50 MB size limit, glTF magic bytes, parseable geometry, and supported
  reconstruction subset are validated locally.
- The parsed scene, geometry layout, and packed vertices are held internally.
  **No original-model preview, thumbnail, or canvas is rendered after upload.**
- The previous local-baseline preview path was removed so the desktop does not
  present locally processed output as the workflow result. A local transform is
  still computed only after distributed completion as a numerical validation
  reference; the displayed/reconstructed vertices come from node results.
- Operation configuration remains available: scale, rotate, translate, and
  custom 4×4 matrix.
- Workflow configuration is available before CREATE:
  - minimum connected nodes, default 1, UI range 1–20;
  - preparation target, default 45 seconds, range 0–300 seconds.
- Unsupported GLB features are reported and disable CREATE.

### CREATE

- CREATE revalidates the model, operation values, and unsupported features.
- It creates a genuine backend session with secure join/host tokens and stores
  `minimumNodes` and `preparationSeconds` on that session.
- It navigates to Stage 2 and displays the QR encoding the actual mobile
  joining URL. Existing QR error/expired/origin-unavailable states are preserved.
- Re-entering CREATE for the same model/session returns to the existing QR
  stage instead of minting duplicate sessions; workflow settings can be updated
  through the host-only backend endpoint before tasks exist.

### Stage 2 — Device Connection

- QR, session code/ID, joining URL, expiry countdown, copy link, new session,
  end session, and join instructions remain available.
- Real connected devices are listed with name, status/availability, browser,
  cores, Web Worker capability, and detailed node cards. No fake devices are
  generated.
- The UI shows `online / minimum` and a clear required-devices-met or
  waiting state.
- Start Processing is disabled in the UI until the configured minimum number
  of online/busy nodes is connected.
- The backend also enforces the gate for the first task: if
  `minimumNodes > 0` and the session has no tasks, task creation returns 409
  until enough online/busy nodes exist. Subsequent batches are not blocked if
  a node disconnects after processing has started, so recovery work can continue.
- Workflow settings can be adjusted in Stage 2 or Settings and applied to the
  current backend session before the first task. They lock after tasks exist.

### Stage 3 — Processing / preparation

- The preparation target defaults to 45 seconds and is configurable.
- The countdown is a target, not a fake completion timer. Actual work runs
  during the window:
  1. Initializing model
  2. Analyzing geometry
  3. Generating workload batches
  4. Distributing tasks
  5. Processing geometry
  6. Collecting results
  7. Validating results
  8. Preparing reconstruction
- Stage and percentage are derived from local pipeline state plus real backend
  task/result state. Reaching zero never marks a task or stage complete.
- If validated work finishes before the target, reconstruction may begin early
  and the UI reports “Finished early.” If work takes longer, processing
  continues and overtime is shown.
- Geometry analysis validates the parsed layout; batching encodes real vertex
  payloads with periodic yields for large models; distribution creates real
  backend tasks with bounded concurrency and records each task with its payload
  atomically.
- Existing scheduler, heartbeat, disconnect, retry, and requeue behavior is
  preserved. A disconnected node's unfinished tasks are recovered by remaining
  nodes.

### Stage 4 — Reconstruction

- Reconstruction starts only after every required task has both its host
  payload and a validated result.
- Coverage, checksums, vertex counts, spot-check validation, merge order, and
  distributed-vs-local tolerance are checked before output is presented.
- Validated world-space vertices are written back into a cloned GLB scene.
- The actual processed geometry is revealed **top to bottom** with a Three.js
  clipping plane from a controlled front, 2D-style camera. No image or DOM
  slide is used.
- Proportions, lighting, materials, and textures are maintained.
- The before/after point-cloud comparison is withheld until the reveal and
  camera transition complete.

### Stage 5 — Interactive 3D Viewer and transformation controls

- After reveal, the camera glides to an angled view on the same scene object;
  no model reload or page refresh occurs.
- Orbit, zoom, and pan unlock only in the interactive phase.
- Dedicated transformation state is separate from the distributed operation
  descriptor.
- Controls include:
  - Scale X/Y/Z, uniform-scale toggle, sliders and numeric inputs;
  - Rotation X/Y/Z in degrees in the UI, converted to radians for Three.js;
  - Position X/Y/Z;
  - decimal values, invalid-value messages, per-group reset, and reset all.
- Values are applied through the Three.js group `scale`, `rotation`, and
  `position`, never DOM styles. Original geometry is preserved.
- Controls stack responsively and are disabled until reconstruction interaction
  unlocks. The mobile node interface remains separate.

## Genuine distributed computation and geometry preservation

The existing distributed vertex-transformation engine remains the compute path:

1. Host parses the GLB and extracts packed world-space vertices plus per-mesh
   layout.
2. Host splits vertices into independent batches and creates backend task IDs.
3. Backend scheduler assigns tasks to connected nodes subject to resource-mode
   concurrency and vertex-in-flight limits.
4. Mobile browsers execute the whitelisted transform in Web Workers.
5. Results return through Socket.IO/REST contracts and are validated by the
   backend and host.
6. Host merges validated batches in offset order and reconstructs the scene.

The desktop does not secretly substitute its own output for node results, and
QUBRO does not claim distributed 3D rendering. Desktop responsibilities are
upload/parsing, task generation, collection, validation, reconstruction, and
rendering.

Geometry writeback clones the scene, geometries, and materials before mutation.
It preserves hierarchy, scene structure, indexed geometry, UVs, materials,
textures, vertex colours, and other attributes by replacing position data and
transforming or recomputing normals. Shared geometry is cloned per mesh
occurrence so one mesh cannot overwrite another.

### Supported GLB subset

Supported:

- Binary glTF 2.0 `.glb`, up to 50 MB.
- Static triangle meshes with VEC3 `POSITION`.
- Indexed and non-indexed geometry.
- Arbitrary node hierarchy/node transforms.
- Shared geometry, cloned safely during reconstruction.
- Materials/textures, UVs, normals, vertex colours, indices, and supported
  required extensions listed in `frontend/src/utils/glb.ts`.

Detected and reported; CREATE is blocked rather than silently corrupting:

- Skinned meshes.
- Morph targets.
- Animations / animation-driven deformation.
- Non-triangle primitives such as points/lines.
- Instanced meshes.
- Missing position data.
- Draco, meshopt, and other unsupported required extensions.

## Backend and data changes

- Prisma `Session.minimumNodes Int @default(1)`.
- Prisma `Session.preparationSeconds Int @default(45)`.
- Migration: `backend/prisma/migrations/20261217230000_workflow_config/migration.sql`.
- Shared `SessionInfo` and workflow constants updated.
- Create-session validation accepts workflow configuration.
- Host-only `PATCH /api/sessions/:id/workflow` updates configuration only while
  the session is live and before tasks exist; after tasks it returns 409.
- First-task minimum-node gate is enforced transactionally with the session row
  lock. Legacy `minimumNodes=0` remains available at API level for
  queue-before-join compatibility; the v5 UI offers 1–20.
- Frontend API client validates/defaults workflow fields for older backend
  responses and exposes `updateWorkflowConfig`.

## Verification evidence

### Automated suites

- Shared: **22/22 checks PASS**.
- Backend Vitest against real PostgreSQL: **78/78 PASS** (66 pre-existing +
  12 workflow-configuration tests).
- Frontend Vitest: **84/84 PASS**.
- Root TypeScript typecheck: **PASS**.
- Root lint scripts: **PASS** (they run TypeScript checks).
- Backend production build: **PASS**.
- Frontend production build: **PASS**, with the existing large Three.js/chart
  chunk warning only.
- Playwright E2E: **7/7 PASS** (acceptance TEST 1–13, invalid-result rejection, QR lifecycle/responsive/invalid-link, demo reconstruction, multi-mesh reconstruction).

### SPEC-V5 TEST 1–13 mapping

The acceptance E2E uses one desktop host and three simulated mobile-browser
nodes, a generated 72,000-vertex / 24,000-triangle GLB, the real backend,
PostgreSQL, Socket.IO, QR generation/decoding, and Web Worker execution.
Simulated node workers are slowed to create a deterministic mid-processing
disconnect window.

1. **Upload valid GLB; no preview — PASS.** Stats and hidden-waiting state
   shown; canvas count asserted as zero.
2. **CREATE → real session + QR — PASS.** QR image decoded with jsQR and matched
   the displayed joining URL exactly.
3. **Join page opens from QR URL — PASS.** Three mobile contexts opened the
   same join path/origin-transformed local equivalent and consented.
4. **Multiple nodes on dashboard/session — PASS.** Host showed 3 devices and
   3/3 minimum met; API confirmed three non-offline nodes.
5. **Real tasks generated/assigned — PASS.** Nine batches were created; work was
   observed in flight across three distinct nodes.
6. **Preparation stages from actual task status — PASS.** Stage 3, 0:45 target,
   stage list, and actual progress were shown; completion was driven by task
   results, not countdown expiry.
7. **Top-to-bottom reveal after processing — PASS.** Completion auto-opened
   Results; reconstruction viewer reached `interactive` after clipping reveal
   and camera transition.
8. **Interactive 3D model appears — PASS.** Stage 5 viewer/canvas shown with
   orbit/zoom/pan enabled after reveal.
9. **Scale X/Y/Z immediate — PASS.** Rendered viewer pixels changed after scale
   edits.
10. **Rotation X/Y/Z correct/synchronized — PASS.** Degree inputs retained exact
    values and viewer remained interactive.
11. **Position X/Y/Z correct/synchronized — PASS.** Decimal position inputs
    retained exact values.
12. **Reset restores original transform — PASS.** Reset all restored scale 1,
    rotation 0, and position 0.
13. **Repeated changes without reload/errors/desync — PASS.** Repeated scale and
    rotation edits kept the same URL/viewer state; host and remaining node
    browsers had no console/page/request/HTTP errors.

Additional acceptance evidence:

- Node 3 was closed mid-processing; one unfinished task was requeued with
  retry count 1 and completed by a remaining node.
- Final API state: 9/9 tasks completed; remaining nodes completed 4 and 5 tasks;
  disconnected node offline.
- Distributed-vs-local maximum difference: **0**, within `1e-5`.
- Demo GLB reconstruction E2E: max diff **0**.
- Multi-mesh GLB reconstruction E2E: max diff **0**.

### Production checks

- Frontend v5 deployment: `dpl_83EadFpcbTAC5DAm5dcmGk2aDEAN`, READY,
  production, aliased to `https://qubro.vercel.app`.
  Deployment URL: `https://qubro-4v157z61d-hadi-aymen.vercel.app`.
- Live routes `/`, `/dashboard`, `/dashboard/model`, `/settings`, and
  `/join/test123` returned HTTP 200 after deployment.
- Live JS chunks were checked for CREATE, hidden-model copy, minimum-node and
  preparation controls, Stage 2–5 labels, minimum-node status, and
  transformation controls.
- Backend health: `https://qubro-backend.onrender.com/api/health` timed out
  after 60 seconds with zero bytes received.
- Production session/QR verification: **BLOCKED** by missing Render
  `DATABASE_URL`.
- GitHub implementation commit: `4799a1e925f4520fb5031ac69517a9e4c74ed7dd` on `main`, verified as remote head after snapshot-push.
- Vercel deployment: `dpl_83EadFpcbTAC5DAm5dcmGk2aDEAN` (READY, production).

## Remaining limitations

- **Production backend BLOCKED:** set `DATABASE_URL` on Render service
  `qubro-backend` using the Supabase Session-pooler PostgreSQL URI with the
  database password substituted, save, wait for redeploy/migrations, then
  verify `/api/health` returns status/db ok. Do not paste the URI/password into
  chat or commit it.
- **Physical smartphone pairing NOT TESTED:** simulated mobile browsers only.
- WebGPU is detected/probed only; verified execution uses CPU Web Workers.
- WebRTC is not implemented; Socket.IO is the real transport.
- No GLB writer yet; transformed vertices download as `.f32.bin`.
- Result payloads are stored as base64 text in PostgreSQL rather than object
  storage.
- Loaded GLB/model state is browser-session state; reload can require loading
  the model again.
- Render free-tier cold starts/sleep remain.
- Large Three.js/chart bundle warning remains.
- `www.qudronodes.vercel.app` is not attached/verified and is not used in QR
  codes.
