# QUBRO — Master Engineering, Debugging and End-to-End Verification Report

**Date:** 17 December 2026  
**Specifications:** `SPEC-V3.md` and `SPEC-V4-QR-BUGFIX.md`  
**Overall result:** Local QR pairing and distributed computing are verified end
to end. Production QR pairing remains **BLOCKED** because the Render backend
cannot start without its production `DATABASE_URL`. No physical smartphone
was available in this environment, so physical camera scanning is
**NOT TESTED**, not claimed as passed.

## QR bug-fix summary

### Exact root cause

The production QR code did not appear because session creation could not
complete: the Render backend was unavailable, so it could not create a
session or issue the secure join token from which the QR URL is built. The
frontend correctly refuses to invent a QR code without that real token.

Evidence:

- `GET https://qubro-backend.onrender.com/api/health` timed out after
  75.42 seconds with no response during this verification run.
- Render service `qubro-backend` (`srv-dchv2uqvcj2c73db8eg0`) has only two
  recorded deploys, both `update_failed`; the latest was
  `dep-dchvpgou01pc73cf2s3g` from commit
  `aca943ee67855f06a9424c52e3e15b4f0fd6b45f`.
- The Render start command runs `prisma migrate deploy` before starting the
  server, and the backend configuration requires `DATABASE_URL`.
- The production frontend itself loads, but a real session/token cannot be
  obtained while the backend is down.
- Against the real local backend and PostgreSQL database, session creation,
  QR generation, programmatic QR decoding, mobile registration, dashboard
  update, task execution, result validation, reconstruction, and disconnect
  all passed. This isolates the production failure to backend availability
  and its missing database configuration, not to the QR library or QR
  component.

The QR path was also hardened so this failure is explicit rather than an
empty placeholder: the panel distinguishes no session, creating, backend or
configuration error, expired session, unavailable QR origin, and success.
It shows the session ID, exact connection URL, connection status, expiry
countdown, connected-device count, Copy Link, New Session, and End Session
where applicable.

### Dependencies added or repaired

- No QR library replacement or new QR dependency was needed.
- Existing frontend QR generation uses `qrcode` `^1.5.4` with
  `@types/qrcode` `^1.5.5`.
- Existing test-only QR decoding uses `jsqr` and `pngjs`.
- QR images use medium error correction, a four-module quiet zone, and a
  224–256 px display size depending on panel context.

### Backend changes in the v3 verification work

- Added environment-aware network information and join-URL construction in
  `backend/src/utils/network.ts`.
- Production QR URLs use explicitly configured public origins; forwarded
  host headers are not trusted for QR construction.
- Development QR URLs use explicit LAN configuration or a detected RFC1918
  IPv4 address and never encode `localhost`, `127.0.0.1`, or `0.0.0.0` for
  a phone.
- Added `GET /api/network-info` and included the validated `joinUrl` and
  network information in the create-session response.
- Session join tokens remain 256-bit cryptographically random values; only
  SHA-256 hashes are stored, comparisons are constant-time, and sessions
  expire after the configured TTL (120 minutes by default).
- A registered node is not counted online until its authenticated Socket.IO
  connection and initial heartbeat are established.
- Heartbeat timeout, socket disconnect, worker failure, invalid results,
  acknowledgement/result timeout, and node removal requeue unfinished work
  subject to the retry policy.
- LAN browser origins are allowed only in development/test configuration;
  production uses exact configured origins and `ALLOW_LAN_ORIGINS=false` in
  the Render blueprint.

### Frontend changes in the v3 verification work

- Added the shared `QrPanel` component with explicit no-session, creating,
  error/retry, expired, QR-origin-unavailable, waiting, and connected
  states. It never leaves an empty or fake QR placeholder indefinitely.
- Hardened `SessionQr` to reject empty, malformed, non-HTTP(S), loopback,
  unspecified-host, and tokenless joining URLs; stale QR state is cleared
  when the URL changes.
- Hardened frontend origin resolution so production cannot fall back to a
  localhost QR/API/WebSocket origin, while a phone opening the LAN frontend
  derives the backend on the same LAN host unless explicitly configured.
- Hardened the API client to parse backend errors, reject malformed
  create-session responses without a token, validate the backend join URL
  against the exact session ID and token, and time out a hanging backend
  with a meaningful error.
- Preserved the light zinc zip-export UI exactly; no redesign was made in
  this continuation. The only continuation code change was to the E2E test
  locators described below.

### Continuation test-selector fixes

The previous E2E run was 6/7. The QR lifecycle test first failed because
`/Awaiting approval/` matched two visible elements under Playwright strict
mode. The locator was narrowed with `.first()`.

The rerun then exposed a second test-selector mismatch: the application
correctly displayed the singular text “1 device online” and “1 Device”,
while the test searched for “1 devices online” or “1 Devices”. The test was
corrected to accept the application's correct singular wording. These were
test-selector fixes, not product changes. The full E2E suite was then rerun
and passed 7/7.

## 1. Repository

- **Repository:** https://github.com/hadiaymen/Qubro
- **Branch:** `main`
- **Previous verified head:** `f648009faaa024feab73085ab4d3828cb90c0d8c`
- **Implementation commit:**
  `bd9e8c12032248b27ab4cc95c086f64978ff7c7e`
  (“fix: verify QR pairing and distributed computing end to end”)
- **Push method:** GitHub connector snapshot push; no force-push.
- **Snapshot submitted:** 127 selected UTF-8 files, 1,284,502 bytes.
- **Changed relative to previous head:** 57 modified files and 7 added files;
  63 selected files were already identical to the previous head.
- **Secret scan:** no private-key, GitHub-token, OpenAI-key, AWS-key, or
  real PostgreSQL credential pattern was found in the selected snapshot.
  Only `.env.example` placeholder files were selected; `backend/.env` was
  excluded by `.gitignore`.
- The full modified/added file list is in the appendix.

## 2. Frontend

- **Framework:** React 19, TypeScript, Vite, Tailwind CSS, shadcn/Radix,
  Motion, Three.js/React Three Fiber/Drei, Zustand, TanStack Query,
  Recharts, Socket.IO client, and `qrcode`.
- **UI implementation:** The uploaded light zinc zip-export design remains
  the binding UI across landing, dashboard, GLB workspace, session pairing,
  nodes, live computation, results, settings, and mobile join routes.
- **Build status:** PASS. TypeScript typecheck, the repository lint scripts
  (TypeScript checks), and production builds passed for shared, backend,
  and frontend workspaces. Vite emitted a large-chunk warning for the
  Three.js/chart bundles; it did not fail the build.
- **Browser verification:** PASS locally through Playwright. Responsive
  routes had no horizontal overflow at 320, 390, 768, and 1440 px widths.
  Acceptance and QR flows asserted no unexpected console, page, request, or
  HTTP errors in the monitored host/node browsers.
- **Production frontend:** https://qubro.vercel.app loads the QUBRO landing
  page with “Your Network Is Your Supercomputer.” After the continuation
  deployment, `/`, `/dashboard`, `/dashboard/model`, `/settings`, and
  `/join/test123` each returned HTTP 200 with the QUBRO title. The malformed
  join-link route shows “This join link is malformed. Ask the host for a
  fresh QR code.”

## 3. Backend

- **Architecture:** Node.js, TypeScript, Express, Socket.IO, Prisma, and
  PostgreSQL. The shared workspace contains deterministic vertex-transform,
  batching, checksum, and result-validation logic.
- **Local API status:** PASS against the real local backend and PostgreSQL.
  Verified routes include:
  - `GET /api/health`
  - `GET /api/network-info`
  - `POST /api/sessions`
  - `GET /api/sessions/:id`
  - `POST /api/sessions/:id/join`
  - `DELETE /api/sessions/:id`
  - `POST /api/sessions/:id/stop`
  - `GET /api/sessions/:id/nodes`
  - `GET /api/sessions/:id/tasks`
  - `GET /api/sessions/:id/results`
  - `POST /api/tasks`
  - `POST /api/tasks/:id/claim`
  - `POST /api/tasks/:id/result`
  - `POST /api/nodes/:id/heartbeat`
  - `DELETE /api/nodes/:id`
- **Local WebSocket status:** PASS. Authenticated node sockets, initial and
  periodic heartbeats, task assignment/claim/result/failure events, host
  notifications, disconnect detection, and requeueing were exercised.
- **Local database status:** PASS. Backend integration tests and Playwright
  E2E ran against real PostgreSQL; Prisma models cover users, sessions,
  nodes, tasks, task results, and activity logs.
- **Production backend status:** BLOCKED. The Render service cannot become
  healthy until `DATABASE_URL` is set, as described above.

## 4. QR CONNECTION

- **QR generation status:** PASS locally; BLOCKED in production by backend
  availability. The QR is generated dynamically only after a real session
  and join token exist.
- **Actual local test joining URL pattern:**
  `http://192.168.1.100:5173/join/<sessionId>.<joinToken>`
- **Actual production joining URL pattern:**
  `https://qubro.vercel.app/join/<sessionId>.<joinToken>`
- **QR decoding result:** PASS. Playwright read the rendered QR image,
  decoded it with `jsQR`, and verified byte-for-byte equality with the exact
  LAN joining URL shown by the host. The acceptance flow did the same before
  connecting three simulated mobile nodes.
- **Token validation status:** PASS locally. Valid tokens join; wrong,
  malformed, expired, and terminated-session tokens are rejected. Expired
  and terminated joins return HTTP 410 where applicable.
- **Session expiration status:** PASS locally. Sessions carry an expiry,
  the QR panel shows a countdown and disables an expired QR state, and
  expired sessions cannot accept devices.
- **LAN connectivity status:** PASS for URL construction and browser
  automation; NOT TESTED with a physical phone on the user's home network.
  The E2E configuration explicitly used `192.168.1.100` to prove the QR did
  not encode localhost. This VM's own address is not an RFC1918 home-LAN
  address and is not reachable from the user's phone.
- **Production connectivity status:** BLOCKED. The frontend is public, but
  no production session or QR can be created until the Render backend is
  healthy.
- **Copy Link:** PASS locally. The clipboard contents exactly matched the
  decoded QR joining URL.

## 5. MOBILE

- **Device registration status:** PASS with simulated mobile browser
  contexts. The join page validates the token, displays session/device and
  capability information, requires explicit participation approval, and
  registers the node.
- **Real-time connection status:** PASS locally. Registration alone does not
  mark a node online; authenticated Socket.IO connection plus heartbeat is
  required. The host dashboard/API updated when the node came online and
  again after graceful disconnect.
- **Device capability detection:** PASS for browser-reported values.
  Web Worker, WebAssembly, WebGPU detection, hardware concurrency when
  available, memory/battery/network information where the browser exposes
  it, and unknown values are handled without inventing specifications.
  WebGPU is detection-only; verified execution uses CPU Web Workers.
- **Task execution status:** PASS in simulated mobile contexts. Nodes
  received real vertex batches, executed them in Web Workers, and returned
  results through the real communication path.
- **Result submission status:** PASS. Honest results were validated and
  accepted; a tampered result with a matching checksum was rejected and the
  task was requeued to another node.
- **Physical smartphone status:** NOT TESTED. No physical phone or camera
  was available, and an emulator was not treated as physical verification.

## 6. DISTRIBUTED COMPUTING

- **Operation:** Distributed vertex transformation of extracted GLB vertex
  positions using the same deterministic shared transform locally and on
  nodes.
- **Task generation:** PASS. A 72,000-vertex, 24,000-triangle GLB produced
  nine independent batches/tasks in the acceptance run.
- **Task assignment:** PASS. Three simulated nodes were connected and work
  was in flight across three distinct nodes.
- **Worker execution:** PASS. Mobile browser contexts executed assigned
  batches in Web Workers.
- **Result collection:** PASS. Results returned through the backend and
  were recorded for reconstruction.
- **Validation:** PASS. Validation covers task/session/node ownership,
  output length, checksum, numerical spot-checking, duplicate handling,
  NaN/Infinity rejection, and corrupt/short input rejection.
- **Failure redistribution:** PASS. In the acceptance run, node 3 was
  closed mid-processing without a graceful leave; its unfinished task was
  requeued with retry count 1 and completed by a remaining node. Final API
  state was 9/9 tasks completed, one via reassignment.
- **Final output validation:** PASS. Distributed-versus-local maximum
  absolute difference was `0`, within the defined `1e-5` tolerance. Demo
  and multi-mesh reconstruction scenarios also displayed max diff `0`.
- **Downloadable output:** Transformed vertices are downloadable as a
  `.f32.bin` file. A rewritten GLB writer is not implemented.

## 7. TESTING

Automated results from this continuation:

- Shared checks: **22/22 PASS**.
- Backend Vitest: **66/66 PASS** across 5 files against real PostgreSQL.
- Frontend Vitest: **56/56 PASS** across 9 files.
- Playwright E2E: **7/7 PASS** after the two test-selector corrections.
- Typecheck: **PASS** for frontend, backend, and shared workspaces.
- Lint scripts: **PASS**; these scripts currently run TypeScript checks.
- Production builds: **PASS** for frontend, backend, and shared workspaces.

| Test | Result | Evidence |
|---|---|---|
| Frontend startup | PASS | Vite served the real frontend for Playwright; production frontend also loads at `https://qubro.vercel.app`. |
| Backend startup | PASS | Local Express/Socket.IO backend started on port 4000 for backend tests and E2E. Production startup is separately BLOCKED below. |
| Database connection | PASS | Local backend tests and E2E used real PostgreSQL through Prisma. Production database connection is BLOCKED by missing Render `DATABASE_URL`. |
| QR generation | PASS | Local session creation rendered a dynamic QR in the host UI; production generation is BLOCKED because no production session/token can be issued. |
| QR URL validation | PASS | Rendered QR was decoded with `jsQR` and exactly matched `http://192.168.1.100:5173/join/<sessionId>.<joinToken>`; no localhost was encoded. |
| Mobile page access | PASS | Simulated mobile browser opened the join path, showed Awaiting approval, consented, registered, and showed Connected/heartbeat. |
| Real smartphone pairing | NOT TESTED | No physical smartphone/camera was available; VM LAN is not the user's home network. |
| Multiple device pairing | PASS | Three simulated mobile nodes joined one session; host/API showed three online devices. Physical multi-phone pairing remains NOT TESTED. |
| WebSocket communication | PASS | Authenticated sockets, heartbeat-gated online status, task events, disconnect detection, and host updates were exercised locally. |
| Task execution | PASS | Nine vertex batches were distributed to simulated nodes and executed in Web Workers. |
| Result submission | PASS | Honest results were accepted; tampered result was rejected and requeued. |
| Failure recovery | PASS | Mid-processing browser closure requeued one unfinished task; remaining nodes completed 9/9. Invalid-result and worker-failure paths are also covered. |
| Final output validation | PASS | Distributed-vs-local max diff was `0` within `1e-5` in acceptance, demo, and multi-mesh reconstruction. |
| Production deployment | BLOCKED | Frontend deployment is verified in section 8, but the complete production application cannot create sessions until Render `DATABASE_URL` is set and the backend becomes healthy. |

## 8. DEPLOYMENT

- **Local frontend URL:** `http://localhost:5173` for desktop automation.
- **Local backend URL:** `http://localhost:4000`.
- **Configured E2E LAN frontend URL:** `http://192.168.1.100:5173`.
- **Configured E2E LAN backend URL:** `http://192.168.1.100:4000`.
- **LAN note:** `192.168.1.100` was explicit test configuration used to
  prove phone-reachable URL construction. It is not claimed to be this VM's
  reachable home-LAN address. On the user's computer, use that computer's
  real RFC1918 LAN IPv4 address or set `LAN_FRONTEND_URL`,
  `LAN_BACKEND_URL`, `VITE_LAN_FRONTEND_URL`, and
  `VITE_LAN_BACKEND_URL` consistently; keep phone and computer on the same
  network and allow the frontend/backend ports through the firewall.
- **Production frontend URL:** https://qubro.vercel.app
- **Production backend URL:** https://qubro-backend.onrender.com
- **Vercel project:** `qubro`
  (`prj_hdQa8toS3PSoXZvagtwoIbcBb0Os`).
- **Previous production deployment:**
  `dpl_AR6pYHNi8VB3mg5SDrrYmvcvk67b`, READY, from
  `f648009faaa024feab73085ab4d3828cb90c0d8c`.
- **Continuation deployment:** `dpl_EbAfQQTEjzimQr6Zbi5gydVuVLHs`, READY,
  production target, created from implementation commit
  `bd9e8c12032248b27ab4cc95c086f64978ff7c7e` and aliased to
  `qubro.vercel.app`, `qubro-hadi-aymen.vercel.app`, and
  `qubro-git-main-hadi-aymen.vercel.app`. Its deployment URL is
  `https://qubro-btz33zcun-hadi-aymen.vercel.app`. After aliasing, `/`,
  `/dashboard`, `/dashboard/model`, `/settings`, and `/join/test123` on
  `https://qubro.vercel.app` each returned HTTP 200.
- **Render service:** `qubro-backend`
  (`srv-dchv2uqvcj2c73db8eg0`), free Node web service in Singapore.
- **Render deployment status:** BLOCKED / `update_failed` until
  `DATABASE_URL` is configured.
- **Domain verification:** `qubro.vercel.app` is attached to the Vercel
  project. `www.qudronodes.vercel.app` is not listed among the project's
  domains and is not claimed active or used in QR codes.

### Exact remaining production step

1. In Supabase, open **Settings → Database** and copy the Session-pooler
   PostgreSQL connection URI, replacing `[YOUR-PASSWORD]` with the database
   password.
2. In Render, open **`qubro-backend` → Environment**, add that value as
   `DATABASE_URL`, and save. Do not commit or paste the value into chat.
3. Wait for Render to redeploy and run `prisma migrate deploy`.
4. Verify `https://qubro-backend.onrender.com/api/health` returns
   `{"status":"ok","db":"ok",...}`; allow roughly 50 seconds for a free-tier
   wake.
5. Open `https://qubro.vercel.app/dashboard`, create a session, and scan the
   production QR with a physical phone. The QR must encode
   `https://qubro.vercel.app/join/<sessionId>.<joinToken>`. Approve
   participation, confirm the phone appears online on the host, run a GLB
   vertex-transform workload, disconnect the phone mid-processing, and
   confirm reassignment and final reconstruction.

## 9. REMAINING ISSUES

- **BLOCKED — Production backend:** Render `DATABASE_URL` is missing. This
  is the only identified blocker to production session creation, QR
  generation, phone registration, WebSocket communication, and distributed
  execution.
- **NOT TESTED — Physical smartphone pairing:** Requires the user's phone
  after the backend is healthy, or a local run on the user's computer and
  home LAN. Camera scanning, real mobile browser suspension, thermals, and
  physical network behaviour remain unverified.
- **NOT TESTED — Physical multi-phone pairing:** Three simulated nodes
  passed; three physical phones did not get tested.
- **WebGPU execution:** Detection/probe only. Verified execution is CPU Web
  Worker based; WebGPU acceleration is not claimed.
- **WebRTC:** No WebRTC data path is implemented. Socket.IO is the real
  transport.
- **GLB output:** Transformed vertices download as `.f32.bin`; QUBRO does
  not yet write a replacement GLB file.
- **Result storage:** Task/result payloads use base64 text in PostgreSQL
  rather than object storage. This is functional for the current workload
  limits but is a scaling limitation.
- **Host reload/model state:** Host session tokens are tab-scoped for
  restore, but the loaded GLB model remains browser-session state; reloading
  can require loading the model again.
- **Render free tier:** Cold starts can make the first health/session
  request slow, and the free service can sleep when idle.
- **Bundle size:** Vite warns about large Three.js/chart chunks. The build
  passes, but further code-splitting would improve initial load.
- **Custom domain:** `www.qudronodes.vercel.app` is not attached or
  DNS-verified for this project and must not be used as the QR origin.

## Appendix — files modified or added relative to `f648009f`

### Modified (57)

- `.env.example`
- `DEPLOYMENT.md`
- `README.md`
- `backend/.env.example`
- `backend/package.json`
- `backend/render.yaml`
- `backend/src/app.ts`
- `backend/src/config/env.ts`
- `backend/src/controllers/controllers.ts`
- `backend/src/middleware/validation.ts`
- `backend/src/routes/routes.ts`
- `backend/src/server.ts`
- `backend/src/services/nodeService.ts`
- `backend/src/services/scheduler.ts`
- `backend/src/services/sessionService.ts`
- `backend/src/services/taskService.ts`
- `backend/src/websocket/gateway.ts`
- `backend/test/audit.test.ts`
- `backend/test/helpers.ts`
- `backend/test/integration.test.ts`
- `backend/test/socket.test.ts`
- `frontend/.env.example`
- `frontend/package.json`
- `frontend/src/components/common/AppShell.tsx`
- `frontend/src/components/dashboard/Charts.tsx`
- `frontend/src/components/dashboard/NodeList.tsx`
- `frontend/src/components/models/ModelViewer.tsx`
- `frontend/src/components/qr/SessionQr.tsx`
- `frontend/src/hooks/useSocket.ts`
- `frontend/src/lib/env.ts`
- `frontend/src/main.tsx`
- `frontend/src/pages/DashboardPage.tsx`
- `frontend/src/pages/JoinPage.tsx`
- `frontend/src/pages/ModelPage.tsx`
- `frontend/src/pages/SessionPage.tsx`
- `frontend/src/services/api.ts`
- `frontend/src/store/qubro.ts`
- `frontend/src/styles/index.css`
- `frontend/src/test/design.test.ts`
- `frontend/src/test/env.test.ts`
- `frontend/src/test/glb.test.ts`
- `frontend/src/test/qr.test.tsx`
- `frontend/src/test/routes.test.tsx`
- `frontend/src/test/store.test.ts`
- `frontend/src/utils/capabilities.ts`
- `frontend/src/utils/glb.ts`
- `frontend/vite.config.ts`
- `package-lock.json`
- `package.json`
- `render.yaml`
- `shared/package.json`
- `shared/src/types.ts`
- `tests/e2e/acceptance.spec.ts`
- `tests/e2e/helpers.ts`
- `tests/e2e/invalid-result.spec.ts`
- `tests/e2e/reconstruction.spec.ts`
- `tests/playwright.config.ts`

### Added (7)

- `SPEC-V3.md`
- `SPEC-V4-QR-BUGFIX.md`
- `backend/src/utils/network.ts`
- `backend/test/v3-qr.test.ts`
- `frontend/src/components/qr/QrPanel.tsx`
- `frontend/src/test/api.test.ts`
- `tests/e2e/qr-lifecycle.spec.ts`

`REPORT-V3.md` itself is added in the follow-up documentation snapshot so
that it can record the implementation commit and deployment result above.
