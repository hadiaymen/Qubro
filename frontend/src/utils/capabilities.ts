import type { Capabilities } from '@qubro/shared';

/** Honest capability detection — reports what the browser actually exposes, never assumes. */
export async function detectCapabilities(): Promise<Capabilities> {
  const nav = navigator;
  const webWorker = typeof Worker !== 'undefined';
  const webAssembly = typeof WebAssembly !== 'undefined' && typeof WebAssembly.instantiate === 'function';
  // WebGPU probe: presence of navigator.gpu only; requesting an adapter is done
  // lazily by the caller, and a missing adapter means "not available".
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
  const hardwareConcurrency = nav.hardwareConcurrency ?? 1;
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

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) ? 'Mobile' : 'Desktop';
  const browser = /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${mobile} · ${browser}`;
}
