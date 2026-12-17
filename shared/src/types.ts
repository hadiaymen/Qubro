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

export interface SessionInfo {
  id: string;
  code: string; // e.g. QUBRO-82941
  status: SessionStatus;
  resourceMode: ResourceMode;
  modelName: string | null;
  vertexCount: number;
  transform: TransformDescriptor | null;
  expiresAt: string;
  createdAt: string;
}

export interface NodeInfo {
  id: string;
  sessionId: string;
  deviceLabel: string;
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
  hardwareConcurrency: number;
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
}

/** Socket.IO event names (server -> client and client -> server). */
export const SocketEvents = {
  sessionCreated: 'session:created',
  nodeJoined: 'node:joined',
  nodeLeft: 'node:left',
  taskAssigned: 'task:assigned',
  taskProgress: 'task:progress',
  taskCompleted: 'task:completed',
  taskFailed: 'task:failed',
  sessionEnded: 'session:ended',
  heartbeat: 'node:heartbeat',
  claimTask: 'task:claim',
  submitResult: 'task:result',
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
