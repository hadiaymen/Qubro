import type { Node, PrismaClient } from '@prisma/client';
import type { Capabilities, NodeInfo } from '@qubro/shared';
import { env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import type { ActivityService } from './activity.js';

interface RegistryEntry {
  socketIds: Set<string>;
  latencyMs: number | null;
  lastHeartbeat: number;
}

export interface RegisterNodeInput {
  deviceFingerprint: string;
  deviceLabel?: string;
  deviceInfo?: Record<string, unknown>;
  capabilities: Capabilities;
}

/**
 * Node registry (ARCH §3): an in-memory fast path (socket ids, latency,
 * last heartbeat) backed by the `nodes` table for durability and history.
 * Heartbeat every 15 s; a node missing 3 heartbeats is marked offline by
 * the sweeper and its unfinished tasks are requeued immediately.
 */
export class NodeService {
  private registry = new Map<string, RegistryEntry>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly activity: ActivityService,
  ) {}

  toNodeInfo(node: Node): NodeInfo {
    return {
      id: node.id,
      sessionId: node.sessionId,
      deviceLabel: node.deviceLabel,
      capabilities: node.capabilities as unknown as Capabilities,
      status: node.status,
      tasksCompleted: node.tasksCompleted,
      tasksFailed: node.tasksFailed,
      lastHeartbeat: node.lastHeartbeat.toISOString(),
      joinedAt: node.joinedAt.toISOString(),
    };
  }

  /**
   * Register a node in a session. Duplicate protection: the same device
   * fingerprint + session maps to one node record (unique constraint);
   * a re-join refreshes capabilities/heartbeat and returns the same node.
   */
  async registerNode(
    sessionId: string,
    input: RegisterNodeInput,
  ): Promise<{ node: Node; deduped: boolean }> {
    const existing = await this.prisma.node.findUnique({
      where: {
        sessionId_deviceFingerprint: {
          sessionId,
          deviceFingerprint: input.deviceFingerprint,
        },
      },
    });
    if (existing) {
      const node = await this.prisma.node.update({
        where: { id: existing.id },
        data: {
          deviceLabel: input.deviceLabel ?? existing.deviceLabel,
          deviceInfo: JSON.parse(JSON.stringify(input.deviceInfo ?? {})),
          capabilities: JSON.parse(JSON.stringify(input.capabilities)),
          status: 'online',
          lastHeartbeat: new Date(),
        },
      });
      this.touch(node.id);
      await this.activity.log(sessionId, 'node:rejoined', `node ${node.id} rejoined (deduped)`);
      return { node, deduped: true };
    }

    let node: Node;
    try {
      node = await this.prisma.node.create({
        data: {
          sessionId,
          deviceFingerprint: input.deviceFingerprint,
          deviceLabel: input.deviceLabel ?? 'Unknown device',
          deviceInfo: JSON.parse(JSON.stringify(input.deviceInfo ?? {})),
          capabilities: JSON.parse(JSON.stringify(input.capabilities)),
          status: 'online',
          lastHeartbeat: new Date(),
        },
      });
    } catch (err) {
      // Concurrent joins from the same device race past the findUnique
      // above; the unique constraint lets one win. The loser must get
      // the deduped record, not a 500.
      if ((err as { code?: unknown } | null)?.code !== 'P2002') throw err;
      const winner = await this.prisma.node.findUnique({
        where: {
          sessionId_deviceFingerprint: {
            sessionId,
            deviceFingerprint: input.deviceFingerprint,
          },
        },
      });
      if (!winner) throw err;
      const refreshed = await this.prisma.node.update({
        where: { id: winner.id },
        data: {
          deviceLabel: input.deviceLabel ?? winner.deviceLabel,
          deviceInfo: JSON.parse(JSON.stringify(input.deviceInfo ?? {})),
          capabilities: JSON.parse(JSON.stringify(input.capabilities)),
          status: 'online',
          lastHeartbeat: new Date(),
        },
      });
      this.touch(refreshed.id);
      await this.activity.log(
        sessionId,
        'node:rejoined',
        `node ${refreshed.id} rejoined (deduped)`,
      );
      return { node: refreshed, deduped: true };
    }
    this.touch(node.id);
    await this.activity.log(
      sessionId,
      'node:joined',
      `node ${node.id} joined (${node.deviceLabel})`,
    );
    return { node, deduped: false };
  }

  async getNode(nodeId: string): Promise<Node> {
    const node = await this.prisma.node.findUnique({ where: { id: nodeId } });
    if (!node) throw ApiError.notFound('node not found');
    return node;
  }

  async listNodes(sessionId: string): Promise<NodeInfo[]> {
    const nodes = await this.prisma.node.findMany({
      where: { sessionId },
      orderBy: { joinedAt: 'asc' },
    });
    return nodes.map((n) => this.toNodeInfo(n));
  }

  /**
   * Record a heartbeat; also brings an offline node back online.
   * `cameOnline` lets callers dispatch pending tasks to a revived node
   * (a REST-only node that heartbeats back must not wait for the next
   * join/result event to receive work).
   */
  async heartbeat(nodeId: string): Promise<{ node: Node; cameOnline: boolean }> {
    const node = await this.getNode(nodeId);
    this.touch(nodeId);
    const updated = await this.prisma.node.update({
      where: { id: nodeId },
      data: { lastHeartbeat: new Date(), status: 'online' },
    });
    const cameOnline = node.status !== 'online';
    if (cameOnline) {
      await this.activity.log(node.sessionId, 'node:online', `node ${nodeId} back online`);
    }
    return { node: updated, cameOnline };
  }

  /**
   * Mark a node offline (missed heartbeats or socket disconnect).
   * The caller requeues its unfinished tasks (TaskService.requeueNodeTasks).
   */
  async markOffline(nodeId: string, reason: string): Promise<Node | null> {
    const node = await this.prisma.node.findUnique({ where: { id: nodeId } });
    if (!node || node.status === 'offline') return node;
    // Conditional update: the node may be deleted (explicit disconnect or
    // session cleanup) between the read above and this write. That is a
    // normal race, not an error worth logging as a disconnect failure.
    const result = await this.prisma.node.updateMany({
      where: { id: nodeId, status: { not: 'offline' } },
      data: { status: 'offline' },
    });
    if (result.count === 0) {
      return this.prisma.node.findUnique({ where: { id: nodeId } });
    }
    const updated = await this.prisma.node.findUnique({ where: { id: nodeId } });
    if (!updated) return null;
    // Drop the in-memory registry entry when no socket remains so the
    // map does not grow with every node that ever joined.
    if (!this.hasSocket(nodeId)) this.registry.delete(nodeId);
    await this.activity.log(
      node.sessionId,
      'node:offline',
      `node ${nodeId} marked offline (${reason})`,
    );
    return updated;
  }

  /** Remove a node record entirely (explicit disconnect by node or host). */
  async removeNode(nodeId: string): Promise<Node> {
    const node = await this.getNode(nodeId);
    this.registry.delete(nodeId);
    await this.prisma.node.delete({ where: { id: nodeId } });
    await this.activity.log(node.sessionId, 'node:left', `node ${nodeId} removed`);
    return node;
  }

  /**
   * Nodes that have missed `heartbeatMissLimit` heartbeats
   * (default: 3 × 15 s = 45 s without a heartbeat).
   */
  async findStaleNodes(now = new Date()): Promise<Node[]> {
    const cutoff = new Date(
      now.getTime() - env.heartbeatIntervalSeconds * env.heartbeatMissLimit * 1000,
    );
    return this.prisma.node.findMany({
      where: { status: { not: 'offline' }, lastHeartbeat: { lt: cutoff } },
    });
  }

  // ---- in-memory registry (fast path) ----

  private entry(nodeId: string): RegistryEntry {
    let e = this.registry.get(nodeId);
    if (!e) {
      e = { socketIds: new Set(), latencyMs: null, lastHeartbeat: Date.now() };
      this.registry.set(nodeId, e);
    }
    return e;
  }

  touch(nodeId: string): void {
    this.entry(nodeId).lastHeartbeat = Date.now();
  }

  attachSocket(nodeId: string, socketId: string): void {
    this.entry(nodeId).socketIds.add(socketId);
    this.touch(nodeId);
  }

  /** Returns true when the node has no sockets left. */
  detachSocket(nodeId: string, socketId: string): boolean {
    const e = this.registry.get(nodeId);
    if (!e) return true;
    e.socketIds.delete(socketId);
    return e.socketIds.size === 0;
  }

  hasSocket(nodeId: string): boolean {
    return (this.registry.get(nodeId)?.socketIds.size ?? 0) > 0;
  }

  recordLatency(nodeId: string, latencyMs: number): void {
    // Clamp: scheduler scoring subtracts latency/10, so a negative or
    // absurd self-reported latency would let a node always win tasks.
    if (!Number.isFinite(latencyMs)) return;
    this.entry(nodeId).latencyMs = Math.min(60_000, Math.max(0, latencyMs));
  }

  latencyMs(nodeId: string): number | null {
    return this.registry.get(nodeId)?.latencyMs ?? null;
  }
}
