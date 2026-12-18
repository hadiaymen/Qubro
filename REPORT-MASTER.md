# QUBRO — Master Audit, Gap-Fix and Verification Report

Date: 18 December 2026 (Asia/Kolkata). Run prompted by the user's
"MASTER RESTORATION, IMPLEMENTATION & VERIFICATION" prompt (18 Dec
13:22 IST), executed under the binding later instructions: light zinc
Stitch zip-export UI, tagline "Your Network Is Your Supercomputer.",
spec-v5 QR-first workflow (no preview after upload), skinned-GLB
static-pose fix kept. Full requirement checklist: `AUDIT-MASTER.md`.

## Verdict

QUBRO is **implemented and verified locally end to end** against the
original specification plus v2–v5, with the deliberate supersessions
documented in `AUDIT-MASTER.md` §8. Seven genuine gaps were found in
this audit and fixed with regression tests. Production frontend is live
and verified; production backend remains **BLOCKED** on the user's
`DATABASE_URL` fix; physical-smartphone pairing remains **NOT TESTED**.
This run's fixes were **published 18 Dec 2026 ~16:33 IST**: GitHub commit
`2de57b84`, Vercel production deployment
`dpl_HeFuWwaCpZ7Xm9gy9EoruhXinpRJ` (READY), all routes 200 and the new
code verified in the live bundle (see Deployment).

## What was audited

All five specs, both design authorities, all prior reports, and the
full codebase (frontend 6 pages + components, backend
routes/controllers/services/gateway, shared transform/validation,
unit/integration/E2E suites). Every requirement classified in
`AUDIT-MASTER.md`: correctly implemented / partially / missing /
implemented-but-not-verified / superseded, with spec conflicts and
which instruction wins.

Headline classifications:

- **Correctly implemented:** QR-first workflow, genuine distributed
  vertex transformation in mobile Web Workers, scheduler (capability /
  load / latency / history / battery / resource caps), result
  validation (SHA-256 + randomized spot-check, 1e-5), failure recovery
  (disconnect / heartbeat / ack-timeout / deadline requeue, max 3
  retries), token security (256-bit, hashed at rest, expiry,
  revocation), rate limiting, GLB validation + geometry preservation +
  static-pose baking, top-to-bottom reveal, transformation controls,
  honest empty/error states everywhere.
- **Partially implemented:** WebGPU and WebAssembly are
  detection-only (honestly labelled; CPU Web Worker executes); result
  payloads stored as base64 text in PostgreSQL; no user accounts
  (sessions are the security boundary); join token is a shared session
  secret (no per-node secret — result validation contains the impact);
  host model state is in-memory (reload loses the loaded GLB);
  large Three.js/chart bundle chunks.
- **Not implemented:** WebRTC data path (Socket.IO is the transport;
  original spec permits this initially), GLB writer (transformed
  vertices download as `.f32.bin`), object storage, Redis.
- **Superseded (later user instruction wins):** dark liquid-glass UI →
  light zinc zip export; original tagline → v2 tagline; upload preview
  → v5 no-preview QR-first workflow.

## Gaps found and fixed in this run

1. **CORS `PATCH` bug (high).** The backend CORS `methods` list omitted
   `PATCH`, so browsers blocked `PATCH /api/sessions/:id/workflow`
   (minimum-nodes / preparation-seconds updates) at preflight —
   verified against the running local backend before fixing. Added
   `PATCH` + regression test.
2. **Stop-computation UI wiring.** `POST /api/sessions/:id/stop`
   existed and was tested but had no UI control; the only host control
   was full session revoke. Added "Stop Computation" (Live + Session
   views, shown while tasks are active): cancels unfinished tasks,
   nodes and join link stay live, honest confirm copy (one run per
   session by design).
3. **Durable-results backfill.** Host reconstruction depended solely on
   Socket.IO-delivered results; a dropped host socket or reload could
   stall it. SessionPage now backfills completed-but-missing results
   from `GET /api/sessions/:id/results` (validated only) into the store.
4. **Session retention pruning.** Ended/expired sessions and their
   nodes/tasks/results/activity rows were never deleted. The sweeper
   now deletes sessions past `SESSION_RETENTION_HOURS` (default 24 h)
   with cascade; live and recently-ended sessions are kept. Tested.
5. **Live resource-mode update.** Resource mode applied to the next
   session only. The workflow PATCH now accepts `resourceMode` any time
   while the session is live (scheduler reads it at dispatch; new caps
   govern new assignments, in-flight tasks undisturbed), while
   minimumNodes/preparationSeconds still lock once tasks exist (409).
   Session + Settings controls apply it live with honest copy. Tested
   backend + API client.
6. **Unused dependencies removed.** `lucide-react` and `motion` were
   installed but unused (Material Symbols + CSS transitions per the
   binding design). Removed; lockfile updated.
7. **Dead secret + doc corrections.** `SESSION_SECRET` was documented
   as a signing secret but never used (tokens are random + hashed);
   removed from config, `.env.example` files, Render blueprints and
   docs. Corrected the `.env.example` Supabase guidance (dashboard →
   Settings → Database → Session-pooler URI; set in Render, never
   commit). Documented `SESSION_RETENTION_HOURS`.

Changed files: `shared/src/types.ts`, `backend/src/app.ts`,
`backend/src/config/env.ts`, `backend/src/middleware/validation.ts`,
`backend/src/services/sessionService.ts`,
`backend/src/services/sweeper.ts`, `backend/test/master-audit.test.ts`
(new), `frontend/src/services/api.ts`,
`frontend/src/pages/SessionPage.tsx`,
`frontend/src/pages/SettingsPage.tsx`, `frontend/src/test/api.test.ts`,
`frontend/package.json`, `package-lock.json`, `.env.example`,
`backend/.env.example`, `render.yaml`, `backend/render.yaml`,
`DEPLOYMENT.md`, `ARCHITECTURE.md`, `backend/README.md`,
`frontend/README.md`, `AUDIT-MASTER.md` (new), `REPORT-MASTER.md`
(this file).

## Test evidence (real results, this run)

Local environment: PostgreSQL 19 (embedded binaries, port 5433,
`qubro_dev`/`qubro_test`), Node v24.22.1. Note: the first E2E attempt
failed 6/8 because the fresh local dev database had no migrations
applied — environment setup, not code; after `prisma migrate deploy`
the suite passed, and the final clean run below is with the fixed code.

- **Shared:** build ✅, all checks passed (22 assertions).
- **Backend:** 81/81 tests, 7 files (78 prior + 3 new master-audit:
  CORS PATCH preflight, live resource-mode, retention pruning).
- **Frontend:** 97/97 tests, 13 files (94 prior + 3 new API-client:
  stop endpoint, workflow PATCH resourceMode, durable results).
- **Typecheck + lint:** all workspaces ✅.
- **Production builds:** backend ✅, frontend ✅ (large-chunk warning
  for Three.js/recharts remains, documented).
- **Playwright E2E: 8/8 passed** (5.1 min) with final code:
  - acceptance (spec-v5 TEST 1–13): upload hidden → CREATE → QR →
    minimum 3 simulated nodes → distribute → mid-processing disconnect
    → requeue → reveal → transform, distributed-vs-local diff 0;
  - invalid-result: tampered result rejected, task requeued, honest
    result diff 0;
  - QR lifecycle TEST 1–13: LAN QR decode-exact, mobile register,
    dashboard update, disconnect; responsive no-overflow; malformed
    join links error honestly;
  - reconstruction demo + multi-mesh: displayed max diff 0 (≤1e-5);
  - skinned+animated GLB: static-pose notice, CREATE enabled, full
    workflow diff 0.
- **Local end-to-end workflow** is exactly the E2E above: real backend
  (Express + Socket.IO + Prisma/PostgreSQL), real frontend (Vite),
  simulated mobile browser contexts as nodes. **Physical smartphones
  were not available and were not tested** — camera QR scan, mobile
  browser suspension, thermals and real-network behaviour remain
  outstanding.

## Deployment state

- **GitHub:** `hadiaymen/Qubro` `main` at `2de57b842c3d0ea0c4db3e7b7e5c9552b180388b`
  ("audit: fix CORS PATCH, Stop Computation UI, results backfill, session
  pruning, live resource-mode (master audit)") — pushed 18 Dec 2026 ~16:33 IST
  with the user's approval (147 paths, ~1.6 MB, UTF-8, secret-scan clean),
  head verified moved and the new code present remotely; sync record
  updated (13 entries).
- **Vercel:** production https://qubro.vercel.app verified live this
  run — `/`, `/dashboard`, `/dashboard/model`, `/settings`,
  `/join/test123` all HTTP 200, title "QUBRO — Your Network Is Your
  Supercomputer." Current production bundle is the master-audit deployment
  (`dpl_HeFuWwaCpZ7Xm9gy9EoruhXinpRJ`, READY, built from commit
  `2de57b84`); "Stop Computation" and live resource-mode verified present
  in the live bundle (live `SessionPage-CgGpx2OP.js` chunk).
- **Render backend:** https://qubro-backend.onrender.com/api/health
  timed out (30 s, HTTP 000) — still down. **Blocker: `DATABASE_URL`**
  (user is fixing the Supabase URI themselves; not touched in this
  run). No production session/QR verification is possible until it is
  healthy; the hourly health watch remains the mechanism that will
  verify and report when it comes up.
- **Domain:** `www.qudronodes.vercel.app` cannot be attached — it is a
  Vercel-assigned subdomain, not a user-owned domain, so no DNS
  verification is possible. `qubro.vercel.app` is the production
  hostname and the QR origin. hadiaymen.vercel.app is not used.

## Remaining blockers and limitations (exact)

1. **Production `DATABASE_URL`** — user action (Supabase Session-pooler
   URI into Render `qubro-backend` Environment). Blocks production
   sessions, QR, node registration and distributed execution.
2. **GitHub push + Vercel deploy of this run's fixes** — DONE 18 Dec 2026
   ~16:33 IST (GitHub `2de57b84`, Vercel `dpl_HeFuWwaCpZ7Xm9gy9EoruhXinpRJ`,
   READY, verified live).
3. **Physical smartphone pairing** — NOT TESTED; needs the user's
   phones after the backend is healthy (or a local run on their
   computer/home LAN).
4. WebGPU/WebAssembly detection-only; WebRTC not implemented; no GLB
   writer (`.f32.bin` download); base64 result storage; no per-node
   secret; host model lost on reload; Render free-tier cold starts;
   large bundle chunks; Vercel not Git-linked (deploys are explicit).

No fake data, simulated computing, or decorative QR was introduced;
every capability the UI claims is real, and every limitation above is
labelled as such in the interface.

## Addendum — production backend brought up on petro-db (18 Dec 2026)

The user declined both the paid Render Postgres and Supabase, and
explicitly chose to share the existing free Render Postgres
**petro-db** temporarily ("Use PETRO's database (free, temporary)",
18 Dec 2026 16:39 IST).

- **Backup first:** fresh full `pg_dump` of petro-db taken before any
  change: `petro-db-backup-2026-12-18-pre-qubro.sql` (44,225 bytes,
  19 tables, 19 COPY blocks) in `~/workspace/research/backend-audit/`.
- **Schema isolation:** QUBRO's `DATABASE_URL` on Render service
  `qubro-backend` uses petro-db's internal connection string with
  `schema=qubro`. `prisma migrate deploy` created 7 tables in the new
  `qubro` schema; PETRO's `public` schema still has exactly its 19
  tables, untouched.
- **Backend live:** deploy `dep-dciha53l550s738uvka0` reached `live`;
  `GET https://qubro-backend.onrender.com/api/health` returns
  `{"status":"ok","db":"ok"}` (HTTP 200).
- **Production session/QR verified:** https://qubro.vercel.app loads
  (200); `POST /api/sessions` created a real session (201) whose
  join URL origin is `https://qubro.vercel.app` with a `/join/` path;
  the test session was terminated via the API and test rows removed
  (0 sessions remain).
- **PETRO unharmed:** `https://petro-zqb6.onrender.com/health` 200 and
  `/api/public/config` returns real production data.
- **Caveat (exact):** petro-db is a free Render Postgres scheduled for
  suspension on **3 Jan 2027** (expires 2027-01-03); QUBRO's backend
  will stop working then unless the database is moved or upgraded
  before that date. Physical-smartphone pairing remains NOT TESTED and
  is the user's next step now that the backend is healthy.
