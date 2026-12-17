# QUBRO Frontend

React 19 + TypeScript (strict) + Vite + Tailwind 4 + shadcn/ui (Radix) + Motion +
Three.js / React Three Fiber / Drei + Zustand + TanStack Query + Recharts + Lucide.
Wired to the real Qubro backend (Express + Socket.IO + Prisma) — no fake data:
every count on the dashboard comes from REST + Socket.IO state, with honest
empty states when nothing is connected.

## Run locally

```bash
# from ~/workspace/qubro
npm install                 # workspace install (also installs backend + shared)
npm run dev:backend         # backend on :4000 (needs its .env with DATABASE_URL)
npm run dev:frontend        # frontend on :5173, /api proxied to :4000
```

Or inside `frontend/` only: `npm install --legacy-peer-deps && npm run dev`.

## Env vars (`frontend/.env.example`)

| Var | Default | Meaning |
|---|---|---|
| `VITE_API_URL` | `http://localhost:4000` | Backend REST base |
| `VITE_WS_URL` | same as `VITE_API_URL` | Backend Socket.IO URL |

Production (Vercel): set both to the Render backend URL, e.g.
`https://qubro-backend.onrender.com`. Render free tier sleeps — the UI shows a
visible "Connecting…" state while it wakes (~1–2 min).

## Routes

| Route | What it is |
|---|---|
| `/` | Landing — product intro, live backend status from `GET /api/health` |
| `/dashboard` | Overview / Compute Network / Model Processing / Sessions / Activity |
| `/dashboard/model` | GLB upload + interactive 3D preview + transform selection + local baseline |
| `/dashboard/session/:id` | QR pairing, live nodes, live processing, results + before/after viewer |
| `/join/:token` | Mobile node — consent first, capability detection, Web Worker executor |
| `/settings` | Resource mode (Low/Balanced/High) — real scheduler limits from `@qubro/shared` |

## Backend contract (verified live against the real backend, 17 Dec 2026)

- Auth: host routes use header `x-host-token`; read routes accept
  `x-host-token` or `x-join-token`; node join/heartbeat/delete send the join
  token in the JSON body. Responses are wrapped: `{ session }`, `{ nodes }`,
  `{ tasks }`, `{ task }`, `{ node }`. `DELETE /api/sessions/:id` returns 204.
- `POST /api/sessions` → `{ session, joinToken, hostToken }` (both tokens shown
  once; the host token is kept in this tab's `sessionStorage` only).
- `POST /api/tasks` creates **one** task per call — the host loops per batch.
- Socket.IO auth: host `{ hostToken, sessionId }`, node `{ joinToken, nodeId }`.
  Events are wrapped: `node:joined { node }`, `task:assigned { task, deadline }`,
  `task:completed { task, result }`, `task:failed { task, reason }`,
  `node:left { nodeId, requeuedTasks }`. Nodes submit results as
  `task:result { taskId, joinToken, vertexCount, checksum, data }`; the server
  validates (checksum + spot-check) and forwards the result to the host room.
- **Join URL format: `/join/<sessionId>.<joinToken>`.** The backend has no
  token→session lookup endpoint, so the QR must carry the session id as well
  as the join token. The node resolves session details with
  `GET /api/sessions/:id` + the `x-join-token` header before consenting.

## GLB pipeline

File input → magic-byte `glTF` check + 50 MB limit → `GLTFLoader` parse →
stats (vertices, triangles, meshes, textures, materials, hierarchy, bounding
box) → R3F preview (orbit + zoom) → vertex extraction → transform selection
(scale / rotate / translate / custom 4×4 matrix) → batches via shared
`splitBatches` (sized by resource mode) → `POST /api/tasks` per batch →
node Web Workers execute the shared transform → host validates each result
(checksum + spot-check via shared `validateTaskResult`), reconstructs vertices
at their offsets in order, and compares against a local run within 1e-5.
Corrupted/oversized/unsupported files show a clear error, never a crash.

## Tests

```bash
npm test        # vitest run
```

26 tests, all passing (17 Dec 2026): GLB validation/parsing (7), worker
executor math + validation (6), Zustand store transitions (6), route smoke
(6), QR generation (1). Plus a live E2E script (not in vitest — needs the
backend running): `/tmp/qubro-e2e.mjs` — session create → node join → both
sockets → task dispatch → validated result → distributed-vs-local diff 0 →
revoke 204. **Passed live 17 Dec 2026.**

## Bundle

`npm run build` (tsc + vite) passes. Routes are code-split; Three.js lives in
its own lazy chunk (~2.8 MB / 844 KB gzip — only loaded when the 3D viewer
opens). The `vision_bundle` chunk (~131 KB) comes from Drei.

## Known gaps / not yet done

- **Stitch design pass still owed** — `~/workspace/qubro/design/` was empty when
  built; this UI uses the locked spec §4 tokens (bg `#080B12`, accent `#8B7CFF`,
  secondary accent `#45D6C5`) but has not been reconciled against Stitch screens.
- Physical-phone acceptance (spec §20, 3 phones) not run from this VM — the
  live E2E above used a scripted node client; a real phone join is still owed.
- No Playwright E2E yet; no WebGPU execution path (probe only, CPU fallback);
  no WebRTC (Socket.IO is the v1 data path, per PLAN.md).
- Host tokens live in `sessionStorage`: opening a session URL in a new tab
  shows an honest "token missing" message instead of the session.
- Recharts is installed but the dashboard currently shows counts/tables, not
  charts — a workload-distribution chart is still to be added.
- `npm install` at the repo root is the supported install; plain
  `npm install` inside `frontend/` needed `--legacy-peer-deps` (npm 10 arborist
  bug with vitest peer deps) and `file:../shared` for `@qubro/shared`.
