# QUBRO v2 — Delivery Report

Date: 17 December 2026 (Asia/Kolkata)

Tagline: **Your Network Is Your Supercomputer.**

Status labels used below are exactly: **VERIFIED**, **IMPLEMENTED**,
**PARTIALLY WORKING**, **NOT IMPLEMENTED**, and **BLOCKED**. “VERIFIED” is
used only where this run produced direct test, HTTP, deployment, or live
service evidence.

## 1. Project status

- **PARTIALLY WORKING — QUBRO v2 overall.** The complete application was
  audited, repaired, tested locally end to end, pushed to GitHub, and the
  frontend was deployed to production. The production backend remains
  blocked by one missing Render environment variable, `DATABASE_URL`, so a
  real production session/QR/node workflow cannot yet be completed.
- **VERIFIED — Existing architecture preserved.** React 19 + TypeScript +
  Vite + Tailwind/shadcn-Radix frontend; Node + Express + Socket.IO +
  Prisma/PostgreSQL backend; shared TypeScript computation package; Three.js
  GLB preview; Web Worker mobile executor.
- **VERIFIED — Binding Stitch UI retained.** No redesign was performed. The
  nine-screen Stitch project `5004728373382669745` remains the design
  authority, including the mobile computing-node screen.
- **VERIFIED — Exact v2 palette present.** `#252525`, `#303030`, `#383838`,
  `#454545`, `#F0F0F0`, `#D5D5D5`, `#F5F5F5`, `#B8B8B8`, and `#858585` are
  pinned by a regression test. No palette mismatch requiring a redesign was
  found; `#686868` inactive and `#EEEEEE` active states come from the binding
  Stitch design itself. The only gradient found is a monochrome chart fill.
- **VERIFIED — New tagline deployed.** “Your Network Is Your
  Supercomputer.” appears in the landing UI, HTML title/meta, README files,
  and package metadata. The old tagline is absent from the production HTML
  and main JS bundle.

### Audit repairs completed

Frontend:

- **VERIFIED — Production origin safety.** Production QR codes no longer
  fall back to localhost. They use `VITE_FRONTEND_URL` when set, otherwise
  the opened public origin, otherwise `https://qubro.vercel.app`.
  Production API/WebSocket defaults use the Render origin; localhost/LAN is
  honoured only in development builds.
- **VERIFIED — Session state cleanup.** Ending or replacing a session clears
  tokens, nodes, tasks, payloads, results, and reconstructed output.
- **VERIFIED — No blank/dead routes.** Unknown routes render an in-shell
  not-found page with working exits; invalid session tabs fall back safely;
  session navigation without an active session explains that a session must
  be started first.
- **VERIFIED — Mobile-node hardening.** Web Worker support is checked before
  registration; failed local setup rolls registration back; visibility,
  page-hide, and bfcache resume paths are handled; connection state reflects
  the real socket; disconnect is double-tap guarded; duplicate task
  assignment replay does not execute twice.
- **VERIFIED — Honest distribution controls.** Distribution requires an
  online node and batches using the resource mode captured when the session
  was created, so a later settings change cannot exceed the session cap.
- **VERIFIED — Copy and GLB honesty.** Clipboard failure is reported rather
  than shown as success; the fake fixed parse-progress bar was removed;
  only binary `.glb` is accepted where `.gltf` cannot pass validation;
  replaced model object URLs are revoked.
- **IMPLEMENTED — Running-state acknowledgement.** A mobile node now emits
  `task:claim` immediately on assignment. The backend replies with the
  distinct `task:claimed` event, records Running (`processing` enum) and
  `startedAt`, and measures duration from actual start.

Backend/shared:

- **VERIFIED — Concurrent duplicate joins.** Multiple simultaneous joins
  from one device create one node without HTTP 500s; distinct devices can
  join the same session.
- **VERIFIED — Terminated/expired sessions rejected.** Joining a terminated
  or swept-expired session returns HTTP 410; expiry fails unfinished tasks
  and marks nodes offline.
- **VERIFIED — Restart/overdue recovery.** The sweeper requeues overdue
  assigned tasks as a backstop; late requeue cannot resurrect a completed
  task.
- **VERIFIED — Task/result integrity.** Input length must match
  `vertexCount`; concurrent duplicate results produce exactly one success
  and conflicts for the rest; invalid/tampered results are rejected and
  reassigned; fractional/NaN/Infinity computation values are rejected.
- **VERIFIED — Stop and durable results.** `POST /api/sessions/:id/stop`
  cancels unfinished work while keeping the session live and is host-only.
  `GET /api/sessions/:id/results` returns validated results after
  completion, including after the producing node is removed.
- **VERIFIED — Migration `20261217210000_audit_hardening`.** Adds
  `tasks.assignedAt`, `tasks.startedAt`, nullable
  `task_results.nodeId` with `ON DELETE SET NULL`, and a node
  status/heartbeat index. Applied successfully to the local database.
- **VERIFIED — HTTP/security hardening.** Oversized JSON returns 413,
  malformed JSON returns 400 JSON, security headers are present,
  token-bearing responses use `no-store`, session creation has a stricter
  per-IP rate limit, foreign browser socket origins are rejected, malformed
  socket results are client errors, and self-reported latency is clamped
  before scheduler scoring.
- **VERIFIED — Disconnect race fixed.** Marking a deleted node offline no
  longer throws Prisma P2025 during socket disconnect handling.
- **IMPLEMENTED — Spec task-state names.** API persistence remains backward
  compatible (`processing`, `requeued`), while shared labels expose the v2
  names Running and Reassigned alongside Pending, Assigned, Completed, and
  Failed.

## 2. Local testing

- **VERIFIED — Local services actually ran.** PostgreSQL 16, backend on
  port 4000, and Vite frontend on port 5173 were started together.
  `GET http://localhost:4000/api/health` returned
  `{"status":"ok","db":"ok",...}`. `/`, `/dashboard`,
  `/dashboard/model`, `/settings`, `/join/invalid-token`, and an unknown
  route all returned HTTP 200 from the SPA server; the title contained the
  new tagline.
- **VERIFIED — Shared package:** 22/22 checks passed, including finite-value,
  fractional-size, checksum, batching, transform, and validation cases.
- **VERIFIED — Backend:** 4 test files, **59/59 tests passed** against real
  PostgreSQL, including 17 new audit-hardening tests.
- **VERIFIED — Frontend:** 8 test files, **45/45 tests passed**, including
  palette, production-origin, QR, route, store, GLB, worker, and
  reconstruction-race tests.
- **VERIFIED — Production builds:** shared, backend, and frontend builds all
  passed. The frontend Vite build transformed 1,445 modules; the only
  warning was the pre-existing large Three.js/chart chunk warning.
- **VERIFIED — Playwright E2E:** **4/4 passed** in 2.3 minutes against the
  real local frontend, backend, and database.
  - Acceptance: 72,000-vertex / 24,000-triangle GLB uploaded; QR decoded and
    matched the join URL; three simulated mobile nodes consented and
    registered; host showed 3 devices; 9 tasks were distributed across 3
    distinct nodes; node 3 was closed mid-processing; 1 unfinished task was
    reassigned; final state was 9/9 completed; distributed-vs-local max
    diff was **0**, within the `1e-5` tolerance.
  - Invalid-result test: tampered data with a matching checksum was
    rejected, the task was reassigned, and the honest result matched local
    execution with max diff **0**.
  - Reconstruction tests: demo GLB and multi-mesh GLB both displayed max
    diff **0**.
- **PARTIALLY WORKING — Physical mobile testing.** Browser mobile contexts
  verified consent, registration, execution, disconnect, and reassignment.
  A physical phone, real camera scan, hardware background suspension, and
  thermals were not available from the VM and remain pending.

## 3. GitHub status

- **VERIFIED — Repository:** https://github.com/hadiaymen/Qubro
- **VERIFIED — Implementation commit:**
  `aca943ee67855f06a9424c52e3e15b4f0fd6b45f`
  (“Complete Qubro distributed computing implementation and deployment”)
  on `main`, containing 119 selected text files.
- **VERIFIED — No force-push.** The previous head
  `628005fb8d3d63a01182aa7c62fd592582e771ca` was checked immediately before
  the snapshot push, and the new commit was read back from GitHub.
- **VERIFIED — Secret scan.** Selected files contained no `.env`, private
  key, GitHub token, or OpenAI-style key pattern. Only `.env.example`
  placeholder files were included.
- **IMPLEMENTED — This report and the final deployment-status update** are
  published in a follow-up snapshot commit after the implementation commit;
  its hash is recorded in the adjacent snapshot-sync record and the final
  delivery message because a commit cannot contain its own hash.

## 4. Vercel status

- **VERIFIED — Production frontend:** https://qubro.vercel.app
- **VERIFIED — Deployment:** `dpl_2u61pjdRDdMhJXGqcG4K6syRfFSt`, state
  **READY**, target production, built from GitHub commit `aca943ee…`.
  Aliases include `qubro.vercel.app`, `qubro-hadi-aymen.vercel.app`, and
  `qubro-git-main-hadi-aymen.vercel.app`.
- **VERIFIED — Public routes:** `/`, `/dashboard`, `/dashboard/model`,
  `/settings`, `/join/test123`, and an unknown route returned HTTP 200.
- **VERIFIED — Public bundle:** new tagline present; old tagline absent;
  Render backend hostname present; `task:claimed` present; palette token
  `#252525` present in JS/CSS.
- **PARTIALLY WORKING — Public API/WebSocket journey.** The frontend is
  configured for `https://qubro-backend.onrender.com`, but the backend is
  blocked as described below, so production session creation and WebSocket
  task flow could not be verified live.
- **PARTIALLY WORKING — Public mobile render.** Mobile layouts and node
  journeys were verified locally with browser contexts, and production
  routes/assets return correctly. A public-site mobile browser render from
  this VM was blocked by its network tunnel, and physical-phone rendering
  remains pending.
- **PARTIALLY WORKING — Persistent Git integration.** Vercel accepted an
  explicit Git-source production deployment, but the project is still not
  persistently Git-linked for automatic deploys on every push.

## 5. Render status

- **BLOCKED — Production backend health.** Service `qubro-backend`
  (`srv-dchv2uqvcj2c73db8eg0`) still lacks `DATABASE_URL`.
- **VERIFIED — Latest deploy attempted:** `dep-dchvpgou01pc73cf2s3g`, built
  from commit `aca943ee…`, ended `update_failed`.
- **VERIFIED — Health endpoint not answering:** production health checks
  timed out after 75 seconds at the start of v2 and after 90 seconds after
  the v2 deploy attempt, with zero bytes received.
- **BLOCKED — Production database/migrations/CORS/WebSocket/session/task
  verification.** These cannot pass until the service can start with a
  database connection. The same code and migration are verified locally.
- **User action required:** Supabase dashboard → Settings → Database → copy
  the Session-pooler connection URI, replace `[YOUR-PASSWORD]`, then Render
  → `qubro-backend` → Environment → add `DATABASE_URL` → Save. Render will
  redeploy, run `prisma migrate deploy`, and then
  `https://qubro-backend.onrender.com/api/health` should return DB ok
  (allow about 50 seconds for free-tier wake).

## 6. QR status

- **VERIFIED — Local dynamic QR.** The acceptance test decoded the rendered
  QR and matched it to the real session join URL containing the session ID
  and temporary join token.
- **VERIFIED — Multi-device local joining.** Three distinct simulated nodes
  joined one session and appeared on the host dashboard in real time.
- **VERIFIED — Invalid/expired/terminated handling locally.** Backend tests
  cover terminated and expired joins returning HTTP 410; duplicate device
  joins are idempotent; distinct devices are allowed.
- **IMPLEMENTED — Production QR origin logic.** Production builds cannot
  select localhost for the QR origin and default to the public QUBRO origin.
- **BLOCKED — Production QR end-to-end.** A real production session cannot
  be created until Render has `DATABASE_URL`; therefore a production QR
  scan/join cannot honestly be marked verified yet.
- **PARTIALLY WORKING — Physical scan.** No physical phone was available;
  camera scanning on hardware remains pending.

## 7. UI status

- **VERIFIED — Screens present:** landing, dashboard, GLB workspace, QR
  pairing, connected devices/node management, live computation, results,
  settings, and mobile computing node.
- **VERIFIED — No dummy production data found in the audit.** Displayed
  counts and states come from REST/socket/store state or honest empty
  states; no `href="#"`, no-op primary handlers, fake statistics, hardcoded
  session, or dummy QR remained.
- **VERIFIED — Design tokens/tagline.** Exact v2 palette and new tagline are
  implemented and regression-tested; no colorful redesign or unrelated
  gradient was introduced.
- **IMPLEMENTED — Mobile design continuity.** The join/node experience uses
  the same industrial panel system and includes consent, capability display,
  connection state, current-task state, completed/vertex counts, and explicit
  disconnect.
- **PARTIALLY WORKING — Host reload recovery.** Model and host-token state
  are tab-scoped; reloading loses the in-memory model, while a fresh-tab
  session URL shows an honest token-missing state.

## 8. Remaining issues

- **BLOCKED — Render `DATABASE_URL`.** This is the only production blocker
  and requires the user action in §5.
- **PARTIALLY WORKING — Physical-phone acceptance.** Real QR scan, mobile
  browser backgrounding, thermals, and device capability variation still
  need an on-device test after the backend is unblocked.
- **PARTIALLY WORKING — WebGPU.** Capability detection/probe exists; the
  verified executor is the CPU Web Worker. WebGPU execution is not claimed.
- **NOT IMPLEMENTED — WebRTC data path.** Socket.IO is the real data path;
  WebRTC remains architecture-only.
- **NOT IMPLEMENTED — GLB writer.** Results can be inspected/compared and
  transformed vertices downloaded as `.bin`; QUBRO does not yet write a new
  `.glb`.
- **PARTIALLY WORKING — Result storage.** Validated result payloads are
  stored as base64 text in PostgreSQL for v2; object storage is a later
  scaling step.
- **PARTIALLY WORKING — Resource-mode changes.** A mode change applies to
  the next new session; there is no mid-session resource-mode update
  endpoint.
- **PARTIALLY WORKING — Node counters.** Mobile completed/vertex counters
  increment when a result is emitted, not when the server acknowledgement
  returns.
- **PARTIALLY WORKING — Free-tier behaviour.** Render free tier sleeps and
  cold starts can delay the first production request after `DATABASE_URL`
  is set.
- **PARTIALLY WORKING — Bundle size.** Three.js/chart chunks trigger Vite's
  large-chunk warning; the build succeeds, but further code-splitting would
  improve first load.
- **PARTIALLY WORKING — Backend stop/results UI wiring.** The backend
  stop-computation and durable-results endpoints are implemented and tested,
  but the current frontend still uses full session revocation for its stop
  control and socket-delivered results for reconstruction.
- **PARTIALLY WORKING — Join-token model.** The QR join token is a shared
  session secret; anyone holding it could spoof an existing device
  fingerprint. A per-node secret would be a future API hardening step.
- **PARTIALLY WORKING — Operational scaling.** List endpoints are
  unpaginated, the activity log grows unbounded, CORS allows one exact
  production origin, and transient socket disconnects requeue immediately
  without a grace period (duplicate results are rejected).
