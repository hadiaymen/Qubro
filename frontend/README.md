# QUBRO Frontend — Your Network Is Your Supercomputer.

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
| `VITE_FRONTEND_URL` | current origin | Public frontend origin encoded into pairing QR codes |

Production (Vercel): set `VITE_API_URL`/`VITE_WS_URL` to the Render backend
URL, e.g. `https://qubro-backend.onrender.com`. Production builds ignore
localhost env values and a localhost current origin: QR codes always encode
the public frontend origin (`VITE_FRONTEND_URL`, else the opened public
origin, else `https://qubro.vercel.app`) and the backend defaults to the
Render origin. Render free tier sleeps — the UI shows a visible
"Connecting…" state while it wakes (~1–2 min).

## Routes

| Route | What it is |
|---|---|
| `/` | Landing — product intro, live backend status from `GET /api/health` |
| `/dashboard` | Overview / Compute Network / Model Processing / Sessions / Activity |
| `/dashboard/model` | GLB upload + interactive 3D preview + transform selection + local baseline |
| `/dashboard/session/:id` | QR pairing, live nodes, live processing, results + before/after viewer |
| `/join/:token` | Mobile node — consent first, capability detection, Web Worker executor |
| `/settings` | Resource mode (Low/Balanced/High) — real scheduler limits from `@qubro/shared` |
| anything else | Not-found state inside the binding shell, with dashboard/landing exits |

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

45 tests, all passing (17 Dec 2026): GLB validation/parsing (7), worker
executor math + validation (6), Zustand store transitions (8), route smoke
(7), QR generation (1), reconstruction race regressions (4), design/chart
derivations + palette (6), production origin resolution (6). Plus Playwright
E2E in `../tests/` against the real local backend/frontend.

## Bundle

`npm run build` (tsc + vite) passes. Routes are code-split; Three.js lives in
its own lazy chunk (~2.8 MB / 844 KB gzip — only loaded when the 3D viewer
opens). The `vision_bundle` chunk (~131 KB) comes from Drei.

## Known gaps / not yet done

- The binding frontend design is the Stitch zip export
  (`../design/zip-export/…`): light zinc monochrome (`#18181B` primary,
  `#FAFAFA` surface, white cards, `#E4E4E7` borders), Inter +
  Spline Sans Mono + Material Symbols. See
  `../design/ZIP-EXPORT-DESIGN.md` (supersedes the dark-charcoal
  `BINDING-DESIGN.md`).
- Physical-phone acceptance is not run from this VM — simulated/browser
  nodes prove the flow; a real phone QR scan, mobile-browser background
  suspension and thermals/battery remain untested on hardware.
- No WebGPU execution path (probe only, CPU Web Worker fallback); no WebRTC
  (Socket.IO is the data path).
- Host tokens live in `sessionStorage`: opening a session URL in a new tab
  shows an honest "token missing" message instead of the session. The loaded
  GLB model is in-memory only, so a full reload loses it.
- Icons are Material Symbols (binding design); unused `lucide-react` and
  `motion` dependencies were removed in the 18 Dec 2026 master audit.
- `npm install` at the repo root is the supported install; plain
  `npm install` inside `frontend/` needed `--legacy-peer-deps` (npm 10 arborist
  bug with vitest peer deps) and `file:../shared` for `@qubro/shared`.
