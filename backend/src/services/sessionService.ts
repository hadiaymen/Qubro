import type { PrismaClient, Session } from '@prisma/client';
import {
  DEFAULT_MINIMUM_NODES,
  DEFAULT_PREPARATION_SECONDS,
  type Capabilities,
  type DeviceInfo,
  type SessionInfo,
  type TransformDescriptor,
  type UpdateWorkflowConfig,
} from '@qubro/shared';
import { env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { generateSessionCode, generateToken, hashToken, verifyToken } from '../utils/tokens.js';
import type { ActivityService } from './activity.js';
import type { Emitter } from './emitter.js';
import type { NodeService } from './nodeService.js';

export function toSessionInfo(session: Session): SessionInfo {
  return {
    id: session.id,
    code: session.code,
    status: session.status,
    resourceMode: session.resourceMode,
    modelName: session.modelName,
    vertexCount: session.vertexCount,
    transform: (session.transform as TransformDescriptor | null) ?? null,
    minimumNodes: session.minimumNodes,
    preparationSeconds: session.preparationSeconds,
    expiresAt: session.expiresAt.toISOString(),
    createdAt: session.createdAt.toISOString(),
  };
}

export interface CreateSessionInput {
  resourceMode?: 'low' | 'balanced' | 'high';
  modelName?: string;
  vertexCount?: number;
  transform?: TransformDescriptor;
  /** Defaults to DEFAULT_MINIMUM_NODES (1); 0 = legacy queue-before-join. */
  minimumNodes?: number;
  /** Defaults to DEFAULT_PREPARATION_SECONDS (45). */
  preparationSeconds?: number;
}

export type UpdateWorkflowInput = UpdateWorkflowConfig;

export interface JoinSessionInput {
  joinToken: string;
  deviceFingerprint: string;
  deviceLabel?: string;
  deviceInfo?: DeviceInfo;
  capabilities: Capabilities;
}

/**
 * Session lifecycle (ARCH §3): 256-bit join + host tokens, SHA-256 hashed
 * before storage, TTL default 2 h (SESSION_TTL_MINUTES), revocation on
 * DELETE. Tokens are returned to the caller exactly once, at creation.
 */
export class SessionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly activity: ActivityService,
    private readonly nodes: NodeService,
    private readonly emitter: Emitter,
  ) {}

  async createSession(input: CreateSessionInput): Promise<{
    session: SessionInfo;
    joinToken: string;
    hostToken: string;
  }> {
    const joinToken = generateToken();
    const hostToken = generateToken();
    const expiresAt = new Date(Date.now() + env.sessionTtlMinutes * 60_000);

    // Session code is human-facing (QUBRO-xxxxx); retry on the rare
    // unique-code collision only. Other failures (DB down, etc.) must
    // surface immediately, not after 5 masked retries.
    let session: Session | null = null;
    for (let attempt = 0; attempt < 5 && !session; attempt++) {
      try {
        session = await this.prisma.session.create({
          data: {
            code: generateSessionCode(),
            joinTokenHash: hashToken(joinToken),
            hostTokenHash: hashToken(hostToken),
            resourceMode: input.resourceMode ?? 'balanced',
            modelName: input.modelName ?? null,
            vertexCount: input.vertexCount ?? 0,
            transform: input.transform
              ? JSON.parse(JSON.stringify(input.transform))
              : undefined,
            minimumNodes: input.minimumNodes ?? DEFAULT_MINIMUM_NODES,
            preparationSeconds: input.preparationSeconds ?? DEFAULT_PREPARATION_SECONDS,
            expiresAt,
          },
        });
      } catch (err) {
        const code = (err as { code?: unknown } | null)?.code;
        if (code !== 'P2002' || attempt === 4) throw err;
      }
    }
    if (!session) throw new Error('failed to create session');

    await this.activity.log(session.id, 'session:created', `session ${session.code} created`, {
      resourceMode: session.resourceMode,
      minimumNodes: session.minimumNodes,
      preparationSeconds: session.preparationSeconds,
      expiresAt: expiresAt.toISOString(),
    });
    const info = toSessionInfo(session);
    this.emitter.toSession(session.id, 'session:created', { session: info });
    return { session: info, joinToken, hostToken };
  }

  async getSession(sessionId: string): Promise<Session> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId } });
    if (!session) throw ApiError.notFound('session not found');
    return session;
  }

  /** Throws 410 when the session is ended/expired; lazily marks expiry. */
  async assertLive(session: Session): Promise<void> {
    if (session.status === 'ended') throw ApiError.gone('session has ended');
    if (session.status === 'expired' || session.expiresAt.getTime() <= Date.now()) {
      if (session.status !== 'expired') await this.expireSession(session);
      throw ApiError.gone('session token has expired');
    }
  }

  /**
   * Update the SPEC-V5 workflow config (host-only; enforced by the route's
   * host-token middleware). minimumNodes/preparationSeconds are allowed
   * only while the session is live and before any task exists — once
   * processing has started the minimum-node requirement and preparation
   * budget that gated it must not move, so a later PATCH of those fields
   * is a 409. resourceMode may change any time while live: the scheduler
   * reads it at dispatch, so new caps apply to new assignments only.
   * The session row is locked inside the transaction (task creation takes
   * the same lock) so a concurrent first-task create cannot slip between
   * the task-count check and the update.
   */
  async updateWorkflowConfig(
    sessionId: string,
    input: UpdateWorkflowInput,
  ): Promise<SessionInfo> {
    const session = await this.getSession(sessionId);
    await this.assertLive(session);
    const locksAfterTasks =
      input.minimumNodes !== undefined || input.preparationSeconds !== undefined;
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sessions WHERE id = ${sessionId} FOR UPDATE`;
      const fresh = await tx.session.findUnique({ where: { id: sessionId } });
      if (!fresh) throw ApiError.notFound('session not found');
      if (fresh.status !== 'active' || fresh.expiresAt.getTime() <= Date.now()) {
        throw ApiError.gone('session has ended or expired');
      }
      if (locksAfterTasks) {
        const taskCount = await tx.task.count({ where: { sessionId } });
        if (taskCount > 0) {
          throw ApiError.conflict(
            'workflow configuration cannot be changed after processing tasks have been created',
          );
        }
      }
      return tx.session.update({
        where: { id: sessionId },
        data: {
          ...(input.minimumNodes !== undefined ? { minimumNodes: input.minimumNodes } : {}),
          ...(input.preparationSeconds !== undefined
            ? { preparationSeconds: input.preparationSeconds }
            : {}),
          ...(input.resourceMode !== undefined ? { resourceMode: input.resourceMode } : {}),
        },
      });
    });
    await this.activity.log(
      sessionId,
      'session:workflow-updated',
      `workflow config updated (minimumNodes=${updated.minimumNodes}, ` +
        `preparationSeconds=${updated.preparationSeconds}, resourceMode=${updated.resourceMode})`,
      {
        minimumNodes: updated.minimumNodes,
        preparationSeconds: updated.preparationSeconds,
        resourceMode: updated.resourceMode,
      },
    );
    return toSessionInfo(updated);
  }

  /**
   * Transition a session to expired: unfinished tasks are failed (never
   * silently lost), nodes are marked offline, clients are notified and
   * their sockets dropped. Idempotent — the conditional update means
   * concurrent callers (lazy assertLive vs the sweeper) transition once.
   * Rows are kept for history/results until the retention sweep deletes
   * long-ended sessions (see pruneOldSessions).
   */
  async expireSession(session: Session): Promise<boolean> {
    const transitioned = await this.prisma.session.updateMany({
      where: { id: session.id, status: 'active' },
      data: { status: 'expired' },
    });
    if (transitioned.count === 0) return false;
    await this.prisma.task.updateMany({
      where: {
        sessionId: session.id,
        status: { in: ['pending', 'assigned', 'processing', 'requeued'] },
      },
      data: { status: 'failed', lastError: 'session expired', nodeId: null, deadline: null },
    });
    await this.prisma.node.updateMany({
      where: { sessionId: session.id, status: { not: 'offline' } },
      data: { status: 'offline' },
    });
    await this.activity.log(session.id, 'session:expired', 'session expired');
    this.emitter.toSession(session.id, 'session:ended', {
      sessionId: session.id,
      reason: 'expired',
    });
    this.emitter.disconnectSession(session.id);
    return true;
  }

  /**
   * Cleanup of expired sessions (SPEC-V2 Phase 3): expire every active
   * session past its TTL, even if nobody touches it again — otherwise
   * its nodes stay "online", tasks stay assigned and sockets stay
   * connected indefinitely. Called by the sweeper; returns the count.
   */
  async cleanupExpiredSessions(now = new Date()): Promise<number> {
    const stale = await this.prisma.session.findMany({
      where: { status: 'active', expiresAt: { lte: now } },
    });
    let expired = 0;
    for (const session of stale) {
      if (await this.expireSession(session)) expired += 1;
    }
    return expired;
  }

  /**
   * Retention sweep: delete ended/expired sessions whose expiry passed
   * more than SESSION_RETENTION_HOURS ago. Nodes, tasks, results and
   * activity rows cascade with the session, so database growth from
   * finished sessions is bounded. Live sessions are never touched
   * (status filter + expiresAt in the past). Returns the delete count.
   */
  async pruneOldSessions(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - env.sessionRetentionHours * 3_600_000);
    const deleted = await this.prisma.session.deleteMany({
      where: {
        status: { in: ['ended', 'expired'] },
        expiresAt: { lt: cutoff },
      },
    });
    if (deleted.count > 0) {
      console.log(
        `[qubro] session:pruned deleted ${deleted.count} ended/expired session(s) ` +
          `older than ${env.sessionRetentionHours}h`,
      );
    }
    return deleted.count;
  }

  /**
   * Join a session as a compute node. Verifies the join token, then registers
   * the node with duplicate protection: the same device fingerprint in the
   * same session returns the existing node record (deduped: true).
   */
  async joinSession(
    sessionId: string,
    input: JoinSessionInput,
  ): Promise<{ nodeId: string; deduped: boolean }> {
    const session = await this.getSession(sessionId);
    await this.assertLive(session);
    if (!verifyToken(input.joinToken, session.joinTokenHash)) {
      throw ApiError.unauthorized('invalid join token');
    }
    const { node, deduped } = await this.nodes.registerNode(sessionId, input);
    // Deliberately no node:joined here. Registration is not connection:
    // the gateway emits node:joined only after authenticated socket
    // connection + the initial heartbeat.
    return { nodeId: node.id, deduped };
  }

  /** End + revoke a session: tokens stop working, sockets are dropped. */
  async endSession(sessionId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (session.status === 'ended') return;
    await this.prisma.session.update({
      where: { id: sessionId },
      data: { status: 'ended', expiresAt: new Date() },
    });
    // Unfinished tasks of an ended session are failed, never silently lost.
    await this.prisma.task.updateMany({
      where: { sessionId, status: { in: ['pending', 'assigned', 'processing', 'requeued'] } },
      data: { status: 'failed', lastError: 'session ended', nodeId: null, deadline: null },
    });
    await this.prisma.node.updateMany({
      where: { sessionId, status: { not: 'offline' } },
      data: { status: 'offline' },
    });
    await this.activity.log(sessionId, 'session:ended', `session ${session.code} ended`);
    this.emitter.toSession(sessionId, 'session:ended', { sessionId, reason: 'ended' });
    this.emitter.disconnectSession(sessionId);
  }
}
