import { Request, Response, NextFunction } from 'express';
import { ApiError } from '../errors/ApiError';

/**
 * Global Express error handler.
 * Converts ApiError instances into the standard error envelope.
 * Catches unexpected errors and returns a generic 500.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const correlationId = (req as Request & { correlationId?: string }).correlationId;

  if (err instanceof ApiError) {
    const body: Record<string, unknown> = {
      error: err.errorCode,
      message: err.message,
      correlationId,
    };
    if (err.field !== undefined) {
      body['field'] = err.field;
    }
    res.status(err.statusCode).json(body);
    return;
  }

  // Unexpected / unhandled errors — never expose internals
  console.error('[error] Unhandled error', { correlationId, err });
  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected error occurred',
    correlationId,
  });
}
