/** Shared contract between Qubro frontend, backend and node workers. */

/** The single v1 workload operation. */
export type Operation = 'vertex-transform';

/** A 4x4 transform matrix, column-major (three.js Matrix4 layout). */
export type Matrix4 = Float32Array; // length 16

export interface TransformDescriptor {
  type: 'scale' | 'rotate' | 'translate' | 'custom-matrix';
  /** Scale factors [sx, sy, sz] for type 'scale'. */
  scale?: [number, number, number];
  /** Rotation in radians {x, y, z} applied in XYZ order, for type 'rotate'. */
  rotate?: { x: number; y: number; z: number };
  /** Translation [tx, ty, tz] for type 'translate'. */
  translate?: [number, number, number];
  /** 16 column-major numbers for type 'custom-matrix'. */
  matrix?: number[];
}

export type TaskStatus =
  | 'pending'
  | 'assigned'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'requeued';

/**
 * Spec (SPEC-V2 Phase 6) state names for each wire status. The lowercase
 * wire values are the established API contract (DB enum + frontend), so
 * they are NOT renamed: `processing` is the spec's Running state and
 * `requeued` is its Reassigned state (a task that failed/timed out and is
 * awaiting assignment to a node again). Use these labels for display.
 */
export const TASK_STATE_LABELS: Record<
  TaskStatus,
  'Pending' | 'Assigned' | 'Running' | 'Completed' | 'Failed' | 'Reassigned'
> = {
  pending: 'Pending',
  assigned: 'Assigned',
  processing: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  requeued: 'Reassigned',
};

export type NodeStatus = 'online' | 'offline' | 'busy';

export type SessionStatus = 'active' | 'ended' | 'expired';

export type ResourceMode = 'low' | 'balanced' | 'high';

export interface TaskPayload {
  taskId: string;
  sessionId: string;
  operation: Operation;
  /** Byte offset into the vertex array (in vertices, not floats). */
  vertexOffset: number;
  /** Number of vertices in this batch. */
  vertexCount: number;
  transform: TransformDescriptor;
  /** Base64-encoded Float32Array of vertexCount*3 floats (the input vertices). */
  data: string;
}

export interface TaskResult {
  taskId: string;
  sessionId: string;
  nodeId: string;
  /** Number of vertices returned. */
  vertexCount: number;
  /** SHA-256 hex of the returned Float32Array bytes. */
  checksum: string;
  /** Base64-encoded Float32Array of transformed vertices. */
  data: string;
}

/**
 * Workflow configuration (SPEC-V5 §1): processing must not start until at
 * least `minimumNodes` nodes are connected, and the preparation stage
 * (geometry analysis, batching, distribution, validation) is budgeted
 * `preparationSeconds` (default 45 — a target, not a fake timer: work
 * that finishes early may proceed early, work that runs long continues).
 *
 * The host UI offers minimumNodes 1..MAX_MINIMUM_NODES. The backend also
 * accepts 0 (MIN_MINIMUM_NODES) for legacy queue-before-join API clients
 * that create tasks before any node connects; new sessions default to 1.
 */
export const DEFAULT_MINIMUM_NODES = 1;
export const MIN_MINIMUM_NODES = 0;
export const MAX_MINIMUM_NODES = 20;
export const DEFAULT_PREPARATION_SECONDS = 45;
export const MIN_PREPARATION_SECONDS = 0;
export const MAX_PREPARATION_SECONDS = 300;

export interface WorkflowConfig {
  minimumNodes: number;
  preparationSeconds: number;
}

/**
 * PATCH /api/sessions/:id/workflow body. minimumNodes/preparationSeconds
 * lock once processing tasks exist; resourceMode may change any time
 * while the session is live (the scheduler reads it at dispatch, so new
 * caps apply to new assignments without disturbing in-flight tasks).
 */
export interface UpdateWorkflowConfig extends Partial<WorkflowConfig> {
  resourceMode?: ResourceMode;
}

export interface SessionInfo {
  id: string;
  code: string; // e.g. QUBRO-82941
  status: SessionStatus;
  resourceMode: ResourceMode;
  modelName: string | null;
  vertexCount: number;
  transform: TransformDescriptor | null;
  /** Connected (online/busy) nodes required before the first task. */
  minimumNodes: number;
  /** Preparation-stage budget in seconds (SPEC-V5 default 45). */
  preparationSeconds: number;
  expiresAt: string;
  createdAt: string;
}

export interface DeviceInfo {
  browser: string | null;
  browserVersion: string | null;
  operatingSystem: string | null;
  platform: string | null;
  deviceType: 'mobile' | 'tablet' | 'desktop' | 'unknown';
  networkType: string | null;
  language: string | null;
  timezone: string | null;
  screen: { width: number; height: number; pixelRatio: number } | null;
}

export interface NodeInfo {
  id: string;
  sessionId: string;
  deviceLabel: string;
  deviceInfo: DeviceInfo | null;
  capabilities: Capabilities;
  status: NodeStatus;
  tasksCompleted: number;
  tasksFailed: number;
  lastHeartbeat: string;
  joinedAt: string;
}

export interface Capabilities {
  webWorker: boolean;
  webAssembly: boolean;
  webGpu: boolean;
  hardwareConcurrency: number | null; // null when the browser does not report it
  deviceMemoryGb: number | null;
  batteryLevel: number | null; // 0..1, null when unavailable
  batteryCharging: boolean | null;
  online: boolean;
}

export interface TaskInfo {
  id: string;
  sessionId: string;
  nodeId: string | null;
  operation: Operation;
  vertexOffset: number;
  vertexCount: number;
  status: TaskStatus;
  retryCount: number;
  createdAt: string;
  completedAt: string | null;
  /** When the task was most recently assigned to a node (null if never).
   * Optional in the type for client-side literals; the backend always sends it. */
  assignedAt?: string | null;
  /** When a node first claimed/started the task (null if never). */
  startedAt?: string | null;
  /**
   * Measured execution time: completedAt - (startedAt ?? assignedAt),
   * in milliseconds. Null until the task completes. Includes result
   * transmission/validation time on the server side.
   */
  durationMs?: number | null;
  /** Last failure/requeue reason, for honest progress display. */
  lastError?: string | null;
  /** Current acknowledgement/result deadline, when assigned or running. */
  deadline?: string | null;
}

/** A validated task result as returned by GET /api/sessions/:id/results. */
export interface SessionResultInfo {
  taskId: string;
  /** Null when the producing node record has since been removed. */
  nodeId: string | null;
  vertexCount: number;
  checksum: string;
  /** Base64-encoded Float32Array of transformed vertices. */
  data: string;
  validated: boolean;
  createdAt: string;
}

/** Socket.IO event names (server -> client and client -> server). */
export const SocketEvents = {
  sessionCreated: 'session:created',
  nodeJoined: 'node:joined',
  nodeUpdated: 'node:updated',
  nodeLeft: 'node:left',
  taskAssigned: 'task:assigned',
  taskClaimed: 'task:claimed',
  taskProgress: 'task:progress',
  taskCompleted: 'task:completed',
  taskFailed: 'task:failed',
  sessionEnded: 'session:ended',
  /** Host stopped the computation; the session itself stays live. */
  sessionStopped: 'session:stopped',
  heartbeat: 'node:heartbeat',
  heartbeatAck: 'node:heartbeat:ack',
  claimTask: 'task:claim',
  submitResult: 'task:result',
  resultAck: 'task:result:ack',
  failTask: 'task:fail',
  failTaskAck: 'task:fail:ack',
} as const;

/** Resource-mode limits actually enforced by the scheduler. */
export const RESOURCE_LIMITS: Record<
  ResourceMode,
  { maxConcurrentTasksPerNode: number; maxVerticesInFlightPerNode: number }
> = {
  low: { maxConcurrentTasksPerNode: 1, maxVerticesInFlightPerNode: 2000 },
  balanced: { maxConcurrentTasksPerNode: 2, maxVerticesInFlightPerNode: 8000 },
  high: { maxConcurrentTasksPerNode: 4, maxVerticesInFlightPerNode: 20000 },
};

/** Numerical tolerance for distributed-vs-local output comparison. */
export const FLOAT_TOLERANCE = 1e-5;

/** Max GLB upload size in bytes (50 MB, spec §14). */
export const MAX_GLB_BYTES = 50 * 1024 * 1024;
