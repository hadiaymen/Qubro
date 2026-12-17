import 'dotenv/config';

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: num('PORT', 4000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  sessionSecret: process.env.SESSION_SECRET ?? '',
  /** Session TTL in minutes (default 120 = 2 h, spec §8 / ARCH §3). */
  sessionTtlMinutes: num('SESSION_TTL_MINUTES', 120),
  /** Heartbeat interval the clients use (seconds). */
  heartbeatIntervalSeconds: num('HEARTBEAT_INTERVAL_SECONDS', 15),
  /** Missed heartbeats before a node is marked offline (default 3). */
  heartbeatMissLimit: num('HEARTBEAT_MISS_LIMIT', 3),
  /** How long an assigned-but-unacknowledged task waits before requeue (ms). */
  taskAckTimeoutMs: num('TASK_ACK_TIMEOUT_MS', 30_000),
  /** Max retries before a task is Failed (spec §10 / ARCH §3). */
  maxTaskRetries: num('MAX_TASK_RETRIES', 3),
  /** REST rate limit: requests per window per IP. */
  rateLimitWindowMs: num('RATE_LIMIT_WINDOW_MS', 60_000),
  rateLimitMax: num('RATE_LIMIT_MAX', 300),
  /** Socket events per minute per socket before throttling. */
  socketRateLimitPerMinute: num('SOCKET_RATE_LIMIT_PER_MINUTE', 120),
} as const;

export function requireDatabaseUrl(): string {
  if (!env.databaseUrl) {
    throw new Error(
      'DATABASE_URL is not set. Copy backend/.env.example to backend/.env and set it ' +
        'to a PostgreSQL connection string (Supabase Postgres, or a Render Postgres instance). ' +
        'See backend/README.md.',
    );
  }
  return env.databaseUrl;
}
