# QUBRO — Your Network Is Your Supercomputer.

Browser-based distributed computing platform. Upload a GLB 3D model in the
browser, generate a QR code, connect smartphones as compute nodes, distribute
vertex-transformation workloads, collect and validate results, and reconstruct
the final output.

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

- `SPEC-V2.md` — current specification (authority)
- `SPEC.md` — original specification
- `PLAN.md` — implementation plan
- `ARCHITECTURE.md` — system architecture
- `DEPLOYMENT.md` — deployment guide
- `REPORT.md` — engineering report
