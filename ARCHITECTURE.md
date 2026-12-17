# QUBRO — Architecture

## 1. System overview

```
┌────────────────────────────┐        HTTPS / WSS        ┌──────────────────────────┐
│  HOST BROWSER (desktop)    │ ────────────────────────▶ │  BACKEND (Render)        │
│  React + Vite + Three.js   │   REST + Socket.IO        │  Express + Socket.IO     │
│  - Dashboard               │                           │  - Session Manager       │
│  - GLB upload (preview hidden) │                           │  - Node Registry         │
│  - QR pairing              │                           │  - Task Scheduler        │
│  - Session control         │                           │  - Result Validator      │
│  - Result reconstruction   │                           │  - Prisma / PostgreSQL   │
└────────────────────────────┘                           └──────────────────────────┘
        ▲                                                          ▲
        │  QR join URL                                             │ Socket.IO
        │  https://qubro.vercel.app/join/<token>                   │
┌────────────────────────────┐                                    │
│  NODE BROWSER (phone)      │ ───────────────────────────────────┘
│  - Consent + register      │
│  - Capability detection    │
│  - Web Worker executor     │
│  - Result submission       │
└────────────────────────────┘

Database: PostgreSQL (Supabase, primary) — Users, Sessions, Nodes, Tasks,
TaskResults, ActivityLogs.
```

## 2. Frontend (`frontend/`)

- **Stack:** React 19, TypeScript, Vite, Tailwind 4, shadcn/ui (Radix primitives),
  Motion (Framer Motion successor), Three.js + React Three Fiber + Drei, Zustand,
  TanStack Query, Recharts, Lucide.
- **Tagline:** “Your Network Is Your Supercomputer.”
- **Design tokens (binding zip-export UI):** light zinc monochrome — primary
  `#18181B`, surface `#FAFAFA`, surface-container-low `#F4F4F5`,
  surface-container `#FFFFFF`, surface-container-high `#E4E4E7`, on-surface
  `#18181B`, on-surface-variant `#52525B`, outline `#71717A`, outline-variant
  `#E4E4E7`; Inter + Spline Sans Mono + Material Symbols. See
  `design/ZIP-EXPORT-DESIGN.md`.
- **Routes:**
  - `/` — landing (product intro, live network status from backend, CTA to dashboard)
  - `/dashboard` — host dashboard (Overview / Compute Network / Model Processing /
    Sessions / Activity / Settings)
- `/dashboard/model` — Stage 1 Upload: GLB validation/metadata/workflow
    configuration + CREATE; **no original-model preview or canvas**
  - `/dashboard/session/:id` — Stages 2–5: QR/device connection with a
    configurable minimum-node gate, real preparation/processing stages,
    top-to-bottom reconstruction reveal, interactive 3D viewer and
    transformation controls; Pairing/Nodes/Live/Results/Session tabs preserved
  - `/join/:token` — mobile node join + consent + capability detection + live node UI
  - `/settings` — resource mode (Low/Balanced/High), limits
- **State:** Zustand store for session/node/task state, fed exclusively by REST +
  Socket.IO. TanStack Query for REST reads. No hardcoded counts; empty states.
- **GLB pipeline (client-side):** file input → type/size/magic validation →
  GLTFLoader parse → scene stats + geometry layout + unsupported-feature report
  → parsed scene held internally with **no preview** → CREATE creates a real
  backend session/QR → minimum online nodes unlock processing → packed
  world-space vertices are batched to node Web Workers → validated results are
  written back into a cloned scene preserving hierarchy/materials/textures/UVs/
  indices/normals → Three.js clipping-plane reveal top-to-bottom → interactive
  orbit/zoom/pan + Object3D scale/rotation/position controls.
- **Supported GLB subset:** static triangle meshes with VEC3 positions, indexed
  or non-indexed, shared geometry cloned per mesh occurrence, supported
  required extensions listed in `frontend/src/utils/glb.ts`. Skinned meshes,
  morph targets, animations, non-triangle primitives, instancing, Draco and
  meshopt are detected/reported and block CREATE rather than being corrupted.
- **Preparation target:** `preparationSeconds` defaults to 45 and is stored on
  the session. It is a countdown/target for real analysis, batching,
  distribution, execution, collection, validation and reconstruction
  preparation — never a fake completion timer. Early validated completion may
  reveal early; overtime continues with actual stage/task progress.
- **Node execution:** a Web Worker (`workers/vertexWorker.ts`) runs the transform
  off the UI thread. Capability detection reports Workers/WASM/WebGPU/memory/
  battery. WebGPU is probed (`navigator.gpu`) but the v1 executor is CPU/WASM;
  GPU path is a documented extension point, never assumed.
- **QR:** `qrcode` library; the QR encodes `https://<frontend>/join/<token>`.

## 3. Backend (`backend/`)

- **Stack:** Node.js 24, TypeScript, Express, Socket.IO, Prisma, PostgreSQL.
- **Modules (`src/`):** `config/` · `routes/` · `controllers/` · `services/`
  (session, node, task, scheduler, validator, activity) · `websocket/` (Socket.IO
  gateway + auth) · `middleware/` (auth, rate-limit, validation, errors) ·
  `database/` (Prisma client) · `utils/` (tokens, hashing, ids).
- **Auth model:** no user accounts in v1 — sessions are the security boundary.
  Each session has a secure random join token (256-bit, `crypto.randomBytes`),
  a host token, a TTL (default 2 h, configurable), and revocation. Socket.IO
  connections authenticate with the session token + node id.
- **Node registry:** in-memory registry (fast path for scheduling) backed by the
  `nodes` table (durability + history). Heartbeat every 15 s; a node missing 3
  heartbeats is marked offline and its unfinished tasks are requeued.
- **Task lifecycle:** `Pending → Assigned → Running → Completed | Failed`, with
  `Reassigned` for work returned to the queue after a timeout, disconnect, or
  invalid result. The persisted/API enum names remain `processing` for Running
  and `requeued` for Reassigned (shared `TASK_STATE_LABELS` maps them to the
  SPEC-V2 names without breaking existing clients). Scheduler scores nodes by
  capability, current load, resource mode, recent success rate, and latency.
  Dispatcher sends tasks over Socket.IO; unacknowledged tasks time out and are
  reassigned with `retryCount + 1` (max 3, then `Failed` and surfaced).
- **Result validation (never trust a node blindly):**
  1. Task exists, belongs to the session, is assigned to this node.
  2. Result length matches the expected vertex count.
  3. SHA-256 of the returned Float32Array matches the client-supplied checksum.
  4. Spot-check: backend recomputes a random sample of vertices locally and
     compares within 1e-5.
  5. Duplicate submissions for a completed task are rejected.
- **Rate limiting:** per-IP + per-session limits on REST and on socket events.
- **Activity log:** every session/node/task transition is logged (table + console).

## 4. Distributed engine (`shared/` + backend services)

- **Task Generator:** given a parsed GLB (vertex array) + a transform descriptor,
  emits batches of N vertices. Batch size is a function of node capability and the
  session resource mode (Low: 2 000 vertices/node in flight, Balanced: 8 000,
  High: 20 000 — enforced by the scheduler, not just displayed).
- **Workload operation `vertex-transform`:** pure, deterministic. Transform
  descriptor: `{ type: 'scale'|'rotate'|'translate'|'custom-matrix', params }`
  with a 4×4 matrix; the worker applies the matrix to each vertex.
- **Scheduler:** greedy scoring — capability match first, then fewest active tasks,
  then lowest latency, then success history. Never assigns to an offline or
  over-limit node. Resource mode caps concurrent tasks per node (Low 1, Balanced 2,
  High 4).
- **Retry Manager:** on node disconnect, all its `Assigned`/`Processing` tasks go
  back to `Pending` immediately. On result validation failure, requeue once to a
  different node, then fail.
- **Result Collector / Validator:** as §3. Reconstruction happens on the host:
  tasks arrive in order, vertices are placed at their offsets, and the final
  Float32Array is compared against a local execution of the same transform
  (tolerance 1e-5) before the output is shown.

## 5. Database (Prisma)

```
User        (id, email?, createdAt)          — optional in v1; sessions are anonymous
Session     (id, code QUBRO-xxxxx, joinTokenHash, hostTokenHash, status, resourceMode,
             modelName, vertexCount, transform, minimumNodes, preparationSeconds,
             expiresAt, createdAt)
Node        (id, sessionId, deviceInfo JSON, capabilities JSON, status, lastHeartbeat,
             tasksCompleted, tasksFailed, joinedAt)
Task        (id, sessionId, nodeId?, operation, vertexOffset, vertexCount, payload JSON,
             status, retryCount, deadline, createdAt, completedAt)
TaskResult  (id, taskId, nodeId, checksum, vertexCount, dataRef, validated, createdAt)
ActivityLog (id, sessionId?, type, message, meta JSON, createdAt)
```

- GLB binaries and result payloads are NOT stored in Postgres rows. v1 stores
  result data in-memory on the host and in the task payload only for small batches;
  large outputs are reconstructed client-side from socket messages. (Object storage
  is a documented v2 step.)
- Migrations via Prisma Migrate.

## 6. Security

- HTTPS everywhere in production; CORS restricted to the frontend origin.
- Tokens: 256-bit random, hashed (SHA-256) before storage, single-use join flow,
  expiry + revocation, duplicate-registration protection (same device fingerprint +
  session → one node record).
- Input validation (Zod) on every endpoint; file type/size limits on GLB upload
  (magic-byte check for `glTF`, max 50 MB v1).
- No arbitrary code execution on nodes: only the whitelisted `vertex-transform`
  operation runs in the worker; the worker source is fixed and shipped with the app.
- Session isolation: a node only sees tasks and data for its own session.
- Explicit consent screen on mobile before any processing; Disconnect button always
  available; battery-aware allocation where `navigator.getBattery` permits.

## 7. Deployment

- **Frontend → Vercel** project `qubro` (`qubro.vercel.app`). Static SPA.
  Env: `VITE_API_URL`, `VITE_WS_URL`.
- **Backend → Render** Node service (free tier). Env: `DATABASE_URL`,
  `SESSION_SECRET`, `FRONTEND_URL`, `PORT`.
- **Domain honesty:** `www.qudronodes.vercel.app` is a different Vercel-assigned
  subdomain, not a user-owned custom domain. Report which hostname is actually
  live; never claim a custom domain without verification; never use
  `hadiaymen.vercel.app`.

## 8. Testing

- Unit: transform math, batching, scheduler scoring, validator, token handling.
- Integration: REST endpoints, socket join/assign/result flow, token expiry,
  duplicate registration, disconnect redistribution.
- E2E (Playwright): GLB upload with no preview/canvas → CREATE → session + QR
  → minimum-node gate → node join (headless browser as node) → distribution →
  disconnect redistribution → stage progress → clipping reveal → interactive
  viewer/transform controls/reset → invalid-result rejection →
  distributed-vs-local output match.
- Physical-phone acceptance (spec §20) cannot run from this VM — simulated nodes
  stand in; the physical test is recorded as owed.
