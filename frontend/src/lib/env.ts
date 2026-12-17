/**
 * Public env (Vite).
 *
 * Production safety (SPEC-V2 phases 4 + 11): a production build must never
 * hand a phone a localhost QR link or call a localhost backend, even if the
 * host opened the deployed site through a local/preview origin or the env
 * vars were left at their dev values. Explicit non-local env values always
 * win; local values are honoured only in dev builds (LAN/local testing).
 */
export const PUBLIC_FRONTEND_ORIGIN = 'https://qubro.vercel.app';
export const PUBLIC_BACKEND_ORIGIN = 'https://qubro-backend.onrender.com';
const DEV_BACKEND_ORIGIN = 'http://localhost:4000';

function clean(value: string | undefined): string | null {
  const v = value?.trim().replace(/\/+$/, '');
  return v ? v : null;
}

/** True for localhost / loopback / unspecified hosts a phone cannot reach as "this device". */
export function isLocalUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0';
  } catch {
    return false;
  }
}

export function resolveFrontendOrigin(opts: {
  configured?: string;
  currentOrigin?: string;
  isProd: boolean;
}): string {
  const configured = clean(opts.configured);
  if (configured && !(opts.isProd && isLocalUrl(configured))) return configured;
  const current = clean(opts.currentOrigin);
  if (current && !(opts.isProd && isLocalUrl(current))) return current;
  return opts.isProd ? PUBLIC_FRONTEND_ORIGIN : (current ?? 'http://localhost:5173');
}

export function resolveBackendOrigin(opts: { configured?: string; isProd: boolean }): string {
  const configured = clean(opts.configured);
  if (configured && !(opts.isProd && isLocalUrl(configured))) return configured;
  return opts.isProd ? PUBLIC_BACKEND_ORIGIN : DEV_BACKEND_ORIGIN;
}

const isProd = import.meta.env.PROD;

export const API_URL: string = resolveBackendOrigin({
  configured: import.meta.env.VITE_API_URL as string | undefined,
  isProd,
});
export const WS_URL: string = resolveBackendOrigin({
  configured: (import.meta.env.VITE_WS_URL as string | undefined) ?? API_URL,
  isProd,
});
/** Origin encoded into pairing QR codes — the public frontend origin in production, never localhost. */
export const FRONTEND_ORIGIN: string = resolveFrontendOrigin({
  configured: import.meta.env.VITE_FRONTEND_URL as string | undefined,
  currentOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
  isProd,
});
