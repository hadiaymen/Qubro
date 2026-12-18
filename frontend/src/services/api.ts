import { API_URL, buildJoinUrl } from '../lib/env';
import {
  DEFAULT_MINIMUM_NODES,
  DEFAULT_PREPARATION_SECONDS,
  MAX_MINIMUM_NODES,
  MAX_PREPARATION_SECONDS,
  MIN_MINIMUM_NODES,
  MIN_PREPARATION_SECONDS,
  type Capabilities,
  type DeviceInfo,
  type NodeInfo,
  type ResourceMode,
  type SessionInfo,
  type SessionResultInfo,
  type TaskInfo,
  type TransformDescriptor,
  type UpdateWorkflowConfig,
} from '@qubro/shared';

/**
 * REST client for the real Qubro backend (see backend/src/routes/routes.ts).
 * Every request has a bounded timeout: a sleeping/unreachable production
 * backend must produce a meaningful QR/session error, never leave the UI
 * in an indefinite "Creating…" state. Session creation gets a longer
 * budget because a free-tier backend can take ~50 s to wake.
 */
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = 'api_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface SessionTokens {
  hostToken?: string;
  joinToken?: string;
}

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

function authHeaders(t?: SessionTokens): Record<string, string> {
  const h: Record<string, string> = {};
  if (t?.hostToken) h['x-host-token'] = t.hostToken;
  if (t?.joinToken) h['x-join-token'] = t.joinToken;
  return h;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const SESSION_CREATE_TIMEOUT_MS = 70_000;

async function request<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number },
  tokens?: SessionTokens,
): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: callerSignal, ...rest } = init ?? {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onCallerAbort = () => controller.abort();
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...rest,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...authHeaders(tokens), ...(rest.headers ?? {}) },
    });
  } catch (e) {
    const aborted = (e as Error).name === 'AbortError';
    throw new ApiError(
      0,
      aborted
        ? `Backend at ${API_URL} did not respond within ${Math.round(timeoutMs / 1000)} seconds. It may still be waking up, or the production backend/database is unavailable.`
        : `Cannot reach backend at ${API_URL}. Check that the backend is running and reachable from this device. (${(e as Error).message})`,
      aborted ? 'backend_timeout' : 'backend_unreachable',
    );
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
  if (res.status === 204) return undefined as T;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* handled below */
  }
  if (!res.ok) {
    const record = (body ?? {}) as {
      error?: string | { code?: string; message?: string };
      message?: string;
      code?: string;
    };
    const nested = typeof record.error === 'object' ? record.error : null;
    const message =
      nested?.message ??
      (typeof record.error === 'string' ? record.error : undefined) ??
      record.message ??
      `Request failed (${res.status})`;
    throw new ApiError(res.status, message, nested?.code ?? record.code ?? 'api_error');
  }
  if (body === null) {
    throw new ApiError(res.status, 'Backend returned an empty or non-JSON response.', 'invalid_response');
  }
  return body as T;
}

function invalid(message: string): ApiError {
  return new ApiError(502, `Backend returned an invalid response: ${message}`, 'invalid_response');
}

function assertSession(value: unknown): SessionInfo {
  const s = value as Partial<SessionInfo> | null;
  if (
    !s || typeof s.id !== 'string' || !s.id || typeof s.code !== 'string' || !s.code ||
    typeof s.expiresAt !== 'string' || Number.isNaN(Date.parse(s.expiresAt)) ||
    typeof s.createdAt !== 'string' || typeof s.vertexCount !== 'number'
  ) {
    throw invalid('missing session id, code, expiry or vertex count');
  }
  // Workflow config (SPEC-V5): older backends omit both fields, so default
  // them; a present-but-malformed value is an invalid response, not
  // something to silently paper over.
  const minimumNodes = s.minimumNodes ?? DEFAULT_MINIMUM_NODES;
  const preparationSeconds = s.preparationSeconds ?? DEFAULT_PREPARATION_SECONDS;
  if (
    !Number.isInteger(minimumNodes) ||
    minimumNodes < MIN_MINIMUM_NODES ||
    minimumNodes > MAX_MINIMUM_NODES ||
    !Number.isInteger(preparationSeconds) ||
    preparationSeconds < MIN_PREPARATION_SECONDS ||
    preparationSeconds > MAX_PREPARATION_SECONDS
  ) {
    throw invalid('malformed workflow configuration (minimumNodes/preparationSeconds)');
  }
  return { ...(s as SessionInfo), minimumNodes, preparationSeconds };
}

function assertNode(value: unknown): NodeInfo {
  const n = value as Partial<NodeInfo> | null;
  if (!n || typeof n.id !== 'string' || !n.id || typeof n.sessionId !== 'string' || !n.capabilities) {
    throw invalid('missing node id, session id or capabilities');
  }
  return n as NodeInfo;
}

export interface HealthResponse {
  status: string;
  db?: string;
  uptimeSeconds?: number;
  [k: string]: unknown;
}

export interface CreateSessionRequest {
  resourceMode?: ResourceMode;
  modelName?: string;
  vertexCount?: number;
  transform?: TransformDescriptor;
  /** Connected nodes required before processing (UI: 1..20; default 1). */
  minimumNodes?: number;
  /** Preparation-stage budget in seconds (0..300; default 45). */
  preparationSeconds?: number;
}

/**
 * PATCH workflow config — provide at least one field. minimumNodes /
 * preparationSeconds lock once tasks exist; resourceMode may change on a
 * live session (applies to new task assignments).
 */
export type UpdateWorkflowConfigRequest = UpdateWorkflowConfig;

export interface CreateSessionResponse {
  session: SessionInfo;
  /** Raw join token — shown once to the host; never stored server-side in plain text. */
  joinToken: string;
  /** Raw host token — shown once; needed for task creation, revocation and host socket auth. */
  hostToken: string;
  /** Backend-constructed phone URL from explicit/public/LAN config, or null. */
  joinUrl: string | null;
  network: NetworkInfo | null;
}

export interface JoinResponse {
  node: NodeInfo;
  deduped: boolean;
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  networkInfo: () =>
    request<{ network: NetworkInfo }>('/api/network-info').then((r) => {
      if (!r.network || typeof r.network.message !== 'string') throw invalid('missing network info');
      return r.network;
    }),
  createSession: async (body: CreateSessionRequest): Promise<CreateSessionResponse> => {
    const r = await request<Partial<CreateSessionResponse>>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(body),
      timeoutMs: SESSION_CREATE_TIMEOUT_MS,
    });
    const session = assertSession(r.session);
    if (typeof r.joinToken !== 'string' || r.joinToken.length < 10) {
      throw invalid('missing join token; no QR code was generated');
    }
    if (typeof r.hostToken !== 'string' || r.hostToken.length < 10) {
      throw invalid('missing host token; no QR code was generated');
    }
    // Re-validate the backend URL against this exact session/token. If it
    // is absent/invalid, buildJoinUrl falls back to the configured
    // phone-reachable origin or returns null for an explicit UI error.
    const joinUrl = buildJoinUrl(session.id, r.joinToken, r.joinUrl ?? null);
    return {
      session,
      joinToken: r.joinToken,
      hostToken: r.hostToken,
      joinUrl,
      network: r.network ?? null,
    };
  },
  getSession: (id: string, tokens: SessionTokens) =>
    request<{ session: SessionInfo }>(`/api/sessions/${encodeURIComponent(id)}`, undefined, tokens)
      .then((r) => assertSession(r.session)),
  /**
   * Host-only: update minimumNodes/preparationSeconds. The backend only
   * allows this while the session is live and before any task exists
   * (409 once processing has started).
   */
  updateWorkflowConfig: (id: string, body: UpdateWorkflowConfigRequest, hostToken: string) =>
    request<{ session: SessionInfo }>(
      `/api/sessions/${encodeURIComponent(id)}/workflow`,
      { method: 'PATCH', body: JSON.stringify(body) },
      { hostToken },
    ).then((r) => assertSession(r.session)),
  joinSession: async (
    id: string,
    body: {
      joinToken: string;
      deviceFingerprint: string;
      deviceLabel: string;
      deviceInfo: DeviceInfo;
      capabilities: Capabilities;
    },
  ): Promise<JoinResponse> => {
    const r = await request<Partial<JoinResponse>>(`/api/sessions/${encodeURIComponent(id)}/join`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return { node: assertNode(r.node), deduped: Boolean(r.deduped) };
  },
  revokeSession: (id: string, hostToken: string) =>
    request<void>(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }, { hostToken }),
  stopSession: (id: string, hostToken: string) =>
    request<{ sessionId: string; cancelledTasks: number }>(
      `/api/sessions/${encodeURIComponent(id)}/stop`,
      { method: 'POST', body: JSON.stringify({}) },
      { hostToken },
    ),
  getNodes: (sessionId: string, tokens: SessionTokens) =>
    request<{ nodes: NodeInfo[] }>(`/api/sessions/${encodeURIComponent(sessionId)}/nodes`, undefined, tokens)
      .then((r) => {
        if (!Array.isArray(r.nodes)) throw invalid('nodes is not an array');
        return r.nodes.map(assertNode);
      }),
  getTasks: (sessionId: string, tokens: SessionTokens) =>
    request<{ tasks: TaskInfo[] }>(`/api/sessions/${encodeURIComponent(sessionId)}/tasks`, undefined, tokens)
      .then((r) => {
        if (!Array.isArray(r.tasks)) throw invalid('tasks is not an array');
        return r.tasks;
      }),
  getResults: (sessionId: string, tokens: SessionTokens) =>
    request<{ results: SessionResultInfo[] }>(`/api/sessions/${encodeURIComponent(sessionId)}/results`, undefined, tokens)
      .then((r) => {
        if (!Array.isArray(r.results)) throw invalid('results is not an array');
        return r.results;
      }),
  /** Create ONE task (the backend takes a single batch per call). */
  createTask: (body: { sessionId: string; vertexOffset: number; vertexCount: number; transform: TransformDescriptor; data: string }, hostToken: string) =>
    request<{ task: TaskInfo }>('/api/tasks', { method: 'POST', body: JSON.stringify(body) }, { hostToken }).then((r) => {
      if (!r.task?.id) throw invalid('missing created task id');
      return r.task;
    }),
  heartbeat: (nodeId: string, joinToken: string) =>
    request<{ node: NodeInfo }>(`/api/nodes/${encodeURIComponent(nodeId)}/heartbeat`, { method: 'POST', body: JSON.stringify({ joinToken }) })
      .then((r) => ({ node: assertNode(r.node) })),
  removeNode: (nodeId: string, tokens: { joinToken?: string; hostToken?: string }, opts?: { keepalive?: boolean }) =>
    request<void>(`/api/nodes/${encodeURIComponent(nodeId)}`, { method: 'DELETE', body: JSON.stringify(tokens), keepalive: opts?.keepalive }),
};
