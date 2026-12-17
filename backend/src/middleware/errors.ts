/** Typed API error; the error middleware renders it as JSON. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }

  static badRequest(message: string): ApiError {
    return new ApiError(400, 'bad_request', message);
  }
  static unauthorized(message = 'unauthorized'): ApiError {
    return new ApiError(401, 'unauthorized', message);
  }
  static forbidden(message = 'forbidden'): ApiError {
    return new ApiError(403, 'forbidden', message);
  }
  static notFound(message = 'not found'): ApiError {
    return new ApiError(404, 'not_found', message);
  }
  static conflict(message: string): ApiError {
    return new ApiError(409, 'conflict', message);
  }
  static gone(message = 'expired or revoked'): ApiError {
    return new ApiError(410, 'gone', message);
  }
  static tooManyRequests(message = 'rate limit exceeded'): ApiError {
    return new ApiError(429, 'rate_limited', message);
  }
}
