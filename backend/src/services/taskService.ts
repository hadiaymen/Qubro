import type { PrismaClient, Task } from '@prisma/client';
import {
  SocketEvents,
  type Capabilities,
  type TaskInfo,
  type TaskPayload,
  type TransformDescriptor,
} from '@qubro/shared';
import { env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { verifyToken } from '../utils/tokens.js';
import type { ActivityService } from './activity.js';
import type { Emitter } from './emitter.js';
import type { NodeService } from './nodeService.js';
import { nodeCanAccept, pickNodeForTask, type NodeCandidate } from './scheduler.js';
import type { ValidatorService } from './validator.js';

export interface CreateTaskInput {
  sessionId: string;
  operation?: 'vertex-transform';
  vertexOffset: number;
  vertexCount: number;
  transform: TransformDescriptor;
  data: string;
}

export interface SubmitResultInput {
  nodeId: string;
  joinToken: string;
  vertexCount: number;
  checksum: string;
  data: string;
}

export function toTaskInfo(task: Task): TaskInfo {
  return {
    id: task.id,
    sessionId: task.sessionId,
    nodeId: task.nodeId,
    operation: 'vertex-transform',
    vertexOffset: task.vertexOffset,
    vertexCount: task.vertexCount,
    status: task.status,
    retryCount: task.retryCount,
    createdAt: task.createdAt.toISOString(),
    completedAt: task.completedAt?.toISOString() ?? null,
  };
}

/**
 * Task engine (spec §10, ARCH §3–§4).
 * Lifecycle: Pending → Assigned → Processing → Completed | Failed → Requeued.
 * - Scheduler scores nodes (capability, load, latency, success history) and
 *   enforces shared RESOURCE_LIMITS per resource mode.
 * - Dispatcher pushes assignments over Socket.IO; unacknowledged tasks time
 *   out and requeue (retryCount + 1, max 3, then Failed and surfaced).
 * - On node disconnect, all its Assigned/Processing tasks go back to Pending.
 * - On result validation failure, requeue once to a different node, then fail
 *   (the failed node is excluded; retry cap still applies).
 */
export class TaskService {
  private ackTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Per-session dispatch queue: serializes dispatchPending runs. */
  private dispatchQueues = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly activity: ActivityService,
    private readonly nodes: NodeService,
    private readonly validator: ValidatorService,
    private readonly emitter: Emitter,
  ) {}

  // ---- creation + dispatch ----

  async createTask(input: CreateTaskInput): Promise<Task> {
    const session = await this.prisma.session.findUnique({ where: { id: input.sessionId } });
    if (!session) throw ApiError.notFound('session not found');
    if (session.status !== 'active' || session.expiresAt.getTime() <= Date.now()) {
      throw ApiError.gone('session has ended or expired');
    }

    const task = await this.prisma.task.create({
      data: {
        sessionId: input.sessionId,
        operation: input.operation ?? 'vertex-transform',
        vertexOffset: input.vertexOffset,
        vertexCount: input.vertexCount,
        payload: {}, // filled below once the id exists
        status: 'pending',
      },
    });
    const payload: TaskPayload = {
      taskId: task.id,
      sessionId: input.sessionId,
      operation: 'vertex-transform',
      vertexOffset: input.vertexOffset,
      vertexCount: input.vertexCount,
      transform: input.transform,
      data: input.data,
    };
    const withPayload = await this.prisma.task.update({
      where: { id: task.id },
      data: { payload: JSON.parse(JSON.stringify(payload)) },
    });
    await this.activity.log(
      input.sessionId,
      'task:created',
      `task ${task.id} created (${input.vertexCount} vertices @ offset ${input.vertexOffset})`,
    );
    await this.dispatchPending(input.sessionId);
    return (await this.prisma.task.findUnique({ where: { id: task.id } })) ?? withPayload;
  }

  async listTasks(sessionId: string): Promise<TaskInfo[]> {
    const tasks = await this.prisma.task.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
    });
    return tasks.map(toTaskInfo);
  }

  /**
   * Assign every pending task in a session to the best available node.
   * Called on task creation, node join/heartbeat, and requeue.
   *
   * Runs for one session are serialized: concurrent callers (the host's
   * parallel POST /api/tasks distribution) otherwise snapshot the same
   * pending list and the same node load, duplicate-assigning tasks and
   * overfilling nodes past their resource-mode caps. Serialization keeps
   * the scheduler's load view accurate within this process; assignTask's
   * conditional update is the database-level guarantee that a task is
   * assigned to exactly one node even if dispatchers ever race anyway.
   */
  async dispatchPending(sessionId: string): Promise<void> {
    const previous = this.dispatchQueues.get(sessionId) ?? Promise.resolve();
    const run = previous
      .catch(() => undefined)
      .then(() => this.dispatchPendingLocked(sessionId));
    this.dispatchQueues.set(sessionId, run);
    try {
      await run;
    } finally {
      if (this.dispatchQueues.get(sessionId) === run) {
        this.dispatchQueues.delete(sessionId);
      }
    }
  }

  private async dispatchPendingLocked(sessionId: string): Promise<void> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId } });
    if (!session || session.status !== 'active') return;

    const pending = await this.prisma.task.findMany({
      where: { sessionId, status: { in: ['pending', 'requeued'] } },
      orderBy: { createdAt: 'asc' },
    });
    if (pending.length === 0) return;

    for (const task of pending) {
      const candidates = await this.buildCandidates(sessionId);
      const excluded = new Set((task.failedNodeIds as string[] | null) ?? []);
      const pick = pickNodeForTask(candidates, task.vertexCount, session.resourceMode, excluded);
      if (!pick) continue; // stays pending until a node frees up / joins
      await this.assignTask(task, pick.nodeId);
    }
  }

  private async buildCandidates(sessionId: string): Promise<NodeCandidate[]> {
    const nodes = await this.prisma.node.findMany({ where: { sessionId } });
    const active = await this.prisma.task.findMany({
      where: { sessionId, status: { in: ['assigned', 'processing'] }, nodeId: { not: null } },
      select: { nodeId: true, vertexCount: true },
    });
    const load = new Map<string, { count: number; vertices: number }>();
    for (const t of active) {
      if (!t.nodeId) continue;
      const entry = load.get(t.nodeId) ?? { count: 0, vertices: 0 };
      entry.count += 1;
      entry.vertices += t.vertexCount;
      load.set(t.nodeId, entry);
    }
    return nodes.map((node) => ({
      nodeId: node.id,
      capabilities: node.capabilities as unknown as Capabilities,
      status: node.status,
      activeTasks: load.get(node.id)?.count ?? 0,
      verticesInFlight: load.get(node.id)?.vertices ?? 0,
      tasksCompleted: node.tasksCompleted,
      tasksFailed: node.tasksFailed,
      latencyMs: this.nodes.latencyMs(node.id),
      hasSocket: this.nodes.hasSocket(node.id),
    }));
  }

  private async assignTask(task: Task, nodeId: string): Promise<boolean> {
    const deadline = new Date(Date.now() + env.taskAckTimeoutMs);
    // Atomic claim: only a task that is still pending/requeued may be
    // assigned. Concurrent dispatchPending runs (e.g. the host's parallel
    // POST /api/tasks calls) all snapshot the same pending list; without
    // this status guard every one of them assigned the same task to a
    // (possibly different) node, duplicate-executing the batch. The
    // conditional update lets exactly one dispatcher win; the losers see
    // count 0 and must not log, emit, or arm a timer for the task.
    const claimed = await this.prisma.task.updateMany({
      where: { id: task.id, status: { in: ['pending', 'requeued'] } },
      data: { status: 'assigned', nodeId, deadline },
    });
    if (claimed.count === 0) return false;
    const updated: Task = { ...task, status: 'assigned', nodeId, deadline };
    await this.activity.log(
      task.sessionId,
      'task:assigned',
      `task ${task.id} assigned to node ${nodeId} (retry ${task.retryCount})`,
    );
    this.emitter.toNode(nodeId, SocketEvents.taskAssigned, {
      task: updated.payload as unknown as TaskPayload,
      deadline: deadline.toISOString(),
    });
    this.emitter.toSession(task.sessionId, 'task:progress', {
      task: toTaskInfo(updated),
    });
    this.armAckTimer(task.id);
    return true;
  }

  /**
   * Unacknowledged tasks time out and requeue (retryCount + 1, max 3,
   * then Failed and surfaced via task:failed).
   */
  private armAckTimer(taskId: string): void {
    this.clearAckTimer(taskId);
    // Read at arm time so tests/ops can tune it without a restart.
    const timeoutMs = Number(process.env.TASK_ACK_TIMEOUT_MS ?? env.taskAckTimeoutMs);
    const timer = setTimeout(() => {
      void this.handleAckTimeout(taskId);
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    this.ackTimers.set(taskId, timer);
  }

  private clearAckTimer(taskId: string): void {
    const timer = this.ackTimers.get(taskId);
    if (timer) {
      clearTimeout(timer);
      this.ackTimers.delete(taskId);
    }
  }

  private async handleAckTimeout(taskId: string): Promise<void> {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task || (task.status !== 'assigned' && task.status !== 'processing')) return;
    // A processing task that passed its deadline without a result also
    // requeues — the node may have suspended (spec §15).
    await this.requeueOrFail(task, 'acknowledgement/result timeout');
  }

  // ---- claim / progress ----

  /**
   * Node claims a task (REST or socket). Works for a pending task
   * (node-initiated pull) or acknowledges an assigned task, moving it to
   * Processing. Enforces session membership and resource-mode caps.
   */
  async claimTask(
    taskId: string,
    nodeId: string,
    joinToken: string,
  ): Promise<{ task: TaskInfo; payload: TaskPayload }> {
    const task = await this.getTask(taskId);
    await this.assertNodeInSession(task.sessionId, nodeId, joinToken);

    if (task.status === 'completed') throw ApiError.conflict('task already completed');
    if (task.status === 'failed') throw ApiError.conflict('task has failed');
    if ((task.status === 'assigned' || task.status === 'processing') && task.nodeId !== nodeId) {
      throw ApiError.conflict('task is assigned to another node');
    }

    if (task.status === 'pending' || task.status === 'requeued') {
      const session = await this.prisma.session.findUnique({ where: { id: task.sessionId } });
      const candidates = await this.buildCandidates(task.sessionId);
      const self = candidates.find((c) => c.nodeId === nodeId);
      if (!self || !session) throw ApiError.notFound('node not found in session');
      const excluded = new Set((task.failedNodeIds as string[] | null) ?? []);
      if (excluded.has(nodeId)) {
        throw ApiError.conflict('this node already failed this task; another node must retry it');
      }
      if (!nodeCanAccept(self, task.vertexCount, session.resourceMode)) {
        throw ApiError.conflict('node is offline or at its resource-mode limit');
      }
    }

    // Atomic claim, same guard as assignTask: the status checks above are
    // a snapshot, so two nodes (or a node claim racing the dispatcher)
    // could both pass them and both move the task to Processing under
    // themselves. The conditional update only succeeds while the task is
    // still pending/requeued, or already assigned/processing to this node
    // (idempotent ack); exactly one claimant wins.
    const deadline = new Date(Date.now() + env.taskAckTimeoutMs);
    const claimed = await this.prisma.task.updateMany({
      where: {
        id: taskId,
        OR: [
          { status: { in: ['pending', 'requeued'] } },
          { status: { in: ['assigned', 'processing'] }, nodeId },
        ],
      },
      data: { status: 'processing', nodeId, deadline },
    });
    if (claimed.count === 0) {
      const fresh = await this.prisma.task.findUnique({ where: { id: taskId } });
      if (fresh?.status === 'completed') throw ApiError.conflict('task already completed');
      if (fresh?.status === 'failed') throw ApiError.conflict('task has failed');
      throw ApiError.conflict('task is assigned to another node');
    }
    const updated: Task = { ...task, status: 'processing', nodeId, deadline };
    this.armAckTimer(taskId);
    await this.activity.log(task.sessionId, 'task:processing', `task ${taskId} claimed by node ${nodeId}`);
    this.emitter.toSession(task.sessionId, SocketEvents.taskProgress, {
      task: toTaskInfo(updated),
    });
    return { task: toTaskInfo(updated), payload: updated.payload as unknown as TaskPayload };
  }

  /** Progress ping from a node; first ping moves Assigned → Processing. */
  async recordProgress(taskId: string, nodeId: string, progress: number): Promise<void> {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task || task.nodeId !== nodeId) return;
    if (task.status === 'assigned') {
      await this.prisma.task.update({ where: { id: taskId }, data: { status: 'processing' } });
    }
    this.emitter.toSession(task.sessionId, SocketEvents.taskProgress, {
      taskId,
      nodeId,
      progress,
    });
  }

  // ---- result submission + validation ----

  /**
   * Submit a result. Validates ownership, session membership, duplicate
   * submission, then the shared checksum + spot-check validation.
   * On validation failure the task is requeued once to a different node
   * (failed node excluded); after the retry cap it is Failed and surfaced.
   */
  async submitResult(
    taskId: string,
    input: SubmitResultInput,
  ): Promise<{ task: TaskInfo; validated: boolean }> {
    const task = await this.getTask(taskId);
    await this.assertNodeInSession(task.sessionId, input.nodeId, input.joinToken);

    if (task.status === 'completed') {
      throw ApiError.conflict('duplicate result: task already completed');
    }
    if (task.nodeId !== input.nodeId) {
      throw ApiError.forbidden('task is not assigned to this node');
    }
    if (task.status !== 'assigned' && task.status !== 'processing') {
      throw ApiError.conflict(`task is ${task.status}, not awaiting a result`);
    }

    const payload = task.payload as unknown as TaskPayload;
    const validation = await this.validator.validate(payload, {
      taskId,
      sessionId: task.sessionId,
      nodeId: input.nodeId,
      vertexCount: input.vertexCount,
      checksum: input.checksum,
      data: input.data,
    });

    if (!validation.ok) {
      await this.prisma.node.update({
        where: { id: input.nodeId },
        data: { tasksFailed: { increment: 1 } },
      });
      await this.activity.log(
        task.sessionId,
        'task:result-invalid',
        `task ${taskId} result rejected from node ${input.nodeId}: ${validation.reason}`,
      );
      const failedNodeIds = [...((task.failedNodeIds as string[] | null) ?? []), input.nodeId];
      const updated = await this.prisma.task.update({
        where: { id: taskId },
        data: { failedNodeIds },
      });
      await this.requeueOrFail(updated, `invalid result: ${validation.reason}`);
      const after = await this.prisma.task.findUnique({ where: { id: taskId } });
      return { task: toTaskInfo(after ?? updated), validated: false };
    }

    this.clearAckTimer(taskId);
    const completed = await this.prisma.$transaction(async (tx) => {
      await tx.taskResult.create({
        data: {
          taskId,
          nodeId: input.nodeId,
          checksum: input.checksum,
          vertexCount: input.vertexCount,
          data: input.data,
          validated: true,
        },
      });
      await tx.node.update({
        where: { id: input.nodeId },
        data: { tasksCompleted: { increment: 1 } },
      });
      return tx.task.update({
        where: { id: taskId },
        data: { status: 'completed', completedAt: new Date(), deadline: null },
      });
    });
    await this.activity.log(
      task.sessionId,
      'task:completed',
      `task ${taskId} completed by node ${input.nodeId} (spot-check diff ${validation.spotCheckMaxDiff})`,
    );
    this.emitter.toSession(task.sessionId, SocketEvents.taskCompleted, {
      task: toTaskInfo(completed),
      result: {
        taskId,
        sessionId: task.sessionId,
        nodeId: input.nodeId,
        vertexCount: input.vertexCount,
        checksum: input.checksum,
        data: input.data,
      },
    });
    // Freed capacity may let pending tasks dispatch.
    await this.dispatchPending(task.sessionId);
    return { task: toTaskInfo(completed), validated: true };
  }

  // ---- requeue / redistribution ----

  /**
   * Requeue a task with retryCount + 1, or fail it when the retry cap
   * (default 3) is reached. Failed tasks are surfaced via task:failed.
   */
  async requeueOrFail(task: Task, reason: string): Promise<Task> {
    this.clearAckTimer(task.id);
    const retryCount = task.retryCount + 1;
    if (retryCount > env.maxTaskRetries) {
      const failed = await this.prisma.task.update({
        where: { id: task.id },
        data: { status: 'failed', retryCount, nodeId: null, deadline: null, lastError: reason },
      });
      await this.activity.log(
        task.sessionId,
        'task:failed',
        `task ${task.id} failed after ${task.retryCount} retries: ${reason}`,
      );
      this.emitter.toSession(task.sessionId, SocketEvents.taskFailed, {
        task: toTaskInfo(failed),
        reason,
      });
      return failed;
    }
    const requeued = await this.prisma.task.update({
      where: { id: task.id },
      data: {
        status: 'pending',
        retryCount,
        nodeId: null,
        deadline: null,
        lastError: reason,
      },
    });
    await this.activity.log(
      task.sessionId,
      'task:requeued',
      `task ${task.id} requeued (retry ${retryCount}/${env.maxTaskRetries}): ${reason}`,
    );
    await this.dispatchPending(task.sessionId);
    return (await this.prisma.task.findUnique({ where: { id: task.id } })) ?? requeued;
  }

  /**
   * Node disconnect / offline: all its Assigned/Processing tasks go back
   * to Pending immediately and are redispatched to remaining nodes.
   */
  async requeueNodeTasks(nodeId: string, reason: string): Promise<number> {
    const tasks = await this.prisma.task.findMany({
      where: { nodeId, status: { in: ['assigned', 'processing'] } },
    });
    for (const task of tasks) {
      await this.requeueOrFail(task, reason);
    }
    return tasks.length;
  }

  // ---- helpers ----

  async getTask(taskId: string): Promise<Task> {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw ApiError.notFound('task not found');
    return task;
  }

  /** Session-membership + join-token check for node-authenticated actions. */
  async assertNodeInSession(
    sessionId: string,
    nodeId: string,
    joinToken: string,
  ): Promise<void> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId } });
    if (!session) throw ApiError.notFound('session not found');
    if (session.status !== 'active' || session.expiresAt.getTime() <= Date.now()) {
      throw ApiError.gone('session has ended or expired');
    }
    if (!verifyToken(joinToken, session.joinTokenHash)) {
      throw ApiError.unauthorized('invalid join token');
    }
    const node = await this.prisma.node.findUnique({ where: { id: nodeId } });
    if (!node || node.sessionId !== sessionId) {
      throw ApiError.forbidden('node is not a member of this session');
    }
  }

  /** Clear all ack timers (graceful shutdown / tests). */
  shutdown(): void {
    for (const timer of this.ackTimers.values()) clearTimeout(timer);
    this.ackTimers.clear();
  }
}
