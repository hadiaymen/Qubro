# QUBRO acceptance E2E tests (SPEC-V5 TEST 1–13 + earlier acceptance)

Playwright suite proving the SPEC-V5 QR-first end-to-end workflow with **simulated
nodes**: one desktop host browser + three mobile-viewport node browsers
(headless Chromium), against the real backend and frontend. Physical
smartphones cannot be tested from this VM — physical-phone testing is **owed**
and is not claimed by this suite (see "Not covered" below).

## Run

Prerequisites (once):

```bash
cd ~/workspace/qubro
npm install --legacy-peer-deps          # plain install crashes in npm's arborist
npm run build --workspace=@qubro/shared # backend imports shared/dist
# backend/.env must exist with DATABASE_URL for the local Postgres
# (qubro_dev / qubro_test; see ../backend/README.md)
cd tests
npm install --legacy-peer-deps
npx playwright install chromium
```

Then:

```bash
cd ~/workspace/qubro/tests
npm test            # playwright test (starts backend :4000 + frontend :5173)
npm run test:headed # watch it in a real window (needs a display)
```

Notes:

- The Playwright config starts the real backend (`tsx src/server.ts`,
  :4000) and the real frontend (Vite dev server, :5173) via `webServer`.
  Apply migrations first (`cd backend && npx prisma migrate deploy`) against
  `DATABASE_URL` in `backend/.env`; the dev server does not migrate on start.
- `baseURL` is exactly `http://localhost:5173`: the backend CORS origin
  (`FRONTEND_URL`) is pinned to it, and the QR join URL is built from
  `window.location.origin`. Do not switch to `127.0.0.1`.
- One worker, no retries: the tests share one backend/database, and a
  flake should be reported, not hidden. If a run flakes because markup
  changed mid-run (design-polish pass), re-run once and say so.
- Artifacts: HTML report in `playwright-report/`, traces/screenshots on
  failure in `test-results/` (both gitignored).

## What is covered

### `e2e/acceptance.spec.ts` — SPEC-V5 TEST 1–13 (simulated nodes)

1. Host opens the app; landing renders and reports the backend live.
2. Host uploads a generated GLB fixture (`fixtures/glb.ts`, 72,000
   vertices / 24,000 triangles). Stats show, the model is held internally,
   and **no canvas/original preview exists**. Minimum nodes is set to 3;
   preparation target defaults to 45 seconds.
3. Host selects the vertex-transform operation (Rotate).
4. Host clicks **CREATE**; a genuine backend session is created and the QR
   image is **decoded** (jsQR) and must encode exactly the join URL printed
   in the DOM (`/join/<sessionId>.<joinToken>`). Processing is locked at
   0/3 nodes.
5. Three node browsers (390×844, mobile UA, separate contexts =
   separate device fingerprints) open the join URL, consent, register;
   each shows Connected (heartbeat) and Idle — awaiting task.
6. Host session page shows 3 devices and **3/3 minimum met**; Start
   Processing unlocks only then. The API confirms 3 nodes, none offline.
7. Host starts processing; Stage 3 shows the 0:45 target and actual
   stage/task progress (not timer-only completion). At the default Balanced mode the model splits
   into 9 batches of 8,000 vertices (2 concurrent per node); the test
   asserts work is in flight on **3 distinct nodes** while still
   mid-processing.
8. Node 3's browser is closed mid-processing (socket drop). Its
   unfinished tasks are requeued (`retryCount` increments) and
   reassigned; exactly that node goes offline.
9. The remaining two nodes finish all 9 tasks (both executed > 0 tasks;
   per-node `tasksCompleted` sums to 9 via the API). Completion auto-opens
   Stage 4 reconstruction; the clipping reveal reaches `interactive`, Stage 5
   controls are shown, and "Distributed vs local: max diff … within 1e-5
   tolerance" is parsed and asserted ≤ 1e-5.
10. Scale X/Y/Z changes rendered pixels immediately; rotation/position inputs
    stay synchronized; repeated edits cause no reload; Reset all restores
    defaults.

Simulated slow phones: an 8,000-vertex transform finishes in
microseconds, leaving no mid-processing window to disconnect a node in.
Each node context therefore delays task delivery to its Web Worker by
6 s in the v5 acceptance run (`slowWorkerInitScript` in `e2e/helpers.ts`), simulating a slow
device/network. This changes only the simulated device's speed, not app
code or results.

### `e2e/invalid-result.spec.ts` — negative case (spec §17)

A node submits **tampered** vertex data (every vertex +10) with a SHA-256
checksum that matches the tampered bytes, so the checksum check alone
passes. The backend's spot-check must reject it: ack `validated: false`,
task requeued with `retryCount: 1` to a **different** node (the liar is
excluded), the honest node's correct result completes the task, and the
result data forwarded to the host is compared independently in the test
against a local execution (max diff ≤ 1e-5). Driven over the real REST +
Socket.IO contracts, because a browser node runs the honest worker and
cannot be made to lie without modifying app code.

## Not covered (stated plainly)

- **Physical smartphones** — real QR scanning, mobile browsers, phone
  thermals/battery/background suspension. Owed: the physical test with 3 real
  phones against the deployed app. Nothing here claims it.
- **WebGPU execution** — capability probe only in v1; the executor is
  CPU Web Worker. No GPU path is exercised.
- **Load / scale** — 3 nodes, 9 tasks, one session. No many-node,
  many-session, or large-model (50 MB) load test.
- **Production deployment** — this runs the local dev stack
  (localhost, local Postgres), not Vercel/Render/Supabase, HTTPS, or
  Render cold starts.
- **WebRTC** — not in v1 (Socket.IO is the data path).
- Token expiry/revocation, duplicate registration, ack-timeout and
  heartbeat-sweeper behaviour are covered by the backend vitest suite,
  not re-proven here.

## Design-rework note (17 Dec 2026)

The frontend UI follows the binding light-zinc zip-export design
(`design/ZIP-EXPORT-DESIGN.md`). Selectors in this suite prefer
roles/labels/functional text over decorative copy. If a UI assertion
breaks during the rework, that is selector breakage from the moving UI —
the flow-level assertions (API task/node state, QR decode, displayed
distributed-vs-local diff) are the verdict that matters. Note Vite HMR
full-reloads during the rework wipe the host's in-memory model state, so
a run that overlaps active frontend edits can fail at "Start processing"
(disabled, "No GLB model loaded") even though the flow itself is sound;
re-run when the frontend is not being edited.

### `e2e/reconstruction.spec.ts` — distributed-vs-local regression (FIXED 17 Dec 2026)

Added after the frontend rework agent's live E2E reported max diff
1.50e+0 with the demo GLB. Originally reproduced here:

- Demo GLB, natural timing: **diff 1.5 — FAIL** (deterministic in our runs).
- Multi-mesh GLB (3 meshes × 8,000 vertices, 3 batches), natural timing:
  diff 0 — pass.
- Either model with the `POST /api/tasks` response held 2.5 s after the
  server dispatched the task (`RECON_DELAY_MS`, default): **diff 1.5 —
  FAIL** for both.

Root cause (host reconstruction race, `frontend/src/pages/SessionPage.tsx`):
a fast node's result arrives over Socket.IO before
`startDistribution()`'s `Promise.all` resolves and
`setTasks()`/`setTaskPayloads()` run (separate store updates).
`allResultsIn` flips true on an intermediate render where
`taskPayloads` is still empty/stale; the reconstruction effect depends
only on `[allResultsIn]`, silently `continue`s past the missing payload,
zero-fills that batch, and never re-runs when payloads arrive. For the
demo triangle at scale 1.5× the zero-filled output differs from local by
exactly 1.5. Vertex extraction, worker executor, backend validation
(spot-check diff 0 in activity log) and batch offsets are not at fault.

Fix (17 Dec 2026): reconstruction now requires every task's payload AND
result (`frontend/src/lib/reconstruction.ts`), the effect depends on
tasks/payloads/results, tasks+payloads are recorded in one atomic store
update that never downgrades a task already advanced via socket, a
missing payload/result throws instead of zero-filling, and the Live tab
switch happens when distribution starts (the late completion no longer
yanks the user off Results). Both reconstruction tests now pass with
displayed max diff 0. Unit regression:
`frontend/src/test/reconstruction.test.ts`.

The second bug observed in backend activity logs during acceptance runs
is also fixed: concurrent `POST /api/tasks` calls raced in
`dispatchPending` — the same task was assigned to multiple nodes
(duplicate `task:assigned`, retry 0), duplicate-executing batches.
Assignment is now atomic (conditional update: only a still-pending task
can be assigned; dispatch runs are serialized per session so node load /
resource caps are read accurately). Regression test: "concurrent task
creation assigns each task to exactly one node" in
`backend/test/integration.test.ts` (pre-fix it produced 56 assignment
events for 9 tasks; post-fix exactly 9).
