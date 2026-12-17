import { defineConfig, devices } from '@playwright/test';

/**
 * QUBRO acceptance E2E (spec §20, simulated nodes).
 *
 * Starts the REAL backend (Express + Socket.IO + Prisma/Postgres, :4000)
 * and the REAL frontend (Vite dev server, :5173). Prerequisites (see
 * README.md): root `npm install --legacy-peer-deps`,
 * `npm run build --workspace=@qubro/shared`, and `backend/.env` with a
 * DATABASE_URL for the local Postgres.
 *
 * baseURL must be exactly http://localhost:5173 — the backend CORS origin
 * (FRONTEND_URL in backend/.env) is pinned to it, and the QR join URL is
 * built from window.location.origin.
 */
export default defineConfig({
  testDir: './e2e',
  // One worker: the tests share one backend + database, and the §20
  // scenario is timing-sensitive (mid-processing disconnect).
  workers: 1,
  fullyParallel: false,
  // No retries: a flake must be reported, not hidden. (If a run flakes
  // because the design-polish pass changed markup mid-run, re-run once
  // manually and say so.)
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5173',
    actionTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    launchOptions: {
      // Headless WebGL (Three.js viewer) via SwiftShader.
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: [
    {
      // Real backend entry point (no watch mode, so Playwright can stop it).
      command: 'npx tsx src/server.ts',
      cwd: '../backend',
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'npx vite --host localhost --port 5173 --strictPort',
      cwd: '../frontend',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
