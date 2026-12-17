# QUBRO — Implementation Plan

**Status:** Phase 1 — inspection + planning (17 Dec 2026)
**Spec:** `SPEC.md` (authority). **Architecture:** `ARCHITECTURE.md`.

## 1. Starting state (verified 17 Dec 2026)

- Qubro is NEW. `~/workspace/qubro/` contains only `SPEC.md`. No git repo, no code.
- GitHub user `hadiaymen` has 19 repos; none is Qubro. The name `hadiaymen/Qubro` is free.
- Node v24.22.1, npm 10.9.4 on this VM. `gh` CLI present but not logged in; real `git push`
  impossible from this VM — pushes go through the snapshot-push procedure
  (`/opt/hatch/connectors/github/references/snapshot-push.md`, text files only).
- Connected services: GitHub (OAuth), Vercel, Render (API key), Supabase
  (`lavgfogilrsfzycdkqri.supabase.co`), Cloudflare, Gemini, OpenAI, Stitch (MCP, 18 tools).
- UI libraries already cloned + studied: `~/workspace/research/ui-libraries/repos/`
  (shadcn/ui, Motion Primitives, Magic UI, React Bits, cosscom/ui) — see
  `~/workspace/research/ui-libraries/README.md`.
- DO NOT touch: live PETRO/FuelFinder production, `~/workspace/muse-ai/`, any other project.

## 2. Decisions (locked)

| Decision | Choice | Why |
|---|---|---|
| Primitive UI base | **Radix via shadcn/ui** | Base layer per governance; Motion Primitives + Magic UI sit on it. Do NOT mix Base UI (cosscom) in. |
| Frontend | React 19 + TypeScript + Vite + Tailwind 4 + shadcn + Motion + Three.js/R3F/Drei + Zustand + TanStack Query + Recharts + Lucide | Spec §5 |
| Backend | Node.js + TypeScript + Express + Socket.IO + Prisma | Spec §12; persistent WS needed |
| Backend host | **Render** (new Node service, free tier) | Vercel serverless cannot hold persistent WebSocket connections (spec §19 itself notes this) |
| Database | **Supabase Postgres** (primary) — verify direct Postgres access; fallback: new Render Postgres instance | Supabase is connected; document the final choice in REPORT.md |
| GLB | Three.js GLTFLoader (client-side parse) | No server-side geometry parsing needed for v1 |
| Workload v1 | **Distributed vertex transformation** only | The one verifiable operation (spec §7): extract vertices → batch → transform per node → validate → reconstruct |
| Node execution | Web Worker (CPU) first; WASM where suitable; WebGPU only when supported, with CPU fallback | Never assume WebGPU |
| Comms | Socket.IO for task delivery/results; WebRTC = extensible architecture only (signaling stub), not the v1 data path | Spec §11: don't add complexity before the basic system works |
| State on dashboard | Only real backend/socket state; empty states when nothing is connected | No fake counts, ever |

## 3. Phases

| # | Phase | Owner | Output |
|---|---|---|---|
| 0 | Inspect + plan | main agent | PLAN.md, ARCHITECTURE.md, repo `hadiaymen/Qubro` created |
| 1 | Design (Stitch) | design agent | Design system + 11 screens as reference in `~/workspace/qubro/design/` (never paste Stitch HTML into the app) |
| 2 | Backend | backend agent | `backend/` — Express + Socket.IO + Prisma schema + sessions/nodes/tasks engine + validation + rate limiting + tests |
| 3 | Frontend | frontend agent | `frontend/` — Vite app, dashboard, GLB upload + 3D preview, QR pairing, mobile node UI, Web Worker executor, Socket.IO client |
| 4 | Distributed engine | engine agent (or backend agent cont.) | Task generator/scheduler/dispatcher/validator/retry, vertex-transform op, result reconstruction, disconnect redistribution |
| 5 | Integration + tests | test agent | Unit + integration + Playwright E2E (upload, QR, session, node join, distribution, disconnect redistribution, invalid-result rejection, distributed-vs-local match) |
| 6 | GitHub + deploy | deploy agent | Snapshot-push to `hadiaymen/Qubro`; frontend → Vercel project `qubro` (`qubro.vercel.app`); backend → Render; live verification |
| 7 | Report | main agent | REPORT.md per spec §21 + README.md, ARCHITECTURE.md, DEPLOYMENT.md, .env.example |

Phases 1–3 run in parallel once the plan is written. Phase 4 needs the backend + frontend
skeletons to exist. Phase 5 needs both. Phase 6 needs a green build + passing tests.

## 4. Workload definition (the verifiable core)

Operation: `vertex-transform`.
- Input: GLB geometry vertex positions (Float32Array), plus a transform descriptor
  (e.g. scale factor, rotation matrix, translation — deterministic, pure function).
- The host parses the GLB, extracts all vertex positions, splits them into batches of
  N vertices (N sized by node capability + resource mode).
- Each task: `{ taskId, sessionId, operation, vertexOffset, vertexCount, transform, payload }`.
- A node executes the transform in a Web Worker and returns `{ taskId, resultHash, data }`.
- The backend validates: task ownership, session membership, result length, checksum
  (hash of the returned Float32Array), and spot-checks a sample of vertices against
  local execution.
- Reconstruction: the host reassembles transformed vertices in order, rebuilds the
  model, and displays before/after in the 3D viewer. Distributed output must match
  local execution within float tolerance (1e-5).

## 5. API surface (spec §12)

`POST /api/sessions` · `GET /api/sessions/:id` · `POST /api/sessions/:id/join`
· `DELETE /api/sessions/:id` · `GET /api/sessions/:id/nodes`
· `GET /api/sessions/:id/tasks` · `POST /api/tasks` · `POST /api/tasks/:id/claim`
· `POST /api/tasks/:id/result` · `POST /api/nodes/:id/heartbeat`
· `DELETE /api/nodes/:id` · `GET /api/health`

Socket.IO events: `session:created`, `node:joined`, `node:left`, `task:assigned`,
`task:progress`, `task:completed`, `task:failed`, `session:ended`.

## 6. Repo layout (monorepo)

```
qubro/
  SPEC.md  PLAN.md  ARCHITECTURE.md  REPORT.md  DEPLOYMENT.md  README.md  .env.example
  frontend/          # Vite + React + TS (deployed to Vercel)
  backend/           # Node + TS + Express + Socket.IO + Prisma (deployed to Render)
  shared/            # Shared types + transform math (vertex-transform op, validation)
  design/            # Stitch references only (NOT shipped)
  tests/             # Playwright E2E
```

## 7. Deployment targets

- Frontend: Vercel project `qubro` → `qubro.vercel.app`. The requested
  `www.qudronodes.vercel.app` is a different Vercel-assigned subdomain, not a
  user-owned custom domain — resolve honestly at deploy time; never claim it active
  without verification; never use `hadiaymen.vercel.app`.
- Backend: new Render Node service (free tier), `DATABASE_URL` from Supabase (or
  Render Postgres if Supabase direct access fails), `FRONTEND_URL` for CORS.
- Env vars (names only; values never committed): `DATABASE_URL`, `JWT_SECRET` /
  session secret, `FRONTEND_URL`, `VITE_API_URL`, `VITE_WS_URL`.

## 8. Open items / risks

1. Supabase direct Postgres password for Prisma — verify via the Supabase connector;
   fallback is a new Render Postgres instance.
2. Render free tier sleeps — cold start ~1–2 min; the UI must show a connecting state.
3. `cap add`-style regeneration is NOT applicable here; the frontend is a plain Vite
   SPA, so Vercel static deploy is straightforward.
4. Vercel connector 128 KB per-argument cap — same as PETRO: keep emitted files small
   or use the import-map approach if the bundle exceeds it.
5. Real-device E2E (3 phones) cannot be done from this VM — verify with simulated
   node clients (Playwright / headless browsers acting as nodes) and label the
   physical-phone test as owed.
6. Stitch generations consume the user's allowance — design once, reuse.

## 9. Non-negotiables (spec §22)

No frontend-only delivery · no fake processing · no hardcoded node counts · no fake
QR · no disconnected buttons · no placeholder backend responses · no ignored
runtime/TS/build errors · no secrets in git · no deployment claim without
verification · no custom-domain claim without DNS verification · no arbitrary code
execution on nodes · no assumed WebGPU.
