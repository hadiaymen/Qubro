import 'dotenv/config';

/**
 * Numeric env var with a fallback and a sane range. Out-of-range values
 * are clamped rather than trusted: a negative SESSION_TTL_MINUTES would
 * expire every session instantly, RATE_LIMIT_MAX=0 would block all
 * traffic, and a negative TASK_ACK_TIMEOUT_MS would requeue tasks in a
 * hot loop.
 */
function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  return fallback;
}

/** Normalise an explicitly configured origin; invalid values are ignored. */
export function normalizeOrigin(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

function originList(...rawValues: Array<string | undefined>): string[] {
  const origins = new Set<string>();
  for (const raw of rawValues) {
    for (const part of (raw ?? '').split(',')) {
      const origin = normalizeOrigin(part);
      if (origin) origins.add(origin);
    }
  }
  return [...origins];
}

function num(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const frontendUrls = originList(
  process.env.FRONTEND_URL ?? 'http://localhost:5173',
  process.env.FRONTEND_URLS,
  process.env.PUBLIC_FRONTEND_URL,
  process.env.LAN_FRONTEND_URL,
);

export const env = {
  nodeEnv,
  host: process.env.HOST?.trim() || '0.0.0.0',
  port: num('PORT', 4000, 1, 65535),
  databaseUrl: process.env.DATABASE_URL ?? '',
  // Exact configured CORS origins. FRONTEND_URL remains the primary origin;
  // FRONTEND_URLS may add explicit preview/LAN origins. Request Host and
  // X-Forwarded-Host headers are never used to construct QR URLs.
  frontendUrl: frontendUrls[0] ?? 'http://localhost:5173',
  frontendUrls,
  publicFrontendUrl: normalizeOrigin(process.env.PUBLIC_FRONTEND_URL),
  publicBackendUrl: normalizeOrigin(process.env.PUBLIC_BACKEND_URL),
  lanFrontendUrl: normalizeOrigin(process.env.LAN_FRONTEND_URL),
  lanBackendUrl: normalizeOrigin(process.env.LAN_BACKEND_URL),
  frontendPort: num('FRONTEND_PORT', 5173, 1, 65535),
  allowLanOrigins: bool('ALLOW_LAN_ORIGINS', nodeEnv !== 'production'),
  /** Session TTL in minutes (default 120 = 2 h, spec §8 / ARCH §3). */
  sessionTtlMinutes: num('SESSION_TTL_MINUTES', 120, 1, 60 * 24 * 7),
  /**
   * Hours an ended/expired session (with its nodes, tasks, results and
   * activity rows, via cascade) is kept before the sweeper deletes it.
   * Bounds database growth; live sessions are never pruned.
   */
  sessionRetentionHours: num('SESSION_RETENTION_HOURS', 24, 1, 24 * 365),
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
