# QUBRO Backend

Node.js + TypeScript + Express + Socket.IO + Prisma + PostgreSQL.
The compute coordinator for QUBRO: sessions with secure QR join tokens,
a node registry with heartbeats, a task scheduler/dispatcher for the
`vertex-transform` workload, and result validation that never trusts a
node blindly (ownership, session membership, SHA-256 checksum, local
spot-check within 1e-5, duplicate rejection — via `@qubro/shared`).

## Layout

```
backend/
  prisma/schema.prisma     # User, Session, Node, Task, TaskResult, ActivityLog
  prisma/migrations/       # Prisma Migrate history
  src/
    config/env.ts          # env parsing (PORT, DATABASE_URL, TTL, limits…)
    routes/routes.ts       # REST API (spec §12)
    controllers/           # thin HTTP handlers
    services/              # session, node, task, scheduler, validator,
                           # activity, sweeper, emitter
    websocket/gateway.ts   # Socket.IO gateway + token auth
    middleware/            # auth, rate-limit, Zod validation, errors
    database/prisma.ts     # Prisma client singleton
    utils/tokens.ts        # 256-bit tokens, SHA-256 hashing
    app.ts                 # createQubroServer() factory (tests + server)
    server.ts              # production entry (Render)
  test/                    # vitest unit + integration + socket tests
  render.yaml              # Render Blueprint (copy to repo root to use)
```

## Run locally

Prerequisites: Node ≥ 20 and a PostgreSQL database.

```bash
# From the repo root (npm workspaces: frontend, backend, shared).
# NOTE: plain `npm install` currently crashes in npm's arborist peer-set
# resolver on this repo; --legacy-peer-deps is required.
npm install --legacy-peer-deps

# Build the shared contract package first (backend imports its dist/)
npm run build --workspace=@qubro/shared

cd backend
cp .env.example .env        # fill in DATABASE_URL etc. (never commit .env)
npx prisma generate
npx prisma migrate dev      # create/apply migrations
npm run dev                 # tsx watch, http://localhost:4000
```

Production build:

```bash
npm run build               # tsc --noEmit + tsc  -> dist/
npm start                   # node dist/server.js (PORT from env)
```

Smoke check: `curl http://localhost:4000/api/health`

## Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | — | PostgreSQL connection string |
| `FRONTEND_URL` | yes (prod) | `http://localhost:5173` | Exact CORS origin |
| `PORT` | no | `4000` | Listen port (Render sets it) |
| `SESSION_TTL_MINUTES` | no | `120` | Session join-token TTL (2 h) |
| `SESSION_RETENTION_HOURS` | no | `24` | Ended/expired sessions deleted after this many hours (cascade) |
| `HEARTBEAT_INTERVAL_SECONDS` | no | `15` | Expected node heartbeat interval |
| `HEARTBEAT_MISS_LIMIT` | no | `3` | Missed heartbeats → node offline + tasks requeued |
| `TASK_ACK_TIMEOUT_MS` | no | `30000` | Unacknowledged task timeout → requeue |
| `MAX_TASK_RETRIES` | no | `3` | Retries before a task is Failed |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | no | `60000` / `300` | REST per-IP + per-session limits |
| `SOCKET_RATE_LIMIT_PER_MINUTE` | no | `120` | Socket events per socket per minute |

## Database choice (verified 17 Dec 2026)

**Decision: PostgreSQL via Prisma. Production `DATABASE_URL` must be
supplied at deploy time — neither candidate could be provisioned
automatically. Local dev/tests use a real local PostgreSQL 16.**

What was checked, in order:

1. **Supabase Postgres (PLAN.md primary)** — the connected Supabase
   credential is the project's service-role/secret key, sent as the
   `apikey` header for the PostgREST API (verified live: `GET /rest/v1/`
   returns 200). That key is **not** a PostgreSQL password, and no
   Postgres password for the project is stored anywhere Muse can read.
   Prisma needs a direct Postgres connection string, so Supabase cannot
   be used until the user copies the connection string from the Supabase
   dashboard (Settings → Database → Connection string) into Render's
   `DATABASE_URL`. No code change is needed when they do.
2. **New Render Postgres (PLAN.md fallback)** — attempted via the Render
   API (`POST /v1/postgres`, name `qubro-db`, free plan, Singapore).
   Render rejected it: *"cannot have more than one active free tier
   database"* — the existing `petro-db` (live PETRO/FuelFinder, must not
   be touched) already occupies the single free slot. It expires
   3 Jan 2027; after that (or on a paid plan) a `qubro-db` can be
   created and its connection string used as `DATABASE_URL`.
3. **Local PostgreSQL (dev/tests)** — PostgreSQL 16 installed on this VM;
   databases `qubro_dev` (dev) and `qubro_test` (tests). This is real
   Postgres + Prisma + migrations, not SQLite and not a mock. The
   deployed backend will use the same schema/migrations against whichever
   hosted Postgres `DATABASE_URL` points at.

So: the backend is deployment-ready (`render.yaml`, `PORT` from env,
CORS restricted to `FRONTEND_URL`, migrations run on start), but going
live needs one user-supplied value: `DATABASE_URL` (Supabase connection
string is the fastest path).

## API

All endpoints have Zod validation, per-IP + per-session rate limiting,
and JSON errors (`{ error: { code, message } }`).

| Endpoint | Auth | Purpose |
|---|---|---|
| `POST /api/sessions` | — | Create session → `{ session, joinToken, hostToken }` (tokens shown once; only SHA-256 hashes stored) |
| `GET /api/sessions/:id` | `x-host-token` or `x-join-token` | Session info |
| `POST /api/sessions/:id/join` | join token in body | Register node (duplicate fingerprint → same node, `deduped: true`) |
| `DELETE /api/sessions/:id` | `x-host-token` | End + revoke session, drop sockets |
| `POST /api/sessions/:id/stop` | `x-host-token` | Stop computation: cancel unfinished tasks, keep session live |
| `GET /api/sessions/:id/nodes` | session token | List nodes |
| `GET /api/sessions/:id/tasks` | session token | List tasks |
| `GET /api/sessions/:id/results` | session token | List validated results |
| `POST /api/tasks` | `x-host-token` | Create task; scheduler assigns immediately if a node is free |
| `POST /api/tasks/:id/claim` | join token in body | Node claims/acks a task → Running (`processing` enum) |
| `POST /api/tasks/:id/result` | join token in body | Submit result; validated before completion |
| `POST /api/nodes/:id/heartbeat` | join token in body | Heartbeat (every 15 s) |
| `DELETE /api/nodes/:id` | join or host token in body | Remove node; its tasks redistribute |
| `GET /api/health` | — | `{ status, db, uptimeSeconds }` (503 if DB down) |

Socket.IO: authenticate with `auth: { joinToken, nodeId }` (node) or
`auth: { hostToken, sessionId }` (host dashboard). Server emits
`session:created`, `node:joined`, `node:left`, `task:assigned`,
`task:claimed`, `task:progress`, `task:completed`, `task:failed`,
`session:stopped`, `session:ended`. Nodes may send `node:heartbeat`,
`task:claim`, `task:result`, `task:progress`. On node disconnect its
Assigned/Running tasks are reassigned immediately and redispatched.

Task lifecycle: `Pending → Assigned → Running → Completed | Failed`, with
`Reassigned` after ack/result timeout, node disconnect/offline, and invalid
results (reassigned to a *different* node — the failed node is excluded).
Persisted/API enum names remain `processing` (Running) and `requeued`
(Reassigned); shared `TASK_STATE_LABELS` maps them to the SPEC-V2 names.
Scheduler scores nodes by capability match, fewest active tasks, latency, and
success history, and enforces the shared `RESOURCE_LIMITS` (Low 1 concurrent /
2 000 vertices in flight; Balanced 2 / 8 000; High 4 / 20 000). Assigned/started
timestamps are persisted for measured execution-time metrics.

## Tests

```bash
npm test        # vitest: unit + integration + socket, real Postgres
```

Tests use a dedicated `qubro_test` database (derived from `DATABASE_URL`
in `backend/.env`, or `TEST_DATABASE_URL` when set); migrations are
applied automatically. Coverage: scheduler scoring + resource limits,
token handling, validation wiring, REST endpoints, token expiry,
duplicate registration, invalid-result requeue, ack timeout, heartbeat
sweeper, socket join → assign → result, and disconnect redistribution.
