import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { wrap, type Controllers } from '../controllers/controllers.js';
import { requireHostToken, requireSessionToken } from '../middleware/auth.js';
import {
  createIpRateLimit,
  createSessionCreateRateLimit,
  createSessionRateLimit,
} from '../middleware/rateLimit.js';
import {
  claimTaskSchema,
  createSessionSchema,
  createTaskSchema,
  heartbeatSchema,
  joinSessionSchema,
  nodeActionSchema,
  submitResultSchema,
  updateWorkflowSchema,
  validateBody,
} from '../middleware/validation.js';

/**
 * REST API (spec §12). Every endpoint: Zod validation + per-IP and
 * per-session rate limiting + token auth where required.
 */
export function createRoutes(prisma: PrismaClient, c: Controllers): Router {
  const router = Router();
  const sessionRateLimit = createSessionRateLimit();
  router.use(createIpRateLimit());

  router.get('/health', wrap(c.health));
  router.get('/network-info', wrap(c.networkInfo));

  router.post(
    '/sessions',
    createSessionCreateRateLimit(),
    validateBody(createSessionSchema),
    wrap(c.createSession),
  );
  router.get(
    '/sessions/:id',
    sessionRateLimit,
    requireSessionToken(prisma),
    wrap(c.getSession),
  );
  router.patch(
    '/sessions/:id/workflow',
    sessionRateLimit,
    validateBody(updateWorkflowSchema),
    requireHostToken(prisma),
    wrap(c.updateWorkflow),
  );
  router.post(
    '/sessions/:id/join',
    sessionRateLimit,
    validateBody(joinSessionSchema),
    wrap(c.joinSession),
  );
  router.delete(
    '/sessions/:id',
    sessionRateLimit,
    requireHostToken(prisma),
    wrap(c.deleteSession),
  );
  router.post(
    '/sessions/:id/stop',
    sessionRateLimit,
    requireHostToken(prisma),
    wrap(c.stopSession),
  );
  router.get(
    '/sessions/:id/nodes',
    sessionRateLimit,
    requireSessionToken(prisma),
    wrap(c.listNodes),
  );
  router.get(
    '/sessions/:id/tasks',
    sessionRateLimit,
    requireSessionToken(prisma),
    wrap(c.listTasks),
  );
  router.get(
    '/sessions/:id/results',
    sessionRateLimit,
    requireSessionToken(prisma),
    wrap(c.listResults),
  );

  router.post(
    '/tasks',
    sessionRateLimit,
    validateBody(createTaskSchema),
    requireHostToken(prisma),
    wrap(c.createTask),
  );
  router.post('/tasks/:id/claim', validateBody(claimTaskSchema), wrap(c.claimTask));
  router.post('/tasks/:id/result', validateBody(submitResultSchema), wrap(c.submitResult));

  router.post('/nodes/:id/heartbeat', validateBody(heartbeatSchema), wrap(c.heartbeat));
  router.delete('/nodes/:id', validateBody(nodeActionSchema), wrap(c.deleteNode));

  return router;
}
