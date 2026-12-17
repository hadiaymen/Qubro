import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type { PrismaClient } from '@prisma/client';
import { SocketEvents } from '@qubro/shared';
import { env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { SocketRateLimiter } from '../middleware/rateLimit.js';
import {
  socketClaimSchema,
  socketHeartbeatSchema,
  socketFailTaskSchema,
  socketProgressSchema,
  socketSubmitResultSchema,
} from '../middleware/validation.js';
import { verifyToken } from '../utils/tokens.js';
import { isAllowedOrigin } from '../utils/network.js';
import type { ActivityService } from '../services/activity.js';
import type { Emitter } from '../services/emitter.js';
import type { NodeService } from '../services/nodeService.js';
import type { TaskService } from '../services/taskService.js';

export interface GatewayDeps {
  prisma: PrismaClient;
  activity: ActivityService;
  nodes: NodeService;
  tasks: TaskService;
}

interface SocketData {
  sessionId: string;
  nodeId: string | null;
  role: 'host' | 'node';
  connectedAt: number;
}

const sessionRoom = (sessionId: string): string => `session:${sessionId}`;
const nodeRoom = (nodeId: string): string => `node:${nodeId}`;

/**
 * Socket.IO gateway (ARCH §3).
 * Auth: handshake.auth = { joinToken, nodeId } for compute nodes, or
 * { hostToken, sessionId } for the host dashboard. Tokens are verified
 * against the SHA-256 hashes stored on the session.
 * Emits: session:created, node:joined, node:left, task:assigned,
 * task:progress, task:completed, task:failed, session:ended.
 * On node disconnect, its Assigned/Processing tasks requeue immediately.
 */
export function createGateway(
  httpServer: HttpServer,
  deps: GatewayDeps,
): { io: Server; emitter: Emitter } {
  const io = new Server(httpServer, {
    cors: { origin: (origin, callback) => callback(null, isAllowedOrigin(origin)), methods: ['GET', 'POST'] },
    maxHttpBufferSize: 10 * 1024 * 1024,
  });

  const emitter: Emitter = {
    toNode(nodeId, event, data) {
      io.to(nodeRoom(nodeId)).emit(event, data);
    },
    toSession(sessionId, event, data) {
      io.to(sessionRoom(sessionId)).emit(event, data);
    },
    disconnectSession(sessionId) {
      io.in(sessionRoom(sessionId)).disconnectSockets(true);
    },
  };

  const rateLimiter = new SocketRateLimiter(env.socketRateLimitPerMinute);

  io.use(async (socket, next) => {
    try {
      // Origin validation (SPEC-V2 Phase 8): the CORS option only sets
      // headers on polling requests; a browser WebSocket upgrade from a
      // foreign origin must be rejected explicitly. Non-browser clients
      // send no Origin and are authenticated by token below.
      const origin = socket.handshake.headers.origin;
      if (origin && !isAllowedOrigin(origin)) {
        return next(new Error('unauthorized: origin not allowed'));
      }
      const auth = socket.handshake.auth as {
        joinToken?: string;
        nodeId?: string;
        hostToken?: string;
        sessionId?: string;
      };

      if (auth.hostToken && auth.sessionId) {
        const session = await deps.prisma.session.findUnique({
          where: { id: auth.sessionId },
        });
        if (!session || !verifyToken(auth.hostToken, session.hostTokenHash)) {
          return next(new Error('unauthorized: invalid host token'));
        }
        if (session.status !== 'active' || session.expiresAt.getTime() <= Date.now()) {
          return next(new Error('gone: session ended or expired'));
        }
        socket.data = {
          sessionId: session.id,
          nodeId: null,
          role: 'host',
          connectedAt: Date.now(),
        } satisfies SocketData;
        return next();
      }

      if (auth.joinToken && auth.nodeId) {
        const node = await deps.prisma.node.findUnique({ where: { id: auth.nodeId } });
        if (!node) return next(new Error('unauthorized: unknown node'));
        const session = await deps.prisma.session.findUnique({
          where: { id: node.sessionId },
        });
        if (!session || !verifyToken(auth.joinToken, session.joinTokenHash)) {
          return next(new Error('unauthorized: invalid join token'));
        }
        if (session.status !== 'active' || session.expiresAt.getTime() <= Date.now()) {
          return next(new Error('gone: session ended or expired'));
        }
        socket.data = {
          sessionId: session.id,
          nodeId: node.id,
          role: 'node',
          connectedAt: Date.now(),
        } satisfies SocketData;
        return next();
      }

      return next(new Error('unauthorized: provide {joinToken, nodeId} or {hostToken, sessionId}'));
    } catch (err) {
      return next(err instanceof Error ? err : new Error('unauthorized'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const data = socket.data as SocketData;
    void socket.join(sessionRoom(data.sessionId));

    const guarded =
      <T>(handler: (payload: T) => Promise<void> | void) =>
      (payload: T): void => {
        if (!rateLimiter.allow(socket.id)) {
          socket.emit('error', { code: 'rate_limited', message: 'too many socket events' });
          return;
        }
        Promise.resolve(handler(payload)).catch((err: unknown) => {
          // Only typed API errors expose their message; internal errors
          // (Prisma, etc.) are logged server-side, never leaked.
          if (err instanceof ApiError) {
            socket.emit('error', { code: err.code, message: err.message });
          } else {
            console.error('[qubro] socket handler failed', err);
            socket.emit('error', { code: 'socket_error', message: 'internal error' });
          }
        });
      };

    if (data.role === 'node' && data.nodeId) {
      const nodeId = data.nodeId;
      void socket.join(nodeRoom(nodeId));
      deps.nodes.attachSocket(nodeId, socket.id);
      void (async () => {
        // Initial heartbeat after authenticated socket connection is the
        // exact moment the node becomes online/joined.
        await deps.nodes.heartbeat(nodeId);
        const node = await deps.nodes.getNodeInfo(nodeId);
        await deps.activity.log(data.sessionId, 'node:joined', `node ${nodeId} joined (${node.deviceLabel})`);
        emitter.toSession(data.sessionId, SocketEvents.nodeJoined, { node });
        await deps.tasks.dispatchPending(data.sessionId);
        emitter.toSession(data.sessionId, SocketEvents.nodeUpdated, {
          node: await deps.nodes.getNodeInfo(nodeId),
        });
      })().catch((err) => console.error('[qubro] node connect handling failed', err));

      socket.on(
        SocketEvents.heartbeat,
        guarded(async (payload: unknown) => {
          const parsed = socketHeartbeatSchema.safeParse(payload);
          if (!parsed.success) throw ApiError.badRequest('invalid heartbeat payload');
          if (typeof parsed.data?.latencyMs === 'number') {
            deps.nodes.recordLatency(nodeId, parsed.data.latencyMs);
          }
          const { cameOnline } = await deps.nodes.heartbeat(nodeId);
          socket.emit(SocketEvents.heartbeatAck, { at: new Date().toISOString(), nodeId });
          if (cameOnline) {
            emitter.toSession(data.sessionId, SocketEvents.nodeJoined, {
              node: await deps.nodes.getNodeInfo(nodeId),
            });
            await deps.tasks.dispatchPending(data.sessionId);
          }
        }),
      );

      socket.on(
        SocketEvents.claimTask,
        guarded(async (payload: unknown) => {
          const parsed = socketClaimSchema.safeParse(payload);
          if (!parsed.success) throw ApiError.badRequest('invalid claim payload');
          const result = await deps.tasks.claimTask(
            parsed.data.taskId,
            nodeId,
            parsed.data.joinToken,
          );
          socket.emit(SocketEvents.taskClaimed, {
            task: result.task,
            payload: result.payload,
            deadline: result.task.deadline ?? null,
          });
        }),
      );

      socket.on(
        SocketEvents.submitResult,
        guarded(async (payload: unknown) => {
          // Validate shape first: a malformed payload is a client error,
          // not an "invalid result" that penalises the node and requeues
          // the task.
          const parsed = socketSubmitResultSchema.safeParse(payload);
          if (!parsed.success) throw ApiError.badRequest('invalid result payload');
          const result = await deps.tasks.submitResult(parsed.data.taskId, {
            nodeId,
            joinToken: parsed.data.joinToken,
            vertexCount: parsed.data.vertexCount,
            checksum: parsed.data.checksum,
            data: parsed.data.data,
          });
          socket.emit(SocketEvents.resultAck, { taskId: parsed.data.taskId, ...result });
        }),
      );

      socket.on(
        SocketEvents.failTask,
        guarded(async (payload: unknown) => {
          const parsed = socketFailTaskSchema.safeParse(payload);
          if (!parsed.success) throw ApiError.badRequest('invalid task failure payload');
          const result = await deps.tasks.failTask(
            parsed.data.taskId,
            nodeId,
            parsed.data.joinToken,
            parsed.data.reason ?? 'worker failed',
          );
          socket.emit(SocketEvents.failTaskAck, { taskId: parsed.data.taskId, ...result });
          emitter.toSession(data.sessionId, SocketEvents.nodeUpdated, {
            node: await deps.nodes.getNodeInfo(nodeId),
          });
        }),
      );

      socket.on(
        SocketEvents.taskProgress,
        guarded(async (payload: unknown) => {
          const parsed = socketProgressSchema.safeParse(payload);
          if (!parsed.success) throw ApiError.badRequest('invalid progress payload');
          await deps.tasks.recordProgress(parsed.data.taskId, nodeId, parsed.data.progress);
        }),
      );

      socket.on('disconnect', () => {
        rateLimiter.forget(socket.id);
        const noSocketsLeft = deps.nodes.detachSocket(nodeId, socket.id);
        if (!noSocketsLeft) return;
        // Node gone: mark offline and redistribute its unfinished tasks now.
        void (async () => {
          // Reconnect race: the node may have reconnected on a fresh
          // socket (and already received work) before this async cleanup
          // runs. Never mark a reconnected node offline or requeue the
          // tasks it just took.
          if (deps.nodes.hasSocket(nodeId)) return;
          await deps.nodes.markOffline(nodeId, 'socket disconnect');
          if (deps.nodes.hasSocket(nodeId)) return;
          const requeued = await deps.tasks.requeueNodeTasks(nodeId, 'node disconnected');
          const node = await deps.nodes.getNodeInfo(nodeId).catch(() => null);
          emitter.toSession(data.sessionId, SocketEvents.nodeLeft, {
            nodeId,
            node,
            reason: 'disconnected',
            requeuedTasks: requeued,
          });
        })().catch((err) => console.error('[qubro] disconnect handling failed', err));
      });
    } else {
      socket.on('disconnect', () => rateLimiter.forget(socket.id));
    }
  });

  return { io, emitter };
}
