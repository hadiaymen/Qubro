import jsQR from 'jsqr';
import type { Page } from '@playwright/test';
import { PNG } from 'pngjs';

export const API_URL = process.env.QUBRO_API_URL ?? 'http://localhost:4000';
export const FRONTEND_URL = process.env.QUBRO_FRONTEND_URL ?? 'http://localhost:5173';

export interface TaskInfo {
  id: string;
  sessionId: string;
  nodeId: string | null;
  vertexOffset: number;
  vertexCount: number;
  status: string;
  retryCount: number;
}

export interface NodeInfo {
  id: string;
  deviceLabel: string;
  status: string;
  tasksCompleted: number;
  tasksFailed: number;
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path} -> ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

export async function getTasks(sessionId: string, joinToken: string): Promise<TaskInfo[]> {
  const r = await apiJson<{ tasks: TaskInfo[] }>(`/api/sessions/${sessionId}/tasks`, {
    headers: { 'x-join-token': joinToken },
  });
  return r.tasks;
}

export async function getNodes(sessionId: string, joinToken: string): Promise<NodeInfo[]> {
  const r = await apiJson<{ nodes: NodeInfo[] }>(`/api/sessions/${sessionId}/nodes`, {
    headers: { 'x-join-token': joinToken },
  });
  return r.nodes;
}

/** Poll `fn` until it returns a non-null value or the timeout expires. */
export async function waitFor<T>(
  label: string,
  fn: () => Promise<T | null>,
  timeoutMs = 30_000,
  intervalMs = 100,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  for (;;) {
    try {
      const v = await fn();
      if (v !== null) return v;
    } catch (e) {
      lastError = e;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for: ${label}${lastError ? ` (last error: ${String(lastError)})` : ''}`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** Decode a QR code from the PNG data-URL the SessionQr component renders. */
export function decodeQrDataUrl(dataUrl: string): string {
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  const png = PNG.sync.read(Buffer.from(base64, 'base64'));
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!code) throw new Error('jsQR could not decode the QR image rendered by the app');
  return code.data;
}

/**
 * Simulated slow phone: delay delivery of each task message to the node's
 * Web Worker by `delayMs`. A real 8,000-vertex transform finishes in
 * microseconds, so without this there is no "mid-processing" window in
 * which to disconnect a node — the whole workload would complete before
 * the test could act. This only slows the simulated device (like a slow
 * phone / congested network); it does not change app code or results.
 */
export function slowWorkerInitScript(delayMs: number): string {
  return `
    (() => {
      const OrigWorker = window.Worker;
      window.Worker = class extends OrigWorker {
        postMessage(...args) {
          setTimeout(() => super.postMessage(...args), ${delayMs});
        }
      };
    })();
  `;
}

export const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';


export const LAN_FRONTEND_URL = 'http://192.168.1.100:5173';

/** Transform a LAN QR URL to the equivalent local automation URL. */
export function localJoinUrl(joinUrl: string): string {
  const url = new URL(joinUrl);
  return `${FRONTEND_URL}${url.pathname}`;
}

export interface BrowserIssueLog {
  issues: string[];
  assertClean: () => void;
}

/**
 * Fail a browser flow on page errors, console errors, failed requests and
 * HTTP error responses. Expected navigation aborts during deliberate
 * context closure are ignored only when the test closes that context.
 */
export function watchBrowserIssues(page: Page, label: string): BrowserIssueLog {
  const issues: string[] = [];
  page.on('pageerror', (error) => issues.push(`${label} pageerror: ${String(error)}`));
  page.on('console', (message) => {
    if (message.type() === 'error') issues.push(`${label} console: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? 'unknown failure';
    if (!failure.includes('ERR_ABORTED')) {
      issues.push(`${label} requestfailed: ${request.method()} ${request.url()} ${failure}`);
    }
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      issues.push(`${label} HTTP ${response.status()}: ${response.request().method()} ${response.url()}`);
    }
  });
  return {
    issues,
    assertClean: () => {
      if (issues.length > 0) throw new Error(issues.join('\n'));
    },
  };
}

export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return {
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
    };
  });
  if (overflow.scrollWidth > overflow.clientWidth + 1 || overflow.bodyScrollWidth > overflow.clientWidth + 1) {
    throw new Error(`Horizontal overflow: ${JSON.stringify(overflow)}`);
  }
}
