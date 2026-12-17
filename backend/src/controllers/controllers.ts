import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../middleware/errors.js';
import { toSessionInfo, type SessionService } from '../services/sessionService.js';
import type { NodeService } from '../services/nodeService.js';
import { toTaskInfo, type TaskService } from '../services/taskService.js';
import { verifyToken } from '../utils/tokens.js';
import type { Emitter } from '../services/emitter.js';
import { SocketEvents } from '@qubro/shared';
import { getNetworkInfo, joinUrlFor } from '../utils/network.js';

type AsyncHandler = (req: Request, res: Response) => Promise<void>;

/** Wrap an async handler so rejections reach the error middleware. */
export function wrap(handler: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res).catch(next);
  };
}

export interface Controllers {
  networkInfo: AsyncHandler;
  createSession: AsyncHandler;
  getSession: AsyncHandler;
  updateWorkflow: AsyncHandler;
  joinSession: AsyncHandler;
  deleteSession: AsyncHandler;
  stopSession: AsyncHandler;
  listNodes: AsyncHandler;
  listTasks: AsyncHandler;
  listResults: AsyncHandler;
  createTask: AsyncHandler;
  claimTask: AsyncHandler;
  submitResult: AsyncHandler;
  heartbeat: AsyncHandler;
  deleteNode: AsyncHandler;
  health: AsyncHandler;
}

export interface ControllerDeps {
  sessions: SessionService;
  nodes: NodeService;
  tasks: TaskService;
  emitter: Emitter;
  checkDb: () => Promise<boolean>;
}

export function createControllers(deps: ControllerDeps): Controllers {
  return {
    networkInfo: async (_req, res) => {
      res.json({ network: getNetworkInfo() });
    },

    createSession: async (req, res) => {
      const result = await deps.sessions.createSession(req.body);
      res.status(201).json({
        ...result,
        // Null in local dev when no LAN address/config exists; the
        // frontend then shows an explicit LAN configuration error rather
        // than encoding localhost into a phone QR code.
        joinUrl: joinUrlFor(result.session.id, result.joinToken),
        network: getNetworkInfo(),
      });
    },

    getSession: async (req, res) => {
      const session = await deps.sessions.getSession(req.params.id);
      await deps.sessions.assertLive(session);
      res.json({ session: toSessionInfo(session) });
    },

    // Host-only (route middleware): adjust minimumNodes/preparationSeconds
    // before any task exists; 409 once processing has started.
    updateWorkflow: async (req, res) => {
      const session = await deps.sessions.updateWorkflowConfig(req.params.id, req.body);
      res.json({ session });
    },

    joinSession: async (req, res) => {
      const { nodeId, deduped } = await deps.sessions.joinSession(req.params.id, req.body);
      // Registration alone does not dispatch: the gateway dispatches after
      // socket connection + heartbeat. A deduped node that already has a
      // live socket may take pending work immediately.
      if (deps.nodes.hasSocket(nodeId)) await deps.tasks.dispatchPending(req.params.id);
      res.status(deduped ? 200 : 201).json({
        node: await deps.nodes.getNodeInfo(nodeId),
        deduped,
      });
    },

    deleteSession: async (req, res) => {
      await deps.sessions.endSession(req.params.id);
      res.status(204).send();
    },

    // Stop the computation, keep the session (and its nodes) alive so
    // the host can start another computation. Host token required.
    stopSession: async (req, res) => {
      const cancelledTasks = await deps.tasks.cancelSessionTasks(req.params.id);
      res.json({ sessionId: req.params.id, cancelledTasks });
    },

    listNodes: async (req, res) => {
      res.json({ nodes: await deps.nodes.listNodes(req.params.id) });
    },

    listTasks: async (req, res) => {
      res.json({ tasks: await deps.tasks.listTasks(req.params.id) });
    },

    listResults: async (req, res) => {
      res.json({ results: await deps.tasks.listResults(req.params.id) });
    },

    createTask: async (req, res) => {
      const task = await deps.tasks.createTask(req.body);
      res.status(201).json({ task: toTaskInfo(task) });
    },

    claimTask: async (req, res) => {
      const result = await deps.tasks.claimTask(req.params.id, req.body.nodeId, req.body.joinToken);
      res.json(result);
    },

    submitResult: async (req, res) => {
      const result = await deps.tasks.submitResult(req.params.id, req.body);
      res.json(result);
    },

    heartbeat: async (req, res) => {
      const node = await deps.nodes.getNode(req.params.id);
      await deps.tasks.assertNodeInSession(node.sessionId, node.id, req.body.joinToken);
      const { node: updated, cameOnline } = await deps.nodes.heartbeat(node.id);
      // A node revived by heartbeat may be able to take pending tasks.
      if (cameOnline) await deps.tasks.dispatchPending(node.sessionId);
      res.json({ node: await deps.nodes.getNodeInfo(updated.id) });
    },

    deleteNode: async (req, res) => {
      const node = await deps.nodes.getNode(req.params.id);
      const { joinToken, hostToken } = req.body ?? {};
      let authorized = false;
      if (joinToken) {
        try {
          await deps.tasks.assertNodeInSession(node.sessionId, node.id, joinToken);
          authorized = true;
        } catch {
          authorized = false;
        }
      }
      if (!authorized && hostToken) {
        const session = await deps.sessions.getSession(node.sessionId);
        authorized = verifyToken(hostToken, session.hostTokenHash);
      }
      if (!authorized) throw ApiError.unauthorized('missing or invalid token');
      // Mark offline first so the scheduler cannot reassign work back to
      // this node, then redistribute unfinished tasks, then remove it.
      await deps.nodes.markOffline(node.id, 'node removed');
      const requeued = await deps.tasks.requeueNodeTasks(node.id, 'node removed');
      await deps.nodes.removeNode(node.id);
      deps.emitter.toSession(node.sessionId, SocketEvents.nodeLeft, {
        nodeId: node.id,
        reason: 'removed',
        requeuedTasks: requeued,
      });
      res.status(204).send();
    },

    health: async (_req, res) => {
      const dbOk = await deps.checkDb();
      res.status(dbOk ? 200 : 503).json({
        status: dbOk ? 'ok' : 'degraded',
        db: dbOk ? 'ok' : 'down',
        uptimeSeconds: Math.round(process.uptime()),
        at: new Date().toISOString(),
      });
    },
  };
}
