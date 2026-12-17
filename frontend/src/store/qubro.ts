import { create } from 'zustand';
import type { NodeInfo, ResourceMode, SessionInfo, TaskInfo, TaskPayload, TaskResult, TransformDescriptor } from '@qubro/shared';
import type { Group } from 'three';
import type { SocketStatus } from '../services/socket';
import type { GeometryLayoutEntry, ModelStats } from '../utils/glb';
import {
  DEFAULT_WORKFLOW_SETTINGS,
  normalizeWorkflowSettings,
  type WorkflowSettings,
} from '../lib/workflow';

export interface ActivityItem {
  id: string;
  at: string;
  type: string;
  message: string;
}

export interface ModelState {
  name: string;
  sizeBytes: number;
  stats: ModelStats;
  /** Packed vertex positions (x,y,z) extracted from the GLB. */
  vertices: Float32Array;
  /** Parsed GLB scene, held internally until reconstruction is ready. */
  scene: Group;
  /** Mesh vertex ranges/matrix layout used to write results back safely. */
  geometryLayout: GeometryLayoutEntry[];
  /** Object URL of the uploaded GLB, retained for download/debug tooling. */
  objectUrl: string;
  /** Transformed vertices after a completed run (distributed or local). */
  transformedVertices: Float32Array | null;
  /** Comparison of distributed vs local execution, when both exist. */
  comparison: { maxDiff: number; withinTolerance: boolean; checkedAt: string } | null;
}

export interface ModelTransform {
  scale: { x: number; y: number; z: number };
  /** Degrees in UI/state; converted to radians at the Three.js boundary. */
  rotation: { x: number; y: number; z: number };
  position: { x: number; y: number; z: number };
  uniformScale: boolean;
}

export const DEFAULT_MODEL_TRANSFORM: ModelTransform = {
  scale: { x: 1, y: 1, z: 1 },
  rotation: { x: 0, y: 0, z: 0 },
  position: { x: 0, y: 0, z: 0 },
  uniformScale: false,
};

export interface QubroState {
  socketStatus: SocketStatus;
  session: SessionInfo | null;
  /** Stored session id used to restore the host session after reload. */
  sessionId: string | null;
  joinToken: string | null;
  /** Exact phone-reachable joining URL returned/validated at creation. */
  joinUrl: string | null;
  /** Host token (needed for task creation / revocation / host socket auth). */
  hostToken: string | null;
  nodes: NodeInfo[];
  tasks: TaskInfo[];
  activity: ActivityItem[];
  model: ModelState | null;
  /** Task payloads the host created (input vertices per batch), keyed by taskId. */
  taskPayloads: Record<string, TaskPayload>;
  /** Validated node results, keyed by taskId. */
  results: Record<string, TaskResult>;
  transform: TransformDescriptor;
  workflowSettings: WorkflowSettings;
  modelTransform: ModelTransform;
  reconstructionRevealComplete: boolean;
  resourceMode: ResourceMode;
  settings: { autoRequeue: boolean; showCompletedTasks: boolean };
  setSocketStatus: (s: SocketStatus) => void;
  setSession: (s: SessionInfo | null, joinToken?: string | null, hostToken?: string | null, joinUrl?: string | null) => void;
  setNodes: (n: NodeInfo[]) => void;
  upsertNode: (n: NodeInfo) => void;
  removeNode: (id: string) => void;
  setTasks: (t: TaskInfo[]) => void;
  upsertTask: (t: TaskInfo) => void;
  addActivity: (type: string, message: string) => void;
  clearActivity: () => void;
  setModel: (m: ModelState | null) => void;
  setTaskPayloads: (p: Record<string, TaskPayload>) => void;
  /**
   * Record a distribution's tasks and their payloads in ONE store update.
   * Setting them separately let a render observe tasks (plus a fast node's
   * already-arrived result) with payloads still empty, and reconstruction
   * zero-filled the missing batch. Payloads merge so payloads from an
   * earlier distribution in the same session stay available for its tasks.
   */
  setTasksAndPayloads: (t: TaskInfo[], p: Record<string, TaskPayload>) => void;
  addResult: (r: TaskResult) => void;
  setTransform: (t: TransformDescriptor) => void;
  setWorkflowSettings: (p: Partial<WorkflowSettings>) => void;
  setModelTransform: (t: ModelTransform) => void;
  resetModelTransform: () => void;
  setReconstructionRevealComplete: (complete: boolean) => void;
  setResourceMode: (m: ResourceMode) => void;
  setSettings: (p: Partial<QubroState['settings']>) => void;
  setTransformed: (v: Float32Array | null, comparison?: QubroState['model'] extends infer M ? (M extends { comparison: infer C } ? C : never) : never) => void;
  resetSession: () => void;
}

let activitySeq = 0;

const TOKEN_KEY = 'qubro-host-tokens';
interface StoredTokens { sessionId: string; joinToken: string; hostToken: string; joinUrl?: string | null }
function loadStoredTokens(): StoredTokens | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as StoredTokens) : null;
  } catch {
    return null;
  }
}
function saveStoredTokens(t: StoredTokens | null): void {
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(t));
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable — tokens live in memory only */
  }
}
const storedTokens = loadStoredTokens();

export const useQubro = create<QubroState>()((set) => ({
  socketStatus: 'disconnected',
  session: null,
  sessionId: storedTokens?.sessionId ?? null,
  joinToken: storedTokens?.joinToken ?? null,
  joinUrl: storedTokens?.joinUrl ?? null,
  hostToken: storedTokens?.hostToken ?? null,
  nodes: [],
  tasks: [],
  activity: [],
  model: null,
  taskPayloads: {},
  results: {},
  transform: { type: 'scale', scale: [1.5, 1.5, 1.5] },
  workflowSettings: { ...DEFAULT_WORKFLOW_SETTINGS },
  modelTransform: structuredClone(DEFAULT_MODEL_TRANSFORM),
  reconstructionRevealComplete: false,
  resourceMode: 'balanced',
  settings: { autoRequeue: true, showCompletedTasks: true },
  setSocketStatus: (socketStatus) => set({ socketStatus }),
  setSession: (session, joinToken, hostToken, joinUrl) =>
    set((s) => {
      if (!session) {
        // Revoked/ended: clear tokens AND session-scoped state. (Previously
        // `joinToken ?? s.joinToken` kept the old tokens, so a revoked
        // session page stayed "authed" and kept rendering its QR join link,
        // and the dashboard kept showing the dead session's nodes/tasks.)
        saveStoredTokens(null);
        return {
          session: null,
          sessionId: null,
          joinToken: null,
          joinUrl: null,
          hostToken: null,
          nodes: [],
          tasks: [],
          taskPayloads: {},
          results: {},
          model: s.model ? { ...s.model, transformedVertices: null, comparison: null } : null,
          modelTransform: structuredClone(DEFAULT_MODEL_TRANSFORM),
          reconstructionRevealComplete: false,
        };
      }
      // Tokens not passed in are preserved (e.g. refetching session data).
      const jt = joinToken ?? s.joinToken;
      const ht = hostToken ?? s.hostToken;
      const changedSession = s.session !== null && s.session.id !== session.id;
      const storedForThisSession = s.sessionId === session.id;
      const ju = joinUrl !== undefined ? joinUrl : changedSession ? null : storedForThisSession ? s.joinUrl : null;
      if (jt && ht) saveStoredTokens({ sessionId: session.id, joinToken: jt, hostToken: ht, joinUrl: ju });
      // A different session must not inherit the previous session's nodes,
      // tasks, payloads, results or reconstructed output — otherwise the
      // dashboard/results present stale state as the new session's.
      const changed = changedSession;
      if (!changed) return { session, sessionId: session.id, joinToken: jt, joinUrl: ju, hostToken: ht };
      return {
        session,
        sessionId: session.id,
        joinToken: jt,
        joinUrl: ju,
        hostToken: ht,
        nodes: [],
        tasks: [],
        taskPayloads: {},
        results: {},
        model: s.model ? { ...s.model, transformedVertices: null, comparison: null } : null,
        modelTransform: structuredClone(DEFAULT_MODEL_TRANSFORM),
        reconstructionRevealComplete: false,
      };
    }),
  setNodes: (nodes) => set({ nodes }),
  upsertNode: (node) =>
    set((s) => ({
      nodes: s.nodes.some((n) => n.id === node.id)
        ? s.nodes.map((n) => (n.id === node.id ? node : n))
        : [...s.nodes, node],
    })),
  removeNode: (id) => set((s) => ({ nodes: s.nodes.filter((n) => n.id !== id) })),
  setTasks: (tasks) => set({ tasks }),
  upsertTask: (task) =>
    set((s) => ({
      tasks: s.tasks.some((t) => t.id === task.id)
        ? s.tasks.map((t) => (t.id === task.id ? task : t))
        : [...s.tasks, task],
    })),
  addActivity: (type, message) =>
    set((s) => ({
      activity: [
        { id: `act-${Date.now()}-${activitySeq++}`, at: new Date().toISOString(), type, message },
        ...s.activity,
      ].slice(0, 100),
    })),
  clearActivity: () => set({ activity: [] }),
  setModel: (model) =>
    set({
      model,
      modelTransform: structuredClone(DEFAULT_MODEL_TRANSFORM),
      reconstructionRevealComplete: false,
    }),
  setTaskPayloads: (taskPayloads) => set({ taskPayloads }),
  setTasksAndPayloads: (tasks, taskPayloads) =>
    set((s) => {
      // Merge, never downgrade: a fast node's socket/polling updates may
      // already have advanced a created task to completed while its POST
      // was in flight; the creation response carries the stale 'assigned'
      // snapshot and must not clobber that newer state (polling cannot
      // repair it — React Query structural sharing reuses the previous
      // data reference, so the sync effect would not re-run).
      const known = new Map(s.tasks.map((t) => [t.id, t]));
      const sessionId = tasks[0]?.sessionId;
      // Keep earlier tasks from this session (a previous distribution);
      // drop any stale tasks left over from another session.
      const merged = s.tasks.filter(
        (t) => t.sessionId === sessionId && !tasks.some((c) => c.id === t.id),
      );
      for (const t of tasks) merged.push(known.get(t.id) ?? t);
      return { tasks: merged, taskPayloads: { ...s.taskPayloads, ...taskPayloads } };
    }),
  addResult: (result) => set((s) => ({ results: { ...s.results, [result.taskId]: result } })),
  setTransform: (transform) => set({ transform }),
  setWorkflowSettings: (p) =>
    set((s) => ({ workflowSettings: normalizeWorkflowSettings({ ...s.workflowSettings, ...p }) })),
  setModelTransform: (modelTransform) => set({ modelTransform }),
  resetModelTransform: () => set({ modelTransform: structuredClone(DEFAULT_MODEL_TRANSFORM) }),
  setReconstructionRevealComplete: (reconstructionRevealComplete) =>
    set({ reconstructionRevealComplete }),
  setResourceMode: (resourceMode) => set({ resourceMode }),
  setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
  setTransformed: (transformedVertices, comparison) =>
    set((s) =>
      s.model
        ? {
            model: { ...s.model, transformedVertices, comparison: comparison ?? s.model.comparison },
            reconstructionRevealComplete: transformedVertices ? s.reconstructionRevealComplete : false,
          }
        : s,
    ),
  resetSession: () => {
    saveStoredTokens(null);
    set({ session: null, sessionId: null, joinToken: null, joinUrl: null, hostToken: null, nodes: [], tasks: [], taskPayloads: {}, results: {} });
  },
}));
