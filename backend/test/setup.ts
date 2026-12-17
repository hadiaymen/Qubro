import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Test environment: a dedicated `qubro_test` PostgreSQL database.
 * DATABASE_URL comes from backend/.env (dev DB) with the database name
 * swapped to qubro_test, or from TEST_DATABASE_URL when set.
 * Migrations are applied once per test run.
 */
const backendDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function resolveTestDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  let url = process.env.DATABASE_URL ?? '';
  if (!url) {
    const envPath = join(backendDir, '.env');
    if (existsSync(envPath)) {
      for (const line of readFileSync(envPath, 'utf8').split('\n')) {
        const match = line.match(/^DATABASE_URL=(.+)$/);
        if (match) url = match[1].trim();
      }
    }
  }
  if (!url) {
    throw new Error(
      'Tests need a PostgreSQL database. Set TEST_DATABASE_URL, or create backend/.env ' +
        'with DATABASE_URL pointing at a local Postgres (see backend/README.md).',
    );
  }
  // Swap the database name for qubro_test.
  return url.replace(/\/[^/?]+(\?|$)/, '/qubro_test$1');
}

process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.NODE_ENV = 'test';
process.env.FRONTEND_URL = process.env.FRONTEND_URL ?? 'http://localhost:5173';
// Long ack timeout by default so timers never interfere; the ack-timeout
// test lowers TASK_ACK_TIMEOUT_MS for its own task.
process.env.TASK_ACK_TIMEOUT_MS = process.env.TASK_ACK_TIMEOUT_MS ?? '60000';

execSync('npx prisma migrate deploy', {
  cwd: backendDir,
  env: { ...process.env },
  stdio: 'pipe',
});
