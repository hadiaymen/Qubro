import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient, Session } from '@prisma/client';
import { verifyToken } from '../utils/tokens.js';
import { ApiError } from './errors.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      session?: Session;
      authRole?: 'host' | 'join';
    }
  }
}

function header(req: Request, name: string): string | undefined {
  const v = req.headers[name];
  return typeof v === 'string' ? v : undefined;
}

async function loadSession(prisma: PrismaClient, id: unknown): Promise<Session> {
  // A missing/non-string id (e.g. POST /api/tasks without sessionId
  // reaching auth) is a 404, not a Prisma validation 500.
  if (typeof id !== 'string' || id.length === 0) {
    throw ApiError.notFound('session not found');
  }
  const session = await prisma.session.findUnique({ where: { id } });
  if (!session) throw ApiError.notFound('session not found');
  return session;
}

function assertLive(session: Session): void {
  if (session.status === 'ended') throw ApiError.gone('session has ended');
  if (session.status === 'expired' || session.expiresAt.getTime() <= Date.now()) {
    throw ApiError.gone('session token has expired');
  }
}

/**
 * Require the host token (header `x-host-token`) for the session in the
 * `:id` route param. Host-only routes: delete session, create tasks.
 */
export function requireHostToken(prisma: PrismaClient) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const session = await loadSession(prisma, req.params.id ?? req.body?.sessionId);
      assertLive(session);
      const token = header(req, 'x-host-token');
      if (!token || !verifyToken(token, session.hostTokenHash)) {
        throw ApiError.unauthorized('missing or invalid host token');
      }
      req.session = session;
      req.authRole = 'host';
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Accept either the host token (`x-host-token`) or the join token
 * (`x-join-token`) for the session in the `:id` route param.
 * Read routes: get session, list nodes, list tasks.
 */
export function requireSessionToken(prisma: PrismaClient) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const session = await loadSession(prisma, req.params.id);
      assertLive(session);
      const host = header(req, 'x-host-token');
      const join = header(req, 'x-join-token');
      if (host && verifyToken(host, session.hostTokenHash)) {
        req.authRole = 'host';
      } else if (join && verifyToken(join, session.joinTokenHash)) {
        req.authRole = 'join';
      } else {
        throw ApiError.unauthorized('missing or invalid session token');
      }
      req.session = session;
      next();
    } catch (err) {
      next(err);
    }
  };
}
