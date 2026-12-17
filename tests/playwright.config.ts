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
 * The browser automation opens http://localhost:5173, while explicit LAN
 * configuration makes the QR encode http://192.168.1.100:5173. That proves
 * the phone QR is not localhost without pretending this VM owns that LAN
 * address; specs transform only the origin back to localhost to open the
 * same join path in simulated mobile contexts.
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
      env: {
        ...process.env,
        HOST: '0.0.0.0',
        FRONTEND_URL: 'http://localhost:5173',
        LAN_FRONTEND_URL: 'http://192.168.1.100:5173',
        LAN_BACKEND_URL: 'http://192.168.1.100:4000',
        ALLOW_LAN_ORIGINS: 'true',
      },
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npx vite --host 0.0.0.0 --port 5173 --strictPort',
      cwd: '../frontend',
      env: {
        ...process.env,
        VITE_API_URL: 'http://localhost:4000',
        VITE_WS_URL: 'http://localhost:4000',
        VITE_LAN_FRONTEND_URL: 'http://192.168.1.100:5173',
      },
      url: 'http://localhost:5173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
