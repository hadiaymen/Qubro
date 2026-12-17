import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type { PrismaClient } from '@prisma/client';
import { SocketEvents } from '@qubro/shared';
import { env } from '../config/env.js';
import { SocketRateLimiter } from '../middleware/rateLimit.js';
import { verifyToken } from '../utils/tokens.js';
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
    cors: { origin: env.frontendUrl, methods: ['GET', 'POST'] },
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
          const message = err instanceof Error ? err.message : 'internal error';
          socket.emit('error', { code: 'socket_error', message });
        });
      };

    if (data.role === 'node' && data.nodeId) {
      const nodeId = data.nodeId;
      void socket.join(nodeRoom(nodeId));
      deps.nodes.attachSocket(nodeId, socket.id);
      void (async () => {
        await deps.nodes.heartbeat(nodeId);
        const node = await deps.prisma.node.findUnique({ where: { id: nodeId } });
        if (node) {
          emitter.toSession(data.sessionId, SocketEvents.nodeJoined, {
            node: deps.nodes.toNodeInfo(node),
          });
        }
        await deps.tasks.dispatchPending(data.sessionId);
      })().catch((err) => console.error('[qubro] node connect handling failed', err));

      socket.on(
        SocketEvents.heartbeat,
        guarded(async (payload: { latencyMs?: number } | undefined) => {
          if (typeof payload?.latencyMs === 'number') {
            deps.nodes.recordLatency(nodeId, payload.latencyMs);
          }
          await deps.nodes.heartbeat(nodeId);
          socket.emit('node:heartbeat:ack', { at: new Date().toISOString() });
        }),
      );

      socket.on(
        SocketEvents.claimTask,
        guarded(async (payload: { taskId: string; joinToken: string }) => {
          const result = await deps.tasks.claimTask(payload.taskId, nodeId, payload.joinToken);
          socket.emit(SocketEvents.taskAssigned, {
            task: result.payload,
            deadline: null,
          });
        }),
      );

      socket.on(
        SocketEvents.submitResult,
        guarded(
          async (payload: {
            taskId: string;
            joinToken: string;
            vertexCount: number;
            checksum: string;
            data: string;
          }) => {
            const result = await deps.tasks.submitResult(payload.taskId, {
              nodeId,
              joinToken: payload.joinToken,
              vertexCount: payload.vertexCount,
              checksum: payload.checksum,
              data: payload.data,
            });
            socket.emit('task:result:ack', result);
          },
        ),
      );

      socket.on(
        SocketEvents.taskProgress,
        guarded(async (payload: { taskId: string; progress: number }) => {
          await deps.tasks.recordProgress(payload.taskId, nodeId, payload.progress);
        }),
      );

      socket.on('disconnect', () => {
        rateLimiter.forget(socket.id);
        const noSocketsLeft = deps.nodes.detachSocket(nodeId, socket.id);
        if (!noSocketsLeft) return;
        // Node gone: mark offline and redistribute its unfinished tasks now.
        void (async () => {
          await deps.nodes.markOffline(nodeId, 'socket disconnect');
          const requeued = await deps.tasks.requeueNodeTasks(nodeId, 'node disconnected');
          emitter.toSession(data.sessionId, SocketEvents.nodeLeft, {
            nodeId,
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
