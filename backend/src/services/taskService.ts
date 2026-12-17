import type { PrismaClient, Task } from '@prisma/client';
import {
  SocketEvents,
  base64ToFloat32,
  type Capabilities,
  type SessionResultInfo,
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
  const started = task.startedAt ?? task.assignedAt;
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
    assignedAt: task.assignedAt?.toISOString() ?? null,
    startedAt: task.startedAt?.toISOString() ?? null,
    durationMs:
      task.completedAt && started
        ? Math.max(0, task.completedAt.getTime() - started.getTime())
        : null,
    lastError: task.lastError,
    deadline: task.deadline?.toISOString() ?? null,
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

    // The payload must actually contain vertexCount vertices. Without
    // this check a malformed task (short/garbage data) is assigned to a
    // node and result validation has nothing sound to compare against.
    let inputVertices: Float32Array;
    try {
      inputVertices = base64ToFloat32(input.data);
    } catch {
      throw ApiError.badRequest('task data is not valid base64 Float32Array');
    }
    if (inputVertices.length !== input.vertexCount * 3) {
      throw ApiError.badRequest(
        `task data holds ${inputVertices.length / 3} vertices, expected ${input.vertexCount}`,
      );
    }

    // Create + payload fill in one transaction: a crash between the two
    // writes previously left a pending task with payload {} that the
    // dispatcher would assign to a node.
    const withPayload = await this.prisma.$transaction(async (tx) => {
      // SPEC-V5 minimum-node gate: the FIRST task of a session may only be
      // created once at least `minimumNodes` nodes are connected
      // (online/busy) — processing must not start below the configured
      // minimum. Subsequent batches are never gated, so a node
      // disconnecting mid-processing cannot block the remaining work, and
      // minimumNodes=0 keeps the legacy queue-before-join behaviour.
      // The session row lock (shared with the workflow-config PATCH)
      // serializes this check against a concurrent config change or a
      // concurrent first-task create.
      await tx.$queryRaw`SELECT id FROM sessions WHERE id = ${input.sessionId} FOR UPDATE`;
      const fresh = await tx.session.findUnique({ where: { id: input.sessionId } });
      if (!fresh) throw ApiError.notFound('session not found');
      if (fresh.status !== 'active' || fresh.expiresAt.getTime() <= Date.now()) {
        throw ApiError.gone('session has ended or expired');
      }
      if (fresh.minimumNodes > 0) {
        const existingTasks = await tx.task.count({ where: { sessionId: input.sessionId } });
        if (existingTasks === 0) {
          const connectedNodes = await tx.node.count({
            where: { sessionId: input.sessionId, status: { in: ['online', 'busy'] } },
          });
          if (connectedNodes < fresh.minimumNodes) {
            throw ApiError.conflict(
              `at least ${fresh.minimumNodes} connected node(s) required before processing ` +
                `can start; ${connectedNodes} currently connected`,
            );
          }
        }
      }
      const task = await tx.task.create({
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
      return tx.task.update({
        where: { id: task.id },
        data: { payload: JSON.parse(JSON.stringify(payload)) },
      });
    });
    const task = withPayload;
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
    // Never assign work in an ended/expired session (status may still be
    // 'active' in the window before the expiry sweeper transitions it).
    if (!session || session.status !== 'active' || session.expiresAt.getTime() <= Date.now()) {
      return;
    }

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
    const assignedAt = new Date();
    const claimed = await this.prisma.task.updateMany({
      where: { id: task.id, status: { in: ['pending', 'requeued'] } },
      data: { status: 'assigned', nodeId, deadline, assignedAt },
    });
    if (claimed.count === 0) return false;
    const updated: Task = { ...task, status: 'assigned', nodeId, deadline, assignedAt };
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
    // Clamp like env parsing: NaN/negative values must not arm a
    // never-firing or hot-loop timer.
    const raw = Number(process.env.TASK_ACK_TIMEOUT_MS ?? env.taskAckTimeoutMs);
    const timeoutMs = Number.isFinite(raw)
      ? Math.min(3_600_000, Math.max(10, raw))
      : env.taskAckTimeoutMs;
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
    // First claim stamps startedAt (execution-time measurement); an
    // idempotent re-ack by the same node keeps the original stamp.
    const startedAt = task.startedAt ?? new Date();
    const assignedAt = task.assignedAt ?? startedAt;
    const claimed = await this.prisma.task.updateMany({
      where: {
        id: taskId,
        OR: [
          { status: { in: ['pending', 'requeued'] } },
          { status: { in: ['assigned', 'processing'] }, nodeId },
        ],
      },
      data: { status: 'processing', nodeId, deadline, startedAt, assignedAt },
    });
    if (claimed.count === 0) {
      const fresh = await this.prisma.task.findUnique({ where: { id: taskId } });
      if (fresh?.status === 'completed') throw ApiError.conflict('task already completed');
      if (fresh?.status === 'failed') throw ApiError.conflict('task has failed');
      throw ApiError.conflict('task is assigned to another node');
    }
    const updated: Task = { ...task, status: 'processing', nodeId, deadline, startedAt, assignedAt };
    this.armAckTimer(taskId);
    await this.activity.log(task.sessionId, 'task:processing', `task ${taskId} claimed by node ${nodeId}`);
    this.emitter.toSession(task.sessionId, SocketEvents.taskProgress, {
      task: toTaskInfo(updated),
    });
    return { task: toTaskInfo(updated), payload: updated.payload as unknown as TaskPayload };
  }

  /** Progress ping from a node; first ping moves Assigned → Processing. */
  async recordProgress(taskId: string, nodeId: string, progress: number): Promise<void> {
    if (!Number.isFinite(progress)) return;
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task || task.nodeId !== nodeId) return;
    if (task.status === 'assigned') {
      await this.prisma.task.updateMany({
        where: { id: taskId, status: 'assigned', nodeId },
        data: { status: 'processing', startedAt: task.startedAt ?? new Date() },
      });
    }
    this.emitter.toSession(task.sessionId, SocketEvents.taskProgress, {
      taskId,
      nodeId,
      progress: Math.min(1, Math.max(0, progress)),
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
      // Conditional on the task still being this node's in-flight work:
      // a concurrent timeout/disconnect/stop may already have moved it,
      // and penalising/requeueing twice would burn retries.
      const failedNodeIds = [...((task.failedNodeIds as string[] | null) ?? []), input.nodeId];
      const marked = await this.prisma.task.updateMany({
        where: { id: taskId, status: { in: ['assigned', 'processing'] }, nodeId: input.nodeId },
        data: { failedNodeIds },
      });
      if (marked.count === 0) {
        const after = await this.prisma.task.findUnique({ where: { id: taskId } });
        if (after?.status === 'completed') {
          throw ApiError.conflict('duplicate result: task already completed');
        }
        throw ApiError.conflict('task is no longer assigned to this node');
      }
      await this.prisma.node.update({
        where: { id: input.nodeId },
        data: { tasksFailed: { increment: 1 } },
      });
      await this.activity.log(
        task.sessionId,
        'task:result-invalid',
        `task ${taskId} result rejected from node ${input.nodeId}: ${validation.reason}`,
      );
      const updated: Task = { ...task, failedNodeIds };
      await this.requeueOrFail(updated, `invalid result: ${validation.reason}`);
      const after = await this.prisma.task.findUnique({ where: { id: taskId } });
      return { task: toTaskInfo(after ?? updated), validated: false };
    }

    this.clearAckTimer(taskId);
    // Atomic completion: the conditional status transition runs first
    // inside the transaction, so concurrent duplicate submissions (or a
    // racing stop/timeout) produce exactly one completion; the loser
    // gets a 409 instead of a unique-constraint 500, and tasksCompleted
    // is incremented exactly once.
    const completed = await this.prisma
      .$transaction(async (tx) => {
        const transitioned = await tx.task.updateMany({
          where: {
            id: taskId,
            status: { in: ['assigned', 'processing'] },
            nodeId: input.nodeId,
          },
          data: { status: 'completed', completedAt: new Date(), deadline: null },
        });
        if (transitioned.count === 0) {
          throw ApiError.conflict('duplicate result: task already completed or reassigned');
        }
        await tx.taskResult.create({
          data: {
            taskId,
            nodeId: input.nodeId,
            checksum: input.checksum.toLowerCase(),
            vertexCount: input.vertexCount,
            data: input.data,
            validated: true,
          },
        });
        await tx.node.update({
          where: { id: input.nodeId },
          data: { tasksCompleted: { increment: 1 } },
        });
        const row = await tx.task.findUnique({ where: { id: taskId } });
        if (!row) throw ApiError.notFound('task not found');
        return row;
      })
      .catch((err: unknown) => {
        if ((err as { code?: unknown } | null)?.code === 'P2002') {
          throw ApiError.conflict('duplicate result: task already completed');
        }
        throw err;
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

  /**
   * A node reports that its Web Worker failed. The task is requeued to a
   * different node (the reporting node is excluded for this task) or
   * failed at the retry cap; it is never left assigned to a broken worker.
   */
  async failTask(
    taskId: string,
    nodeId: string,
    joinToken: string,
    reason = 'worker failed',
  ): Promise<{ task: TaskInfo; requeued: boolean }> {
    const task = await this.getTask(taskId);
    await this.assertNodeInSession(task.sessionId, nodeId, joinToken);
    if (task.nodeId !== nodeId || (task.status !== 'assigned' && task.status !== 'processing')) {
      throw ApiError.conflict('task is not assigned to this node');
    }
    const failedNodeIds = [...new Set([...((task.failedNodeIds as string[] | null) ?? []), nodeId])];
    const marked = await this.prisma.task.updateMany({
      where: { id: taskId, status: { in: ['assigned', 'processing'] }, nodeId },
      data: { failedNodeIds },
    });
    if (marked.count === 0) throw ApiError.conflict('task is no longer assigned to this node');
    await this.prisma.node.update({ where: { id: nodeId }, data: { tasksFailed: { increment: 1 } } });
    await this.activity.log(task.sessionId, 'task:worker-failed', `task ${taskId} worker failed on node ${nodeId}: ${reason}`);
    const after = await this.requeueOrFail({ ...task, failedNodeIds }, `worker failed: ${reason}`);
    return { task: toTaskInfo(after), requeued: after.status === 'requeued' || after.status === 'assigned' };
  }

  // ---- requeue / redistribution ----

  /**
   * Requeue a task with retryCount + 1, or fail it when the retry cap
   * (default 3) is reached. Failed tasks are surfaced via task:failed.
   */
  async requeueOrFail(task: Task, reason: string): Promise<Task> {
    this.clearAckTimer(task.id);
    const retryCount = task.retryCount + 1;
    // Conditional transition: only a task still assigned/processing at
    // the snapshot retryCount may be requeued/failed. Ack-timeout,
    // disconnect, invalid-result and stop paths race each other — and a
    // result may complete the task in between — so an unconditional
    // update could double-count retries or resurrect a completed task.
    // The loser of the race returns the current row unchanged.
    const guard = {
      id: task.id,
      status: { in: ['assigned', 'processing'] as Array<'assigned' | 'processing'> },
      retryCount: task.retryCount,
    };
    if (retryCount > env.maxTaskRetries) {
      const transitioned = await this.prisma.task.updateMany({
        where: guard,
        data: { status: 'failed', retryCount, nodeId: null, deadline: null, lastError: reason },
      });
      const failed = await this.prisma.task.findUnique({ where: { id: task.id } });
      if (transitioned.count === 0 || !failed) return failed ?? task;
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
    // Status 'requeued' (spec: Reassigned), not 'pending': consumers can
    // distinguish a first attempt from a reassignment. The dispatcher
    // and claim path already accept both states.
    const transitioned = await this.prisma.task.updateMany({
      where: guard,
      data: {
        status: 'requeued',
        retryCount,
        nodeId: null,
        deadline: null,
        lastError: reason,
      },
    });
    if (transitioned.count === 0) {
      return (await this.prisma.task.findUnique({ where: { id: task.id } })) ?? task;
    }
    await this.activity.log(
      task.sessionId,
      'task:requeued',
      `task ${task.id} requeued (retry ${retryCount}/${env.maxTaskRetries}): ${reason}`,
    );
    this.emitter.toSession(task.sessionId, SocketEvents.taskProgress, {
      task: toTaskInfo({
        ...task,
        status: 'requeued',
        retryCount,
        nodeId: null,
        deadline: null,
        lastError: reason,
      }),
    });
    await this.dispatchPending(task.sessionId);
    return (await this.prisma.task.findUnique({ where: { id: task.id } })) ?? task;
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

  /**
   * Stop the computation without ending the session (SPEC-V2 Phase 3:
   * start/stop a computation). Every unfinished task is failed with an
   * honest reason; nodes stay connected and the host may start a new
   * computation in the same session. Returns the cancelled count.
   */
  async cancelSessionTasks(sessionId: string, reason = 'computation stopped by host'): Promise<number> {
    const unfinished = await this.prisma.task.findMany({
      where: {
        sessionId,
        status: { in: ['pending', 'assigned', 'processing', 'requeued'] },
      },
    });
    if (unfinished.length === 0) return 0;
    const cancelled = await this.prisma.task.updateMany({
      where: {
        id: { in: unfinished.map((t) => t.id) },
        status: { in: ['pending', 'assigned', 'processing', 'requeued'] },
      },
      data: { status: 'failed', nodeId: null, deadline: null, lastError: reason },
    });
    for (const task of unfinished) {
      this.clearAckTimer(task.id);
      this.emitter.toSession(sessionId, SocketEvents.taskProgress, {
        task: toTaskInfo({ ...task, status: 'failed', nodeId: null, deadline: null, lastError: reason }),
      });
    }
    await this.activity.log(
      sessionId,
      'session:stopped',
      `computation stopped; ${cancelled.count} unfinished task(s) cancelled`,
    );
    this.emitter.toSession(sessionId, SocketEvents.sessionStopped, {
      sessionId,
      cancelledTasks: cancelled.count,
      reason,
    });
    return cancelled.count;
  }

  /**
   * Validated results for a session, in task order. Results are
   * persisted (task_results) but previously had no read path, so a host
   * page reload lost the reconstruction input.
   */
  async listResults(sessionId: string): Promise<SessionResultInfo[]> {
    const results = await this.prisma.taskResult.findMany({
      where: { task: { sessionId }, validated: true },
      orderBy: { createdAt: 'asc' },
    });
    return results.map((r) => ({
      taskId: r.taskId,
      nodeId: r.nodeId,
      vertexCount: r.vertexCount,
      checksum: r.checksum,
      data: r.data,
      validated: r.validated,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /**
   * Requeue assigned/processing tasks whose deadline has passed. The
   * in-memory ack timers cover the normal path; this DB-backed sweep
   * covers server restarts (timers lost) and any missed timer, so a
   * task can never sit assigned to a dead node forever. Conditional
   * transitions in requeueOrFail make timer/sweep races safe.
   */
  async sweepOverdueTasks(now = new Date()): Promise<number> {
    const overdue = await this.prisma.task.findMany({
      where: {
        status: { in: ['assigned', 'processing'] },
        deadline: { lt: now },
      },
    });
    for (const task of overdue) {
      await this.requeueOrFail(task, 'acknowledgement/result timeout');
    }
    return overdue.length;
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
