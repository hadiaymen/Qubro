# QUBRO — Your Network Is Your Supercomputer.

Browser-based distributed computing platform. Upload a GLB 3D model in the
browser (the original preview stays hidden), click CREATE to generate a secure
QR session, connect the required smartphones as compute nodes, distribute
vertex-transformation workloads, collect and validate results, reveal the
reconstructed geometry top-to-bottom, then orbit/zoom/pan and transform it
interactively.

## Structure

- `frontend/` — React 19 + TypeScript + Vite + Tailwind + shadcn/ui + Three.js (Vercel)
- `backend/` — Node.js + TypeScript + Express + Socket.IO + Prisma (Render)
- `shared/` — shared types + vertex-transform math + validation (no dependencies)
- `design/` — Stitch design references only (not shipped)
- `tests/` — Playwright E2E

## Live

- Frontend: https://qubro.vercel.app (Vercel project `qubro`)
- Backend: https://qubro-backend.onrender.com (Render service
  `qubro-backend`) — healthy once the production `DATABASE_URL` is set in
  Render; see `DEPLOYMENT.md` for the one manual step.
- Source: https://github.com/hadiaymen/Qubro

## Quick start

```bash
cp .env.example .env        # fill in real values
npm install --legacy-peer-deps
npm run build --workspace=@qubro/shared
npm run dev:backend         # backend on :4000 (needs DATABASE_URL)
npm run dev:frontend        # frontend on :5173
```

## Docs

- `SPEC-V5.md` — QR-first distributed 3D workflow specification
- `SPEC-V3.md` / `SPEC-V4-QR-BUGFIX.md` — earlier verification and QR
  pairing specifications
- `SPEC-V2.md` / `SPEC.md` — earlier specifications
- `PLAN.md` — implementation plan
- `ARCHITECTURE.md` — system architecture
- `DEPLOYMENT.md` — deployment guide
- `REPORT-V5.md` — latest QR-first workflow verification report
- `REPORT-V3.md` — earlier engineering verification report
- `REPORT-V2.md` / `REPORT.md` — earlier engineering reports

## QR / LAN phone testing

Production QR codes encode `https://qubro.vercel.app/join/<sessionId>.<joinToken>`
only after the backend has created a real session and issued a real token.
They never encode localhost. For local phone testing, run the frontend and
backend on `0.0.0.0`, open the dashboard through the computer's real LAN IPv4
address (for example `http://192.168.1.100:5173`), or set
`LAN_FRONTEND_URL`/`LAN_BACKEND_URL` on the backend and
`VITE_LAN_FRONTEND_URL`/`VITE_LAN_BACKEND_URL` on the frontend. The phone and
computer must be on the same network. `GET /api/network-info` reports the
origins the backend will use; it does not trust forwarded host headers.
