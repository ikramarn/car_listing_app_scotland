import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';

/**
 * Reads `X-Correlation-ID` from the incoming request.
 * If absent, generates a new UUID v4.
 * Attaches the value to `req.correlationId` and echoes it in the response header.
 */
export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-correlation-id'];
  const correlationId =
    typeof incoming === 'string' && incoming.length > 0 ? incoming : uuidv4();

  (req as Request & { correlationId: string }).correlationId = correlationId;
  res.setHeader('X-Correlation-ID', correlationId);

  next();
}
