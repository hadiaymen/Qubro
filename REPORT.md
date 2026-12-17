# QUBRO — Engineering Report (17 Dec 2026)

Built from scratch per `SPEC.md`, with the user's binding Stitch design
(`stitch.google.com/projects/5004728373382669745`, 9 screens) implemented
exactly. The frontend is live; the backend is created and builds cleanly but is
**not yet healthy** — it is blocked on one user-supplied value (`DATABASE_URL`,
§17). Nothing below claims otherwise.

## 1. Project architecture

Monorepo (`frontend/`, `backend/`, `shared/`, `tests/`). Host browser (React +
Three.js) ↔ REST + Socket.IO ↔ backend (Express + Socket.IO + Prisma on
Render) ↔ PostgreSQL. Node browsers (phones) join via QR, consent, register,
execute vertex-transform batches in a Web Worker, and submit results for
server-side validation; the host reconstructs and verifies the output against
local execution. Full diagram in `ARCHITECTURE.md`.

## 2. Frontend technologies

React 19, TypeScript (strict), Vite, Tailwind 4, shadcn/ui (Radix — one
primitive base, no Base UI), Motion, Three.js + React Three Fiber + Drei,
Zustand, TanStack Query, Recharts, Lucide→Material Symbols Outlined (binding
design glyphs). Binding design implemented exactly: monochrome charcoal tokens
(#252525/#303030/#383838/#454545, #F0F0F0/#D5D5D5 borders, #EEEEEE active),
Inter + Source Code Pro + Material Symbols (self-hosted subsets; Inter/Source
Code Pro via Google Fonts CDN in the deployed build because binary fonts can't
go through the text-only snapshot push). All dummy/placeholder copy from the
Stitch screens was stripped — every displayed value is real backend state or an
honest empty state. Routes: `/`, `/dashboard`, `/dashboard/model`,
`/dashboard/session/:id` (pairing/nodes/live/results), `/join/:token`,
`/settings`.

## 3. Backend technologies

Node 24, TypeScript (strict), Express, Socket.IO, Prisma, Zod. Modules:
`config/ routes/ controllers/ services/ (session, node, task, scheduler,
validator, activity, sweeper, emitter) websocket/ middleware/ database/
utils/`. All 12 spec §12 REST endpoints with validation, per-IP + per-session
rate limiting, JSON errors. Host-only routes require `x-host-token`.

## 4. Database architecture

PostgreSQL + Prisma. Schema: User, Session, Node, Task, TaskResult,
ActivityLog (+ initial migration). GLB binaries and result payloads are not
stored as large DB blobs (v1 result data is base64 Text, capped by resource
limits; object storage is the documented v2 step). Local dev/tests run on real
PostgreSQL 16 (`qubro_dev`/`qubro_test`). **Production `DATABASE_URL` is the
one missing value** (§17): the stored Supabase credential is the service-role
API key, not a Postgres password, and Render's free Postgres is blocked by
`petro-db` until 3 Jan 2027.

## 5. Distributed computing implementation

v1 workload: **distributed vertex transformation** — the one verifiable
operation. Host extracts GLB vertices, batches them (shared `splitBatches`),
creates one task per batch; scheduler scores nodes (capability → fewest active
→ latency → success history, battery-aware) and enforces shared
`RESOURCE_LIMITS` (Low 1 concurrent/2 000 vertices in flight; Balanced 2/8 000;
High 4/20 000); dispatcher pushes over Socket.IO; nodes execute in a Web
Worker (CPU; WASM where suitable; WebGPU probed, never assumed); results are
validated (ownership, session membership, vertex count, SHA-256 checksum,
local spot-check within 1e-5, duplicate rejection); failed/invalid work is
requeued (invalid → a different node), disconnects requeue immediately,
ack-timeouts requeue (max 3 retries, then Failed). Task lifecycle:
Pending → Assigned → Processing → Completed | Failed → Requeued. Assignment is
atomic (conditional update + per-session serialized dispatch). Host
reconstructs in offset order and compares against local execution (tolerance
1e-5), displaying the verdict honestly. WebRTC is architecture-only in v1;
Socket.IO is the data path.

## 6. QR pairing implementation

`POST /api/sessions` creates a session with a 256-bit join token + host token
(SHA-256-hashed before storage), 2 h TTL, revocation. The QR (real `qrcode`
output) encodes `<frontend>/join/<sessionId>.<joinToken>`. The phone opens the
join page, sees session details, consents explicitly, registers (duplicate
registration protected by unique `[sessionId, deviceFingerprint]`), and appears
on the host dashboard in real time via `node:joined`. E2E verified the QR image
decodes (jsQR) to exactly the displayed join URL.

## 7. GLB processing implementation

Client-side: file input → magic-byte `glTF` + type/size validation (max 50 MB)
→ GLTFLoader parse → real stats (vertices, triangles, meshes, textures,
hierarchy, bounding box) → interactive R3F preview (orbit/zoom, wireframe/
shaded/bounds) → vertex extraction → transform selection
(scale/rotate/translate/custom-matrix) → batching → local baseline. Corrupted/
oversized files show clear errors. A built-in demo GLB is included for trying
the flow without a file.

## 8. Mobile node implementation

`/join/:token`, exact 390px binding design, same language across mobile.
Consent first (explicit Approve/Decline before any processing), capability
detection (Web Worker, WASM, WebGPU probe reported honestly, hardware
concurrency, device memory, battery where permitted, online status), live node
UI (connection, device, current task, tasks/vertices/uptime actually tracked,
battery), Web Worker executor, Disconnect button. Heartbeat 15 s; 3 missed =
offline + immediate requeue.

## 9. Security implementation

HTTPS in production; 256-bit random tokens hashed before storage; expiry +
revocation; Zod input validation on every endpoint; GLB magic-byte + size
limits; per-IP/per-session REST rate limits + per-socket limits; Socket.IO
auth (host token / join token + node id); CORS restricted to `FRONTEND_URL`;
session isolation; task-ownership + result-integrity validation; explicit
mobile consent; only the whitelisted `vertex-transform` operation runs on
nodes (no arbitrary code execution); secrets never committed (`.env`
gitignored; `SESSION_SECRET` generated in-process and set only as a Render env
var).

## 10. Testing results (exact counts, all green)

- Shared (`@qubro/shared`): **15/15** — transform math, batching, checksum,
  validation happy path + tamper/checksum rejection, descriptor validation.
- Backend (vitest, real PostgreSQL): **42/42** — 17 unit (scheduler, caps,
  tokens, validation wiring) + 19 integration (REST, auth, expiry 410,
  revocation, duplicate registration, assign→claim→result, invalid-result
  requeue to a different node, Low cap, node-delete redistribution, retry cap,
  ack timeout, activity log) + 5 socket (bad-token rejection, join→assign→
  result, disconnect redistribution, heartbeat sweeper, session-end drop) + 1
  concurrent-assignment regression. `tsc` build PASS; health + session
  creation smoke-verified.
- Frontend (vitest): **35/35** (GLB 7, worker 6, store 6, route smoke 6, QR 1,
  design 5, reconstruction 4). Build PASS, zero TS errors.
- Playwright E2E (headless Chromium, real backend + frontend): **4/4** —
  §20 acceptance with simulated nodes (72,000-vertex GLB → 9 batches → QR
  decoded/matched → 3 nodes → distribution across 3 distinct nodes →
  mid-processing disconnect → requeue → remaining nodes finish 9/9 →
  distributed-vs-local max diff **0**), invalid-result rejection (tampered data
  with matching checksum rejected, requeued, honest result diff 0),
  reconstruction demo GLB (diff 0), reconstruction multi-mesh GLB (diff 0) —
  the last two under a 2.5 s held-response race condition.
- Live visual E2E (headless Chromium, real backend, 1280×1024 + 390×884):
  full flow, zero console errors.

**Not tested (stated plainly):** physical smartphones (spec §20 with real
phones — owed; real QR scan, mobile browsers, thermals/battery/background
suspension), WebGPU execution (probe only), load/scale beyond 3 nodes/9 tasks,
production backend health (blocked on `DATABASE_URL`), WebRTC (not in v1),
rate-limit thresholds under real traffic (limits wired; no 429 assertion).

## 11. Errors discovered

1. **Host reconstruction race (frontend)** — fast results arrived before task
   payloads were stored; reconstruction silently zero-filled a batch and
   reported max diff 1.5 (verification FAILED). Two sibling clobber races
   (late tab switch; stale `assigned` snapshot overwriting `completed`).
2. **Duplicate task assignment race (backend)** — concurrent task creation
   assigned the same task to multiple nodes (56 assignment events for 9 tasks).
3. **JoinPage consent flip** — active node UI reverted to consent (effect
   re-running on object identity).
4. Root `npm install` crashes in npm's arborist peer resolver (needs
   `--legacy-peer-deps`).
5. Vercel `create_git_project` failed (GitHub integration has no access to the
   new repo) — frontend not Git-linked, pushes don't auto-deploy.
6. First Vercel deployment attempt failed (`rootDirectory: frontend` install
   path); fixed by deploying from repo root with a root `vercel.json`.
7. Render start failed at `prisma migrate deploy` with no `DATABASE_URL`
   (expected — the known blocker).
8. One Stitch settings screen (generated design, since superseded) drifted
   off-token and was regenerated.

## 12. Errors fixed

1. Reconstruction: `reconstructionReady()` requires payload + result for every
   task; `reconstructVertices()` throws instead of zero-filling; effect depends
   on payloads/results with an attempt-key; atomic `setTasksAndPayloads()`;
   tab switch moved to distribution start; created tasks merge without
   downgrading known state. Regression tests added (4).
2. Assignment: conditional update (status ∈ {pending, requeued}), per-session
   serialized dispatch, atomic claim guard. Regression test added (9 concurrent
   creations → exactly 9 unique assignments, cap respected).
3. JoinPage: memoised the parsed join params.
4. Deploy plumbing: root `vercel.json` + `frontend/vercel.json`, root
   `render.yaml`, fonts via Google Fonts CDN (binary `.woff2` can't go through
   the text-only snapshot push; Material Symbols subset stays embedded base64).

## 13. GitHub repository

https://github.com/hadiaymen/Qubro (branch `main`, verified via `list_commits`
+ file read-back).

## 14. Commit IDs

- `15cbbe627d0bd1d69404059573e4f7413530003d` — "feat: build Qubro
  browser-based distributed computing platform" (113 text files, 1.25 MB;
  `design/`, `node_modules/`, `dist/`, `.env` excluded).
- Follow-ups: `30d726f2…` (fonts), `628005fb8d3d63a01182aa7c62fd592582e771ca`
  (root `vercel.json`) — current head.

## 15. Vercel deployment

Project `qubro` (`prj_hdQa8toS3PSoXZvagtwoIbcBb0Os`, team `hadi-aymen`),
production deployment `dpl_41pwPR42gDe6kFFcFu2NgPUKCjvu` READY.
**Live: https://qubro.vercel.app** (alias `qubro-hadi-aymen.vercel.app`).
Verified live: `/`, `/dashboard`, `/join/test123`, `/settings` all 200 serving
the QUBRO shell; JS/CSS/three chunk 200; backend URL baked into the bundle.
No real-browser render check in the deploy session — a visual glance is still
worthwhile. Not Git-linked (see §11.5): pushes to `main` do not auto-deploy
until the user grants the Vercel GitHub app access to `hadiaymen/Qubro`.

Backend: Render service `qubro-backend`
(`srv-dchv2uqvcj2c73db8eg0`, free, Singapore, auto-deploy on, health check
`/api/health`) → https://qubro-backend.onrender.com. Build from the pushed repo
succeeded; start failed at `prisma migrate deploy` with no `DATABASE_URL`;
deploy status `update_failed`, no live instance, `/api/health` does not
respond. **Not live/healthy** until `DATABASE_URL` is set (§17).

## 16. Custom domain verification status

Live hostname is **`qubro.vercel.app`** (only domain on the project, verified).
`qudronodes.vercel.app` returns 404 and `www.qudronodes.vercel.app` does not
resolve to this project — **not active**, as expected for a different
Vercel-assigned subdomain (not a user-owned custom domain). The old
`hadiaymen.vercel.app` portfolio URL was not used.

## 17. Environment variables required (names only)

Backend (Render): `DATABASE_URL` (**missing — user action:** Supabase dashboard
→ Settings → Database → copy connection URI, Session pooler preferred for
Render free IPv4, replace `[YOUR-PASSWORD]` → Render `qubro-backend` →
Environment → add `DATABASE_URL` → Save; auto-redeploys, migrations run on
start; verify `curl https://qubro-backend.onrender.com/api/health` → `db: ok`,
first hit may take ~50 s waking), `FRONTEND_URL=https://qubro.vercel.app`
(set), `SESSION_SECRET` (set, generated, never printed/committed),
`SESSION_TTL_MINUTES=120` (set), `NODE_ENV=production` (set), `PORT` (Render
sets it). Optional tuning: `HEARTBEAT_INTERVAL_SECONDS`,
`HEARTBEAT_MISS_LIMIT`, `TASK_ACK_TIMEOUT_MS`, `MAX_TASK_RETRIES`,
`RATE_LIMIT_*`, `SOCKET_RATE_LIMIT_PER_MINUTE`.

Frontend (Vercel, set for Production+Preview+Development): `VITE_API_URL`,
`VITE_WS_URL` = `https://qubro-backend.onrender.com`.

## 18. Remaining limitations

1. **Backend not healthy** until the user supplies `DATABASE_URL` (§17). The
   live frontend therefore cannot complete a real session yet (it shows honest
   connecting/empty states).
2. **Physical-phone acceptance (spec §20) owed** — simulated nodes prove the
   flow; real QR scan + mobile browsers are untested.
3. **Vercel not Git-linked** — frontend pushes don't auto-deploy until the user
   grants the Vercel GitHub app access to `hadiaymen/Qubro` (optional,
   recommended).
4. Render free tier sleeps (cold start ~50 s–2 min); UI shows a connecting
   state.
5. WebGPU is detection-only (CPU Web Worker executor); WebRTC is
   architecture-only (Socket.IO is the v1 data path).
6. Result data stored as base64 Text in `task_results` (v1 small batches);
   object storage is the v2 step. No GLB writer (reconstructed vertex buffer
   downloads as `.bin`, labelled honestly).
7. Model/session state is in-memory on the host (full page reload loses the
   loaded model). `lucide-react` remains in `package.json`, now unused.
8. No user accounts in v1 — sessions are the security boundary (by design).
