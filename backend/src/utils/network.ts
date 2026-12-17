import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
import { env, normalizeOrigin } from '../config/env.js';

export interface NetworkInfo {
  environment: string;
  frontendOrigin: string | null;
  backendOrigin: string | null;
  lanFrontendOrigin: string | null;
  lanBackendOrigin: string | null;
  lanAddress: string | null;
  source: 'configured' | 'detected-lan' | 'public' | 'unavailable';
  message: string;
}

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '::1' || host.startsWith('127.');
}

export function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function isLanHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return isPrivateIpv4(host) || host.endsWith('.local');
}

/**
 * Pick a phone-reachable RFC1918 IPv4 address. Loopback, link-local,
 * CGNAT/container and public addresses are deliberately not presented as
 * a home LAN address. 192.168/16 is preferred, then 10/8, then 172.16/12.
 */
export function detectLanIpv4(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): string | null {
  const candidates: string[] = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== 'IPv4') continue;
      if (isPrivateIpv4(entry.address)) candidates.push(entry.address);
    }
  }
  const rank = (address: string): number =>
    address.startsWith('192.168.') ? 0 : address.startsWith('10.') ? 1 : 2;
  return candidates.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0] ?? null;
}

/**
 * Browser-origin policy shared by REST CORS and Socket.IO.
 * Production: exact configured origins only. Development/test: exact
 * origins plus private-LAN/.local/loopback frontend origins so a phone
 * opening http://192.168.x.x:5173 can reach the API and WebSocket.
 * Non-browser clients send no Origin and still must present a token.
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (env.frontendUrls.includes(normalized)) return true;
  if (!env.allowLanOrigins) return false;
  const url = new URL(normalized);
  return isLoopbackHostname(url.hostname) || isLanHostname(url.hostname);
}

export function getNetworkInfo(): NetworkInfo {
  if (env.nodeEnv === 'production') {
    const frontendOrigin =
      env.publicFrontendUrl ??
      (isLoopbackHostname(new URL(env.frontendUrl).hostname) ? null : env.frontendUrl);
    return {
      environment: env.nodeEnv,
      frontendOrigin,
      backendOrigin: env.publicBackendUrl,
      lanFrontendOrigin: null,
      lanBackendOrigin: null,
      lanAddress: null,
      source: frontendOrigin ? 'public' : 'unavailable',
      message: frontendOrigin
        ? 'QR codes use the configured public frontend origin.'
        : 'Set PUBLIC_FRONTEND_URL or FRONTEND_URL to the public frontend origin.',
    };
  }

  const lanAddress = detectLanIpv4();
  const detectedFrontend = lanAddress ? `http://${lanAddress}:${env.frontendPort}` : null;
  const detectedBackend = lanAddress ? `http://${lanAddress}:${env.port}` : null;
  const lanFrontendOrigin = env.lanFrontendUrl ?? detectedFrontend;
  const lanBackendOrigin = env.lanBackendUrl ?? detectedBackend;
  const configured = Boolean(env.lanFrontendUrl || env.lanBackendUrl);
  return {
    environment: env.nodeEnv,
    frontendOrigin: lanFrontendOrigin,
    backendOrigin: lanBackendOrigin,
    lanFrontendOrigin,
    lanBackendOrigin,
    lanAddress,
    source: configured ? 'configured' : lanFrontendOrigin ? 'detected-lan' : 'unavailable',
    message: lanFrontendOrigin
      ? 'QR codes use a LAN-reachable frontend origin, never localhost.'
      : 'No private LAN IPv4 address was detected. Set LAN_FRONTEND_URL (for example http://192.168.1.20:5173) and LAN_BACKEND_URL, or open the dashboard through the computer LAN address.',
  };
}

/** Build the phone joining URL from explicit/detected config, never headers. */
export function joinUrlFor(sessionId: string, joinToken: string): string | null {
  const origin = getNetworkInfo().frontendOrigin;
  if (!origin) return null;
  if (isLoopbackHostname(new URL(origin).hostname)) return null;
  return `${origin}/join/${encodeURIComponent(sessionId)}.${encodeURIComponent(joinToken)}`;
}
