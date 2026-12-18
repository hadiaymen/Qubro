# QUBRO — Master Requirement-to-Implementation Audit

Date: 18 December 2026 (Asia/Kolkata). Auditor run against the original
specification (`SPEC.md`), `SPEC-V2.md`, `SPEC-V3.md`,
`SPEC-V4-QR-BUGFIX.md`, `SPEC-V5.md`, the user's Stitch zip-export design
(`design/ZIP-EXPORT-DESIGN.md`), and the 18 Dec 2026 master restoration
prompt. Code inspected in `frontend/`, `backend/`, `shared/`, `tests/`;
claims cross-checked against `REPORT*.md` and re-verified by running the
suites (see `REPORT-MASTER.md` for test evidence).

Classification key:

- ✅ **Correctly implemented** — present in code and covered by tests or
  direct inspection.
- 🟡 **Partially implemented** — real but incomplete; the gap is named.
- ❌ **Completely missing** — not implemented; reported honestly, never
  faked in the UI.
- ⚪ **Implemented but not verified** — code exists; verification is
  blocked or outstanding (reason named).
- 🔀 **Superseded** — a later binding user instruction replaces this
  requirement; the later instruction wins (see §8 conflicts).

---

## 1. Original specification (`SPEC.md`)

### §1 Core engineering objectives

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 1 | Browser computing dashboard | ✅ | `DashboardPage.tsx`, real store/backend state |
| 2 | GLB uploading and processing | ✅ | `ModelPage.tsx`, `utils/glb.ts` |
| 3 | 3D model visualization | 🔀/✅ | No preview after upload (v5 binding); interactive viewer after reconstruction (`ReconstructionViewer.tsx`) |
| 4 | Automatic workload generation | ✅ | `splitBatches` (shared), SessionPage distribution |
| 5 | QR mobile pairing | ✅ local / ⚪ prod | QR encodes real join URL; production blocked on `DATABASE_URL` |
| 6 | Multiple smartphone connections | ✅ simulated / ⚪ physical | 3 simulated nodes in E2E; physical phones not tested |
| 7 | Dynamic node registration | ✅ | `nodeService.registerNode`, fingerprint dedupe |
| 8 | Distributed task allocation | ✅ | `taskService.dispatchPending`, scheduler scoring |
| 9 | Browser task execution | ✅ | JoinPage + Web Worker executor |
| 10 | Web Worker parallel processing | ✅ | `workers/vertexWorker.ts`, shared `executeTask` |
| 11 | WebAssembly support | 🟡 | Capability detected + scheduler-scored; execution is JS in a Web Worker, no WASM module |
| 12 | WebGPU acceleration when supported | 🟡 | Detection/probe only, honestly labelled "detected · not used"; CPU Worker is the verified executor |
| 13 | WebSocket real-time communication | ✅ | Socket.IO gateway, authenticated handshake |
| 14 | WebRTC peer-to-peer architecture | ❌ | Not implemented; Socket.IO is the transport (spec §11 permits WebSockets for the initial reliable implementation) |
| 15 | Result collection and validation | ✅ | SHA-256 checksum + randomized spot-check (1e-5), ownership/duplicate checks |
| 16 | Failed-task redistribution | ✅ | Disconnect/heartbeat/ack-timeout/deadline requeue, max 3 retries, failed-node exclusion |
| 17 | Live network monitoring | ✅ | Dashboard metrics, node list, activity feed, charts (real data) |
| 18 | Device capability detection | ✅ | `utils/capabilities.ts` (worker/WASM/WebGPU/cores/memory/battery/network) |
| 19 | Battery-aware allocation | ✅ | Scheduler penalises <20% unplugged, rewards charging |
| 20 | Secure session/node management | 🟡 | 256-bit tokens, SHA-256 at rest, expiry, revocation; join token is a shared session secret (no per-node secret — see §9) |

Graceful degradation / no pretending unsupported capabilities exist: ✅
(WebGPU/WASM labelled detection-only everywhere they appear).

### §2 Inspect existing project / preserve repo / no secrets

✅ Existing repo `hadiaymen/Qubro` preserved; snapshot-push only;
`.gitignore` excludes `.env*` (except example), `node_modules`, `dist`,
`design/`; no secrets in tree (checked by manifest scan on push).

### §3 Premium frontend / Stitch / component libraries

🔀 The dark premium design and library list are superseded by the
user's own Stitch zip export (light zinc, Inter + Spline Sans Mono,
Material Symbols), integrated 17 Dec and binding
(`design/ZIP-EXPORT-DESIGN.md`). shadcn/ui-style primitives on Radix are
used (`components/ui/`); Recharts for charts; TanStack Query; Zustand.
`lucide-react` and `motion` were installed but unused — removed in this
run (icons are Material Symbols per the binding design; transitions are
the export's 120 ms CSS state-change).

### §4 Design system (dark palette)

🔀 Superseded in full by the zip-export tokens. Do not restyle to dark.

### §5 Frontend architecture

✅ React + TypeScript + Vite + Tailwind v4, modular structure
(`app/ components/ pages/ hooks/ services/ store/ workers/ utils/ lib/`),
no monolith component. React Three Fiber + Drei present; the
reconstruction viewer uses Three.js directly for clipping-plane reveal.

### §6 Main dashboard

| Requirement | Status | Evidence |
|---|---|---|
| Connected / active nodes | ✅ | Metric cards from live store |
| Completed / pending / failed tasks | ✅ | Task counters + table |
| Network status | ✅ | Socket status in shell + dashboard |
| Current session | ✅ | Session card / QR modal |
| Processing speed | ✅ | Measured vertices/sec throughput |
| Workload distribution | ✅ | Distribution chart (real task data) |
| Recent activity | ✅ | Activity feed from real events |
| Available resources | ✅ | Node capabilities in device table |
| "Start Computing Session" / "Upload GLB" actions | ✅ | Header actions; never fake-process without model/session/nodes |
| Empty states, no fake stats | ✅ | Honest empty states; dummy export data removed |

### §7 GLB upload and processing

| Requirement | Status | Evidence |
|---|---|---|
| Upload + type/size validation | ✅ | `.glb`, 50 MB cap, magic bytes (`validateGlbFile`, `isGlbMagic`) |
| Parse structure | ✅ | GLTFLoader + JSON inspection (`inspectGlb`) |
| Display 3D model | 🔀 | v5: hidden until reconstruction reveal |
| Dimensions / vertices / triangles / meshes / textures / materials / animations | ✅ | Telemetry rows incl. bounding-box dimensions |
| Model hierarchy | ✅ | Scene-graph panel |
| Camera rotate/zoom | ✅ | Interactive viewer (Stage 5) + compare viewer |
| Loading progress | 🟡 | Upload/parse status + validation checklist; no byte-level progress bar (local file parse is fast; status states are explicit) |
| Corrupted files | ✅ | `GlbError` paths, rejection before CREATE |
| Unsupported features | ✅ | Blockers vs notices; skinned/morph baked to static pose (v6), Draco/meshopt/non-triangle/instanced block CREATE |
| Workload generation (vertex transformation) | ✅ | Packed world-space vertices → batches → tasks |
| No claim of distributed rendering | ✅ | Copy states desktop renders; nodes transform vertices |

### §8 QR device connection

✅ Session + secure token + QR with real joining URL; token expiry
(2 h TTL), revocation, node disconnection, duplicate-registration
protection (fingerprint unique per session). QR panel has explicit
no-session/creating/error/expired/origin-unavailable/waiting/connected
states — never an empty placeholder or fake QR. Production QR ⚪
blocked on backend `DATABASE_URL`.

### §9 Mobile computing node

✅ Dedicated mobile-first JoinPage: session info, consent, capability
detection, registration, real-time connection, task execution in Web
Worker, contribution counters (increment on server ack), disconnect.
Resource-mode control is read-only with real limits shown (host sets the
mode; backend enforces it) — honest deviation from the export, documented
in `ZIP-EXPORT-DESIGN.md`.

### §10 Distributed computing engine

| Module | Status | Implementation |
|---|---|---|
| Task Generator | ✅ | Host batching + `POST /api/tasks` |
| Task Queue | ✅ | PostgreSQL tasks, pending dispatch |
| Node Registry | ✅ | `nodeService` |
| Node Capability Manager | ✅ | Capabilities stored per node, scheduler-scored |
| Task Scheduler | ✅ | `scheduler.ts` (capability, load, latency, history, battery, resource caps) |
| Task Dispatcher | ✅ | Socket push + claim path, ack timeout |
| Worker Execution Engine | ✅ | Web Worker + shared executor |
| Result Collector | ✅ | Socket + REST submission, durable `task_results` |
| Result Validator | ✅ | Checksum + spot-check + ownership/duplicate |
| Retry Manager | ✅ | Requeue with retry count, failed-node exclusion, max 3 |
| Session Manager | ✅ | `sessionService` (create/join/end/expire/workflow config) |
| Network Monitor | 🟡 | Heartbeat RTT measured on node; host sees status/activity; no separate network-monitor module |
| Task fields (id, session, type, payload, node, status, timestamps, deadline, retries, result) | ✅ | Prisma `Task` model |
| Statuses Pending/Assigned/Processing/Completed/Failed/Requeued | ✅ | `TaskStatus` enum |
| Redistribution on disconnect; no duplicate active work | ✅ | Immediate requeue; duplicate results rejected |

### §11 Computing technologies

Web Workers ✅. WebAssembly 🟡 detection only. WebGPU 🟡 detection only
+ CPU fallback ✅. WebSockets ✅ (registration, session events, task
assignment/status, results, disconnects). WebRTC ❌ not implemented —
architecture permits it later; spec allows WebSockets initially.

### §12 Backend architecture

✅ Node + TypeScript + Express + Socket.IO + PostgreSQL + Prisma.
Redis ❌ not used (spec: optional). Endpoints: all suggested routes
exist (`POST/GET/DELETE /api/sessions…`, join, nodes, tasks, results,
`POST /api/tasks`, claim, result, heartbeat, `DELETE /api/nodes/:id`,
`GET /api/health`) plus `PATCH /api/sessions/:id/workflow`,
`POST /api/sessions/:id/stop`, `GET /api/network-info`. Zod validation,
rate limiting (IP, session-create, per-session, per-socket), token auth,
result ownership/integrity validation ✅. Authentication = session/host/
join tokens; no user accounts (by design, sessions are the boundary) 🟡
against a literal reading of "Authentication".

### §13 Database architecture

✅ PostgreSQL + Prisma migrations (3 migrations). Tables: users
(placeholder, unused by flows), sessions, nodes, tasks, task_results,
activity_logs with correct relations/cascades. 🟡 Result payloads are
base64 text in PostgreSQL (small batches, capped) — object storage is a
documented later step; GLB binaries are never stored server-side.
Session/task rows were never pruned — fixed in this run (retention
sweep, §9).

### §14 Security and resource protection

✅ HTTPS in production (Vercel/Render), secure random tokens hashed at
rest, expiry, input/file validation, upload size limit, rate limiting,
WebSocket authentication + origin check, CORS restricted to configured
origins, secrets only in env, session isolation, task ownership
verification, result validation, explicit mobile consent, configurable
resource limits enforced by scheduler, whitelisted operation only (no
arbitrary code), clear disconnect. 🟡 Join token is a shared session
secret: a holder could spoof an existing device fingerprint (results
still validated; impact is disruption, not corruption). Per-node secret
is future hardening. **Bug found in this audit:** CORS `methods` omitted
`PATCH`, so browser workflow-config updates were blocked by preflight —
fixed (§9).

### §15 Performance and resource management

✅ Scheduler considers capabilities, workload, task size, latency,
success history, responsiveness (socket presence), battery. Low/
Balanced/High modes control real caps (concurrent tasks + vertices in
flight). 🟡 Resource-mode change applied to the next session only —
fixed in this run (host can apply to a live session, §9). Suspended
mobile browser → heartbeat loss → offline + redistribution ✅.

### §16 Error handling and recovery

✅ Invalid/oversized GLB, DB failure (health reports db state; honest
unreachable UI), socket disconnects, expired tokens, duplicate devices,
invalid assignments/results, capability limits, worker errors (failTask
path), network interruption (reconnect + requeue). WebGPU init errors
n/a (detection only, probe failure = not detected). Errors are surfaced
in UI and activity log, never hidden.

### §17 Testing and QA

✅ Unit + integration (backend 78, frontend 94, shared 22) and
Playwright E2E (8 specs: acceptance 3 nodes + disconnect, QR lifecycle,
invalid result, reconstruction ×2, skinned static pose, responsive,
malformed join). ⚪ Physical-device testing outstanding (no phones
available; simulated/independent browser contexts used and labelled).

### §18 GitHub integration

✅ Existing repo, meaningful commits, verified remote head after each
snapshot-push, no secrets. Local git history is not the source of truth
(snapshot-push workflow; VM has no push credentials).

### §19 Vercel deployment

✅ Project `qubro`, https://qubro.vercel.app live, routes verified 200.
❌/⚪ `www.qudronodes.vercel.app` cannot be attached: it is a
Vercel-assigned subdomain, not a user-owned domain — no DNS the user
controls can verify it. Reported, not faked; never used as QR origin.
hadiaymen.vercel.app never used ✅. Backend on Render (persistent
WebSocket host) ✅ created; ⚪ unhealthy pending `DATABASE_URL` (user
action). Vercel not Git-linked (pushes don't auto-deploy) 🟡 — deploys
are explicit and verified.

### §20 Final acceptance test (desktop + 3 smartphones)

✅ with 3 simulated nodes locally (E2E acceptance: upload → hidden →
CREATE → QR decode → 3 nodes → minimum-node gate → distribute →
mid-processing disconnect → requeue → complete → validate → reveal →
transform; distributed-vs-local diff 0 within 1e-5). ⚪ Physical
smartphones NOT TESTED. ⚪ Production run blocked on `DATABASE_URL`.

### §21 Final delivery / docs

✅ `README.md`, `ARCHITECTURE.md`, `DEPLOYMENT.md`, `.env.example`,
`REPORT*.md` series. 🟡 `.env.example`/`SESSION_SECRET` documentation
was inaccurate (unused secret; wrong Supabase guidance) — fixed in this
run (§9).

### §22 Non-negotiable rules

✅ No frontend-only delivery, no fake processing/nodes/QR, no dead
buttons (stop-computation wiring gap fixed in this run), no placeholder
backend responses, errors/TypeScript/build issues fixed not ignored, no
secrets pushed, no unverified deployment/domain claims, Stitch design
(the binding zip export) preserved, no arbitrary code execution, no
WebGPU assumption.

---

## 2. Spec v2 (audit → UI → backend → QR → GLB → reliability → … → delivery)

- Phase 1 audit ✅ (this document + prior reports).
- Phase 2 Stitch UI 🔀 zip-export design supersedes the dark-charcoal
  Stitch project; all 9 required pages exist (landing, dashboard, GLB
  workspace, QR pairing, connected devices, live computation, results,
  mobile node, settings) as routes/sections in the binding design ✅.
- Phase 3 backend ✅ (session management incl. start/stop computation —
  stop endpoint existed but was not wired in the UI; fixed §9;
  real-time comms ✅; database ✅).
- Phase 4 QR verification ✅ locally (decode-exact, LAN origin rules,
  consent, registration, dashboard update); ⚪ production + physical
  scan blocked/outstanding.
- Phase 5 GLB + distributed ✅ (preview step 🔀 superseded by v5).
- Phase 6 task coordination ✅ (allocation, availability, tracking,
  timeouts, reassignment, duplicate protection, validation, progress).
- Phase 7 mobile responsiveness ✅ (E2E overflow checks; join page
  mobile-first).
- Phase 8 security/error handling ✅ (see §1.14; CORS PATCH bug fixed).
- Phase 9 localhost testing ✅ (Tests A–D covered by suites + E2E).
- Phase 10 GitHub ✅. Phase 11 Vercel ✅. Phase 12 Render 🟡 service
  created/configured, ⚪ unhealthy pending `DATABASE_URL`.
- Phase 13 public QR verification ⚪ blocked on backend.
- Phase 14 QA/performance 🟡 bundle-size warning remains (routes are
  lazy-loaded; Three.js/recharts chunks are large).
- Phase 15 delivery report ✅ (`REPORT-V2.md`, this run's
  `REPORT-MASTER.md`).
- Tagline 🔀 "Your Network Is Your Supercomputer." (v2 itself) — live on
  landing. Charcoal palette 🔀 superseded by zip export.

## 3. Spec v3 (master engineering / debugging / E2E verification)

- Phase 1 repo audit ✅. Phase 2 QR system ✅ locally. Phase 3 mobile
  connection ✅ simulated / ⚪ physical. Phase 4 distributed verification
  ✅ (actual worker execution, validation). Phase 5 failure recovery ✅.
  Phase 6 localhost/LAN ✅ (LAN origin derivation + explicit config;
  VM LAN is not the user's home network). Phase 7 automated testing ✅.
  Phase 8 browser verification ✅ (Playwright). Phase 9 physical
  smartphone ⚪ NOT TESTED. Phase 10 UI/Stitch 🔀 zip export binding.
  Phase 11 GitHub ✅. Phase 12 deployment 🟡/⚪ as above. Phase 13
  acceptance ✅ simulated / ⚪ physical+production. Phase 14 report ✅
  (`REPORT-V3.md`).

## 4. Spec v4 (QR bug-fix)

✅ Root cause identified with evidence (production backend down →
no session/token → no QR; frontend now shows explicit states, never an
empty placeholder). Acceptance criteria all ✅ locally (session, token,
joining URL, QR generated + decoded exact, no localhost in LAN QR, join
page, token validation, registration, dashboard update, WebSocket,
heartbeat, disconnect, error handling, production build); ⚪ production
items blocked on `DATABASE_URL`; physical scan ⚪ NOT TESTED.

## 5. Spec v5 (QR-first workflow) — binding workflow

| Requirement | Status |
|---|---|
| Upload GLB, validate, filename/size/status, replace/remove, NO preview | ✅ (canvas-count asserted zero in E2E) |
| CREATE → real session + secure token + QR with actual joining URL | ✅ local / ⚪ prod |
| Mobile join: validate token, session info, consent, capabilities, register, real-time, heartbeat | ✅ |
| Dashboard: real devices, count, name, status, capability, browser, availability, minimum-met indication | ✅ |
| Configurable minimum nodes, gate before processing | ✅ default 1, UI 1–20, backend 409 gate |
| ~45 s preparation, real stages, honest countdown (early finish / overrun) | ✅ configurable 0–300 s; 8 named stages from real state |
| Node disconnect recovery during processing | ✅ requeue + redistribution |
| Top-to-bottom reveal (clipping plane, real geometry) | ✅ |
| Smooth transition to interactive 3D (orbit/zoom/pan, materials/textures preserved) | ✅ |
| Scale X/Y/Z + uniform, rotation XYZ (degrees), position XYZ; sliders + numeric + reset; immediate; Object3D transforms | ✅ |
| Genuine distributed vertex transformation in mobile Web Workers | ✅ |
| Geometry preservation (hierarchy/materials/textures/UVs/normals/indices) | ✅; skinned/morph baked static pose (v6) |
| Stages 1–5 UI in binding design | ✅ |
| Responsive desktop→smartphone; mobile node separate | ✅ |
| TEST 1–13 | ✅ all pass (E2E + unit mapping in `REPORT-V5.md`) |

## 6. Skinned/animated GLB fix (v6, user file `sas__cs2_agent_model_blue.glb`)

✅ Published and live (GitHub `1a5e16c5`, Vercel
`dpl_7iJ1HzwfPdhr412671yNtky9G2gQ`). Static-pose baking, notices vs
blockers, CREATE enabled. Animations genuinely not played; morphs bake
at default weights; instanced/non-triangle/Draco/meshopt still block.

## 7. Master restoration prompt (18 Dec 2026)

| Section | Status |
|---|---|
| §1 Read spec, inspect, checklist | ✅ this document |
| §2 Restore identity/workflow | ✅ workflow intact; tagline 🔀 v2 wins |
| §3 Strict Stitch UI (dark/liquid glass) | 🔀 zip-export light design is the user's later binding Stitch design; not restyled |
| §4 Complete frontend | ✅ all areas functional, real data, no fake stats |
| §5 GLB processing | ✅ (preview 🔀 v5) |
| §6 QR + mobile node | ✅ local / ⚪ prod + physical |
| §7 Distributed engine modules | ✅ (Network Monitor 🟡; WASM/WebGPU 🟡 detection; WebRTC ❌) |
| §8 Backend/database | ✅ (auth = tokens 🟡; migrations ✅; secrets never exposed ✅) |
| §9 Error detection + repair | ✅ this run (§9 below) |
| §10 E2E testing | ✅ simulated 3 nodes + disconnect + diff; ⚪ physical |
| §11 GitHub preserve repo | ✅ |
| §12 Vercel + backend deployment | ✅ frontend; ⚪ backend `DATABASE_URL`; ❌ qudronodes domain (not user-owned) |
| §13 Strict rules | ✅ within binding constraints |
| §14 Execution order | ✅ followed |
| §15 Final acceptance | 🟡 everything achievable done; production session/QR + physical phones remain blocked/outstanding for named external reasons |

## 8. Spec conflicts — which instruction wins and why

1. **UI theme:** master prompt/original spec dark liquid-glass vs user's
   Stitch zip export (light zinc). **Zip export wins** — it is the
   user's own later design, explicitly integrated 17 Dec as binding.
2. **Tagline:** "Democratizing Compute via the Browser" (original) vs
   "Your Network Is Your Supercomputer." (v2). **v2 wins** — later user
   spec.
3. **3D preview after upload:** original/master prompt vs v5
   QR-first (no preview). **v5 wins** — later, and re-pasted by the user
   18 Dec 12:36 IST confirming it.
4. **Skinned meshes:** original "avoid corrupting / detect and report"
   vs v6 static-pose baking. **v6 wins** — user file must process;
   baking is faithful and reported via notices.
5. **Domain:** `www.qudronodes.vercel.app` requested vs reality (Vercel
   subdomain, not user-owned). **Reality wins** — reported, not faked.
6. **WebGPU/WebRTC/WASM:** master prompt "implement" vs original spec
   "when supported / where suitable / WebSockets may be used initially"
   + honest-labelling rule. **Detection-only + honest labels** for
   WebGPU/WASM; WebRTC not implemented. No fake capability claims.

## 9. Gaps found in this audit and disposition

| # | Gap | Severity | Disposition |
|---|---|---|---|
| 1 | CORS `methods` omitted `PATCH` → browser workflow-config updates blocked by preflight (verified live against local backend) | High (breaks v5 config in production) | **Fixed** + regression test |
| 2 | Backend stop-computation endpoint existed/tested but no UI control (only full revoke) | Medium | **Fixed**: Stage 3 "Stop computation" wired to `POST /sessions/:id/stop` |
| 3 | Durable results endpoint unused; host reconstruction depended solely on socket-delivered results (missed events/reload could stall reconstruction) | Medium | **Fixed**: SessionPage merges `GET /sessions/:id/results` into store |
| 4 | Ended/expired sessions, tasks, results, activity rows never pruned (unbounded DB growth) | Medium | **Fixed**: retention sweep (default 24 h, `SESSION_RETENTION_HOURS`) + test |
| 5 | Resource-mode change applied to next session only | Low | **Fixed**: host can apply mode to live session via workflow PATCH (scheduler reads it at dispatch) + tests + copy |
| 6 | `lucide-react` + `motion` installed but unused | Low | **Fixed**: removed from dependencies |
| 7 | `SESSION_SECRET` documented as signing secret but unused; `.env.example` Supabase guidance wrong | Low | **Fixed**: removed unused config, corrected docs |
| 8 | Join token shared secret / fingerprint spoofing (no per-node secret) | Medium | **Not fixed this run** — results validation contains impact; documented as future hardening |
| 9 | WebGPU/WASM execution, WebRTC, GLB writer, object storage, user accounts, host model reload persistence, bundle size | Various | **Not implemented** — documented honestly (§1); UI never claims them |
| 10 | Production backend down (`DATABASE_URL`), physical-phone test, qudronodes domain | Blockers | **External** — user action / not possible; reported plainly |

## 10. Remaining blockers (exact)

1. **Production `DATABASE_URL`** — user is fixing the Supabase URI
   themselves (free path). Until Render `qubro-backend` has a working
   URI, production sessions/QR/nodes cannot work. Frontend shows honest
   unreachable states.
2. **Physical smartphone pairing** — requires the user's phones after
   the backend is healthy (or a local run on their computer/home LAN).
3. **`www.qudronodes.vercel.app`** — not attachable (not user-owned);
   `qubro.vercel.app` is the production hostname.
