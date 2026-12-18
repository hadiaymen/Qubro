import { createServer, type Server as HttpServer } from 'node:http';
import cors from 'cors';
import express, { type Express } from 'express';
import type { Server as SocketServer } from 'socket.io';
import type { PrismaClient } from '@prisma/client';
import { env } from './config/env.js';
import { createControllers } from './controllers/controllers.js';
import { getPrisma } from './database/prisma.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRoutes } from './routes/routes.js';
import { ActivityService } from './services/activity.js';
import { noopEmitter, type Emitter } from './services/emitter.js';
import { NodeService } from './services/nodeService.js';
import { SessionService } from './services/sessionService.js';
import { startSweeper } from './services/sweeper.js';
import { TaskService } from './services/taskService.js';
import { ValidatorService } from './services/validator.js';
import { createGateway } from './websocket/gateway.js';
import { isAllowedOrigin } from './utils/network.js';

export interface QubroServer {
  app: Express;
  httpServer: HttpServer;
  io: SocketServer;
  prisma: PrismaClient;
  services: {
    activity: ActivityService;
    nodes: NodeService;
    tasks: TaskService;
    sessions: SessionService;
  };
  emitter: Emitter;
  /** Start heartbeat sweeper; returns stop function. */
  startBackground: () => () => void;
  close: () => Promise<void>;
}

/**
 * Build the full backend (Express + Socket.IO + services) without listening.
 * server.ts listens; tests use this with an ephemeral port.
 * CORS is restricted to configured origins, plus private-LAN origins in
 * development so phones can join through the computer's LAN address.
 */
export function createQubroServer(prisma: PrismaClient = getPrisma()): QubroServer {
  // Late-bound emitter: services are constructed before the gateway exists,
  // so they hold this proxy and the gateway fills in the real emitter.
  let realEmitter: Emitter = noopEmitter;
  const emitter: Emitter = {
    toNode: (nodeId, event, data) => realEmitter.toNode(nodeId, event, data),
    toSession: (sessionId, event, data) => realEmitter.toSession(sessionId, event, data),
    disconnectSession: (sessionId) => realEmitter.disconnectSession(sessionId),
  };

  const activity = new ActivityService(prisma);
  const nodes = new NodeService(prisma, activity);
  const validator = new ValidatorService();
  const tasks = new TaskService(prisma, activity, nodes, validator, emitter);
  const sessions = new SessionService(prisma, activity, nodes, emitter);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Baseline security headers for a JSON API. Cache-Control: no-store
  // matters most — session creation returns join/host tokens exactly once
  // and they must never sit in a shared/browser cache.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(
    cors({
      origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'x-host-token', 'x-join-token'],
    }),
  );
  app.use(express.json({ limit: '10mb' }));

  const controllers = createControllers({
    sessions,
    nodes,
    tasks,
    emitter,
    checkDb: async () => {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      } catch {
        return false;
      }
    },
  });
  app.use('/api', createRoutes(prisma, controllers));
  app.use(notFoundHandler);
  app.use(errorHandler);

  const httpServer = createServer(app);
  const gateway = createGateway(httpServer, { prisma, activity, nodes, tasks });
  realEmitter = gateway.emitter;

  return {
    app,
    httpServer,
    io: gateway.io,
    prisma,
    services: { activity, nodes, tasks, sessions },
    emitter,
    startBackground: () => startSweeper({ nodes, tasks, sessions, emitter }),
    close: async () => {
      tasks.shutdown();
      await new Promise<void>((resolve) => gateway.io.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}
