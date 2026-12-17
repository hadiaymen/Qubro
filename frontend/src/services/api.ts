import { API_URL } from '../lib/env';
import type { Capabilities, NodeInfo, ResourceMode, SessionInfo, TaskInfo, TransformDescriptor } from '@qubro/shared';

/**
 * REST client for the real Qubro backend (see backend/src/routes/routes.ts).
 *
 * Auth (backend/src/middleware/auth.ts):
 * - Host routes (create tasks, delete session): header `x-host-token`.
 * - Read routes (get session / nodes / tasks): `x-host-token` OR `x-join-token`.
 * - Node routes (join, heartbeat, delete node): joinToken in the JSON body.
 * - Responses are wrapped: { session }, { nodes }, { tasks }, { task }, { node }.
 * - DELETE session returns 204 No Content.
 */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface SessionTokens {
  hostToken?: string;
  joinToken?: string;
}

function authHeaders(t?: SessionTokens): Record<string, string> {
  const h: Record<string, string> = {};
  if (t?.hostToken) h['x-host-token'] = t.hostToken;
  if (t?.joinToken) h['x-join-token'] = t.joinToken;
  return h;
}

async function request<T>(path: string, init?: RequestInit, tokens?: SessionTokens): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...authHeaders(tokens), ...(init?.headers ?? {}) },
    });
  } catch (e) {
    throw new ApiError(0, `Cannot reach backend at ${API_URL} — is it running? (${(e as Error).message})`);
  }
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      msg = body.error ?? body.message ?? msg;
    } catch {
      /* keep default */
    }
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as T;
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
}

export interface CreateSessionResponse {
  session: SessionInfo;
  /** Raw join token — shown once to the host; never stored server-side in plain text. */
  joinToken: string;
  /** Raw host token — shown once; needed for task creation, revocation and host socket auth. */
  hostToken: string;
}

export interface JoinResponse {
  node: NodeInfo;
  deduped: boolean;
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  createSession: (body: CreateSessionRequest) =>
    request<CreateSessionResponse>('/api/sessions', { method: 'POST', body: JSON.stringify(body) }),
  getSession: (id: string, tokens: SessionTokens) =>
    request<{ session: SessionInfo }>(`/api/sessions/${encodeURIComponent(id)}`, undefined, tokens).then((r) => r.session),
  joinSession: (id: string, body: { joinToken: string; deviceFingerprint: string; deviceLabel: string; capabilities: Capabilities }) =>
    request<JoinResponse>(`/api/sessions/${encodeURIComponent(id)}/join`, { method: 'POST', body: JSON.stringify(body) }),
  revokeSession: (id: string, hostToken: string) =>
    request<void>(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }, { hostToken }),
  getNodes: (sessionId: string, tokens: SessionTokens) =>
    request<{ nodes: NodeInfo[] }>(`/api/sessions/${encodeURIComponent(sessionId)}/nodes`, undefined, tokens).then((r) => r.nodes),
  getTasks: (sessionId: string, tokens: SessionTokens) =>
    request<{ tasks: TaskInfo[] }>(`/api/sessions/${encodeURIComponent(sessionId)}/tasks`, undefined, tokens).then((r) => r.tasks),
  /** Create ONE task (the backend takes a single batch per call). */
  createTask: (body: { sessionId: string; vertexOffset: number; vertexCount: number; transform: TransformDescriptor; data: string }, hostToken: string) =>
    request<{ task: TaskInfo }>('/api/tasks', { method: 'POST', body: JSON.stringify(body) }, { hostToken }).then((r) => r.task),
  heartbeat: (nodeId: string, joinToken: string) =>
    request<{ node: NodeInfo }>(`/api/nodes/${encodeURIComponent(nodeId)}/heartbeat`, { method: 'POST', body: JSON.stringify({ joinToken }) }),
  removeNode: (nodeId: string, tokens: { joinToken?: string; hostToken?: string }, opts?: { keepalive?: boolean }) =>
    request<void>(`/api/nodes/${encodeURIComponent(nodeId)}`, { method: 'DELETE', body: JSON.stringify(tokens), keepalive: opts?.keepalive }),
};
