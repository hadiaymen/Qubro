/**
 * Public env (Vite) and phone-reachable origin resolution.
 *
 * QR rule (SPEC-V3/V4): a phone QR must never encode localhost,
 * 127.0.0.1 or 0.0.0.0. Production uses the configured/public frontend
 * origin. Development uses, in order: VITE_LAN_FRONTEND_URL /
 * VITE_FRONTEND_URL, the backend-provided joinUrl (explicit LAN config or
 * detected RFC1918 address), or the current origin only when that origin
 * is already LAN/public. Opening the dashboard at localhost without LAN
 * configuration yields null so the UI can show an explicit configuration
 * error instead of generating an unscannable-by-phone QR.
 */
export const PUBLIC_FRONTEND_ORIGIN = 'https://qubro.vercel.app';
export const PUBLIC_BACKEND_ORIGIN = 'https://qubro-backend.onrender.com';
const DEV_BACKEND_ORIGIN = 'http://localhost:4000';
const DEV_BACKEND_PORT = '4000';

function clean(value: string | undefined | null): string | null {
  const v = value?.trim().replace(/\/+$/, '');
  if (!v) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host.startsWith('127.');
}

/** True for localhost / loopback / unspecified hosts a phone cannot use as the host computer. */
export function isLocalUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return isLoopbackHostname(host) || host === '0.0.0.0';
  } catch {
    return false;
  }
}

export function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function isLanUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return isPrivateIpv4(host) || host.endsWith('.local');
  } catch {
    return false;
  }
}

export function resolveFrontendOrigin(opts: {
  configured?: string;
  lanConfigured?: string;
  currentOrigin?: string;
  isProd: boolean;
}): string | null {
  const configured = clean(opts.lanConfigured) ?? clean(opts.configured);
  if (configured && !isLocalUrl(configured)) return configured;
  const current = clean(opts.currentOrigin);
  if (opts.isProd) {
    if (current && !isLocalUrl(current)) return current;
    return PUBLIC_FRONTEND_ORIGIN;
  }
  // Development: only a LAN/public current origin is phone-reachable.
  if (current && !isLocalUrl(current)) return current;
  return null;
}

export function resolveBackendOrigin(opts: {
  configured?: string;
  currentOrigin?: string;
  isProd: boolean;
}): string {
  const configured = clean(opts.configured);
  const current = clean(opts.currentOrigin);
  if (opts.isProd) {
    if (configured && !isLocalUrl(configured)) return configured;
    return PUBLIC_BACKEND_ORIGIN;
  }
  // If the phone opened the frontend through the computer's LAN address,
  // a configured localhost backend would point at the phone itself.
  // Derive the backend on the same LAN host unless an explicit LAN/public
  // backend was configured.
  if (current && isLanUrl(current)) {
    if (configured && !isLocalUrl(configured)) return configured;
    const url = new URL(current);
    return `${url.protocol}//${url.hostname}:${DEV_BACKEND_PORT}`;
  }
  if (configured) return configured;
  if (current && !isLocalUrl(current)) {
    const url = new URL(current);
    return `${url.protocol}//${url.hostname}:${DEV_BACKEND_PORT}`;
  }
  return DEV_BACKEND_ORIGIN;
}

const isProd = import.meta.env.PROD;
const currentOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;

export const API_URL: string = resolveBackendOrigin({
  configured: (import.meta.env.VITE_API_URL as string | undefined) ??
    (import.meta.env.VITE_LAN_BACKEND_URL as string | undefined),
  currentOrigin,
  isProd,
});
export const WS_URL: string = resolveBackendOrigin({
  configured: (import.meta.env.VITE_WS_URL as string | undefined) ?? API_URL,
  currentOrigin,
  isProd,
});
/** Phone-reachable QR origin, or null when local LAN configuration is missing. */
export const FRONTEND_ORIGIN: string | null = resolveFrontendOrigin({
  configured: import.meta.env.VITE_FRONTEND_URL as string | undefined,
  lanConfigured: import.meta.env.VITE_LAN_FRONTEND_URL as string | undefined,
  currentOrigin,
  isProd,
});

export const QR_ORIGIN_UNAVAILABLE_MESSAGE =
  'No phone-reachable LAN address is available for the QR code. Open QUBRO through this computer’s LAN address (for example http://192.168.1.20:5173), or set VITE_LAN_FRONTEND_URL and LAN_FRONTEND_URL to that address. A localhost QR cannot be scanned by a phone.';

/**
 * Build/validate the exact joining URL. A backend-provided joinUrl is
 * accepted only when it is non-loopback and its path carries this exact
 * session id + join token; otherwise the configured frontend origin is
 * used. Returns null rather than ever encoding undefined/empty/localhost.
 */
export function buildJoinUrl(
  sessionId: string,
  joinToken: string,
  backendJoinUrl?: string | null,
  frontendOrigin: string | null = FRONTEND_ORIGIN,
): string | null {
  if (!sessionId.trim() || !joinToken.trim()) return null;
  const expectedPath = `/join/${encodeURIComponent(sessionId)}.${encodeURIComponent(joinToken)}`;
  if (backendJoinUrl) {
    try {
      const url = new URL(backendJoinUrl);
      if (!isLocalUrl(url.origin) && url.pathname === expectedPath) return url.toString();
    } catch {
      /* fall through to configured origin */
    }
  }
  if (!frontendOrigin || isLocalUrl(frontendOrigin)) return null;
  return `${frontendOrigin.replace(/\/+$/, '')}${expectedPath}`;
}
