import type { Capabilities, DeviceInfo } from '@qubro/shared';

/** Honest capability detection — reports what the browser actually exposes, never assumes. */
export async function detectCapabilities(): Promise<Capabilities> {
  const nav = navigator;
  const webWorker = typeof Worker !== 'undefined';
  const webAssembly = typeof WebAssembly !== 'undefined' && typeof WebAssembly.instantiate === 'function';
  // WebGPU probe: presence of navigator.gpu only; requesting an adapter is done
  // lazily by the caller, and a missing adapter means "not available".
  // QUBRO execution is CPU Web Worker; WebGPU is detection only.
  let webGpu = false;
  try {
    const gpu = (nav as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
    if (gpu?.requestAdapter) {
      const adapter = await Promise.race([
        gpu.requestAdapter(),
        new Promise<null>((res) => setTimeout(() => res(null), 3000)),
      ]);
      webGpu = adapter !== null;
    }
  } catch {
    webGpu = false;
  }
  const hardwareConcurrency =
    typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : null;
  const deviceMemoryGb =
    typeof (nav as Navigator & { deviceMemory?: number }).deviceMemory === 'number'
      ? (nav as Navigator & { deviceMemory: number }).deviceMemory
      : null;
  let batteryLevel: number | null = null;
  let batteryCharging: boolean | null = null;
  try {
    const getBattery = (nav as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> }).getBattery;
    if (getBattery) {
      const b = await Promise.race([
        getBattery.call(nav),
        new Promise<null>((res) => setTimeout(() => res(null), 2000)),
      ]);
      if (b) {
        batteryLevel = b.level;
        batteryCharging = b.charging;
      }
    }
  } catch {
    /* battery API unavailable — leave null */
  }
  return {
    webWorker,
    webAssembly,
    webGpu,
    hardwareConcurrency,
    deviceMemoryGb,
    batteryLevel,
    batteryCharging,
    online: nav.onLine,
  };
}

interface UserAgentDataLike {
  platform?: string;
  mobile?: boolean;
  brands?: Array<{ brand: string; version: string }>;
}

function parseBrowser(ua: string, uaData?: UserAgentDataLike): { browser: string | null; version: string | null } {
  const brand = uaData?.brands?.find((b) => !/not.*brand/i.test(b.brand));
  if (brand) return { browser: brand.brand, version: brand.version || null };
  const patterns: Array<[string, RegExp]> = [
    ['Edge', /Edg\/([\d.]+)/],
    ['Opera', /OPR\/([\d.]+)/],
    ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
    ['Safari', /Version\/([\d.]+).*Safari/],
  ];
  for (const [browser, pattern] of patterns) {
    const match = ua.match(pattern);
    if (match) return { browser, version: match[1] ?? null };
  }
  return { browser: null, version: null };
}

function parseOs(ua: string, platform: string | null): string | null {
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
  if (/CrOS/i.test(ua)) return 'ChromeOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return platform;
}

/** Structured, non-fingerprinting device details for the host dashboard. */
export function detectDeviceInfo(): DeviceInfo {
  const nav = navigator as Navigator & { userAgentData?: UserAgentDataLike; connection?: { effectiveType?: string; type?: string } };
  const ua = nav.userAgent ?? '';
  const platform = nav.userAgentData?.platform ?? nav.platform ?? null;
  const { browser, version } = parseBrowser(ua, nav.userAgentData);
  const deviceType: DeviceInfo['deviceType'] =
    /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))
      ? 'tablet'
      : nav.userAgentData?.mobile || /Android|iPhone|iPod|Mobile/i.test(ua)
        ? 'mobile'
        : ua
          ? 'desktop'
          : 'unknown';
  let timezone: string | null = null;
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    timezone = null;
  }
  return {
    browser,
    browserVersion: version,
    operatingSystem: parseOs(ua, platform),
    platform: platform || null,
    deviceType,
    networkType: nav.connection?.effectiveType ?? nav.connection?.type ?? null,
    language: nav.language || null,
    timezone,
    screen: typeof window !== 'undefined'
      ? { width: window.screen.width, height: window.screen.height, pixelRatio: window.devicePixelRatio || 1 }
      : null,
  };
}

export function deviceLabel(info: DeviceInfo = detectDeviceInfo()): string {
  const type = info.deviceType === 'unknown' ? 'Device' : info.deviceType[0].toUpperCase() + info.deviceType.slice(1);
  return `${type} · ${info.browser ?? 'Browser'}`;
}
