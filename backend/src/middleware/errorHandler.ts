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
  // body-parser failures are client errors, not 500s: an oversized GLB
  // batch payload must surface as 413 and malformed JSON as 400, with the
  // same JSON error shape as every other API error.
  const type = (err as { type?: unknown } | null)?.type;
  if (type === 'entity.too.large') {
    res
      .status(413)
      .json({ error: { code: 'payload_too_large', message: 'request body too large' } });
    return;
  }
  if (type === 'entity.parse.failed' || err instanceof SyntaxError) {
    res
      .status(400)
      .json({ error: { code: 'bad_request', message: 'request body is not valid JSON' } });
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
