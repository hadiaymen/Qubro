import type { NextFunction, Request, Response } from 'express';
import { ApiError } from './errors.js';

/** Express error handler — always renders JSON, never leaks stack traces. */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  console.error('[qubro] unhandled error', err);
  res
    .status(500)
    .json({ error: { code: 'internal_error', message: 'internal server error' } });
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'not_found', message: 'route not found' } });
}
