import 'dotenv/config';

/**
 * Numeric env var with a fallback and a sane range. Out-of-range values
 * are clamped rather than trusted: a negative SESSION_TTL_MINUTES would
 * expire every session instantly, RATE_LIMIT_MAX=0 would block all
 * traffic, and a negative TASK_ACK_TIMEOUT_MS would requeue tasks in a
 * hot loop.
 */
function num(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: num('PORT', 4000, 1, 65535),
  databaseUrl: process.env.DATABASE_URL ?? '',
  // Exact CORS origin; a trailing slash in the env value would silently
  // break every browser request, so normalise it away.
  frontendUrl: (process.env.FRONTEND_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
  sessionSecret: process.env.SESSION_SECRET ?? '',
  /** Session TTL in minutes (default 120 = 2 h, spec §8 / ARCH §3). */
  sessionTtlMinutes: num('SESSION_TTL_MINUTES', 120, 1, 60 * 24 * 7),
  /** Heartbeat interval the clients use (seconds). */
  heartbeatIntervalSeconds: num('HEARTBEAT_INTERVAL_SECONDS', 15, 1, 3600),
  /** Missed heartbeats before a node is marked offline (default 3). */
  heartbeatMissLimit: num('HEARTBEAT_MISS_LIMIT', 3, 1, 100),
  /** How long an assigned-but-unacknowledged task waits before requeue (ms). */
  taskAckTimeoutMs: num('TASK_ACK_TIMEOUT_MS', 30_000, 100, 3_600_000),
  /** Max retries before a task is Failed (spec §10 / ARCH §3). */
  maxTaskRetries: num('MAX_TASK_RETRIES', 3, 0, 100),
  /** REST rate limit: requests per window per IP. */
  rateLimitWindowMs: num('RATE_LIMIT_WINDOW_MS', 60_000, 1_000, 3_600_000),
  rateLimitMax: num('RATE_LIMIT_MAX', 300, 1, 1_000_000),
  /**
   * Session-creation rate limit per IP per window. Session creation is
   * unauthenticated (the session is the security boundary), so it gets a
   * stricter bucket than general traffic to limit session/DB spam.
   */
  rateLimitCreateMax: num('RATE_LIMIT_CREATE_MAX', 60, 1, 1_000_000),
  /** Socket events per minute per socket before throttling. */
  socketRateLimitPerMinute: num('SOCKET_RATE_LIMIT_PER_MINUTE', 120, 1, 1_000_000),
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
