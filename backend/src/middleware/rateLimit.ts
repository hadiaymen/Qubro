import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import { env } from '../config/env.js';

/**
 * Per-IP rate limit on all REST routes.
 * Factory (not a module singleton) so each app instance gets its own
 * bucket store — important for tests and embedded use.
 */
export function createIpRateLimit(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'rate_limited', message: 'too many requests from this IP' } },
  });
}

/**
 * Per-session rate limit (keyed by the `:id` route param or body sessionId),
 * applied on top of the per-IP limit. Falls back to IP when no session id
 * is present so the bucket still exists.
 */
export function createSessionRateLimit(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) =>
      (req.params.id as string | undefined) ??
      (req.body?.sessionId as string | undefined) ??
      req.ip ??
      'unknown',
    message: { error: { code: 'rate_limited', message: 'too many requests for this session' } },
  });
}

/**
 * Stricter per-IP limit for unauthenticated session creation
 * (RATE_LIMIT_CREATE_MAX per window, default 60/min).
 */
export function createSessionCreateRateLimit(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitCreateMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: { code: 'rate_limited', message: 'too many sessions created from this IP' },
    },
  });
}

/** Simple fixed-window limiter for Socket.IO events (per socket). */
export class SocketRateLimiter {
  private counts = new Map<string, { windowStart: number; count: number }>();

  constructor(private readonly maxPerMinute: number) {}

  /** Returns true when the event is allowed, false when throttled. */
  allow(socketId: string): boolean {
    const now = Date.now();
    const entry = this.counts.get(socketId);
    if (!entry || now - entry.windowStart >= 60_000) {
      this.counts.set(socketId, { windowStart: now, count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= this.maxPerMinute;
  }

  forget(socketId: string): void {
    this.counts.delete(socketId);
  }
}
