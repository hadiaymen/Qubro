import jsQR from 'jsqr';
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
