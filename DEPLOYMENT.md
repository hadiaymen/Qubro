# QUBRO — Deployment

## Live URLs

| Piece | URL | Host |
|---|---|---|
| Frontend | https://qubro.vercel.app | Vercel project `qubro` |
| Backend | https://qubro-backend.onrender.com | Render web service `qubro-backend` (free, Singapore) |
| Source | https://github.com/hadiaymen/Qubro | GitHub, branch `main` |

V3 verification release (17 Dec 2026): GitHub implementation commit
`bd9e8c12032248b27ab4cc95c086f64978ff7c7e`; Vercel production deployment
`dpl_EbAfQQTEjzimQr6Zbi5gydVuVLHs` (READY, aliases include
`qubro.vercel.app`); Render deploy `dep-dchvpgou01pc73cf2s3g` ended
`update_failed` because `DATABASE_URL` is still missing. See
`REPORT-V3.md` for the full verification record.

Domain status: `qubro.vercel.app` is the Vercel-assigned production domain
for the `qubro` project. `www.qudronodes.vercel.app` was requested but is a
different Vercel-assigned subdomain — it is **not** attached to this project
and is not claimed as live. Attaching it would require a project named
`qudronodes` (or a user-owned custom domain pointed at Vercel).

> ⚠️ Backend status: the Render service is created but **not healthy until
> `DATABASE_URL` is set** (see "The one manual step" below). Until then
> `GET /api/health` will not return `db: ok`, and the frontend will show
> its "backend not reachable" state. The frontend itself is fully live.

## The one manual step — production `DATABASE_URL` (user action)

The backend needs a Postgres connection string. The stored Supabase
credential is the service-role API key, not a Postgres password, so this
value cannot be derived automatically — copy it from the dashboard:

1. Open the Supabase dashboard → your project → **Settings → Database**.
2. Under **Connection string**, copy the **URI** (use the *Session pooler*
   URI if offered — Render free tier is IPv4-only and the direct
   `db.<ref>.supabase.co` host may resolve IPv6-only). Replace
   `[YOUR-PASSWORD]` with the database password you set when creating the
   project (reset it there if forgotten).
3. Open Render → service **`qubro-backend`** → **Environment** → add
   `DATABASE_URL` = that URI → **Save Changes** (this triggers a redeploy).
4. On start the service runs `prisma migrate deploy`, then serves.
   Verify: `curl https://qubro-backend.onrender.com/api/health`
   → expect `{"status":"ok","db":"ok",...}` (first request after idle can
   take ~50 s on the free tier while the service wakes).

Never commit the real value; `.env.example` files list names only.

## Frontend (Vercel)

- Project `qubro`, deployed from the repo root (root `vercel.json`).
  `frontend/vercel.json` carries the equivalent settings for when the
  project is Git-linked with root directory `frontend/`.
- ⚠️ Not persistently Git-linked yet: linking failed with "you need to install the
  GitHub integration first" — the Vercel GitHub app does not have access
  to the new `hadiaymen/Qubro` repo. Until the user adds that repo in
  Vercel → Settings → Git (or the GitHub app's repository selection),
  pushes to `main` do **not** auto-deploy the frontend. The v2 production
  deployment was nevertheless created through the Vercel connector with an
  explicit Git source (`hadiaymen/Qubro@main`, commit `aca943ee…`) and built
  server-side to READY.
- Build settings live in the root `vercel.json` (and equivalently in
  `frontend/vercel.json` with `cd ..` for a Git-linked `frontend/` root):
  - install: `npm install --legacy-peer-deps --include=dev && npm run build --workspace=@qubro/shared`
    (root install is required — plain `npm install` crashes in npm's
    arborist on this workspace; `@qubro/shared` must be built before the
    frontend type-checks against its `dist/*.d.ts`)
  - build: `npm run build --workspace=@qubro/frontend` (`tsc -b && vite build`), output `frontend/dist/`
  - SPA rewrite: all paths → `/index.html` (so `/dashboard`,
    `/join/<token>` etc. serve the app)
- Fonts: Inter + Source Code Pro load from Google Fonts CDN and the
  Material Symbols subset is embedded as a base64 data URI in
  `frontend/src/styles/index.css`, because this repo is published via a
  text-only snapshot push that cannot carry binary `.woff2` files. The
  source font files stay local in `frontend/public/fonts/` (gitignored).
- Env vars (Production + Preview + Development):

  | Name | Value |
  |---|---|
  | `VITE_API_URL` | `https://qubro-backend.onrender.com` |
  | `VITE_WS_URL` | `https://qubro-backend.onrender.com` |

  These are baked in at build time — changing them requires a redeploy.

## Backend (Render)

- Service `qubro-backend`, free Node web service, Singapore region,
  repo `hadiaymen/Qubro`, branch `main`, auto-deploy on commit.
  Blueprint: `render.yaml` at the repo root (copy in `backend/render.yaml`).
- Build (from repo root — the backend depends on the `@qubro/shared`
  workspace package):
  `npm install --legacy-peer-deps && npm run build --workspace=@qubro/shared && npx prisma generate --schema=backend/prisma/schema.prisma && npm run build --workspace=@qubro/backend`
- Start: `cd backend && npx prisma migrate deploy && npm start`
  (migrations run on every start; they are idempotent).
- Health check path: `/api/health`.
- Env vars (names only):

  | Name | Notes |
  |---|---|
  | `DATABASE_URL` | **Missing — user must set it (see above)** |
  | `SESSION_SECRET` | Long random value generated at service creation; never committed |
  | `FRONTEND_URL` | `https://qubro.vercel.app` (exact CORS origin) |
  | `SESSION_TTL_MINUTES` | `120` |
  | `NODE_ENV` | `production` |
  | `PORT` | Set automatically by Render |

## Publishing source (GitHub)

A real `git push` is not possible from the Muse VM (no credentials), so
the repo is published with the GitHub connector's **snapshot push**
(text/UTF-8 files only, ≤2,000 files / 16 MiB): tracked + unignored
untracked files, excluding `node_modules/`, `dist/`, `design/`, `.env`,
`*.tsbuildinfo`, and the binary font files (embedded instead, see above).
Each snapshot is one commit on `main`; local Git history is not preserved
on GitHub. A snapshot push does not by itself prove either host deployed:
verify Render's deploy list and create/verify the Vercel production
deployment explicitly until persistent Git integration is enabled.

## Local run

```bash
cp .env.example .env        # fill in real values (names only in the example)
npm install --legacy-peer-deps
npm run build --workspace=@qubro/shared
npm run dev:backend         # backend on :4000 (needs DATABASE_URL)
npm run dev:frontend        # frontend on :5173
```

Tests: `npm test` (workspaces), Playwright E2E in `tests/`
(`cd tests && npm install && npx playwright install chromium && npm test`).

## Rollback

- **Frontend:** Vercel → project `qubro` → Deployments → previous
  production deployment → **Promote to Production** (instant, no rebuild).
- **Backend:** Render → `qubro-backend` → Deploys → previous deploy →
  **Rollback**. Note migrations already applied are not reverted —
  check `backend/prisma/migrations/` before rolling back across a schema
  change.
- **Source:** snapshot pushes are ordinary commits on `main`; revert the
  commit on GitHub (web UI) and Render redeploys the reverted state (frontend needs a manual redeploy until Git-linking is enabled).

## QR origin configuration

Production must keep these origins aligned and must not mix localhost/LAN
values into the public deployment:

- Frontend QR origin: `https://qubro.vercel.app`
- Backend API/WebSocket origin: `https://qubro-backend.onrender.com`
- Render env: `FRONTEND_URL`, `PUBLIC_FRONTEND_URL`, and
  `PUBLIC_BACKEND_URL` as declared in `render.yaml`; `ALLOW_LAN_ORIGINS=false`
  in production.
- Vercel env: `VITE_API_URL` and `VITE_WS_URL` point to the Render backend;
  `VITE_FRONTEND_URL`, if set, is `https://qubro.vercel.app`.

If the backend is down or `DATABASE_URL` is missing, session creation fails
before a token exists, so the UI shows an explicit creating/error state rather
than a placeholder QR. `www.qudronodes.vercel.app` is not an active verified
QUBRO domain and must not be encoded into QR codes.
