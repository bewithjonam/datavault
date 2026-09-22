import type { ErrorRequestHandler, RequestHandler } from 'express';
import { HttpError } from '../errors.js';
import { env } from '../config/env.js';

interface BodyParserError extends Error {
  type?: string;
  status?: number;
  expose?: boolean;
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}` } });
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }

  const bp = err as BodyParserError;

  // express.json() failures
  if (bp?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: `Request body is not valid JSON: ${bp.message}` } });
    return;
  }
  if (bp?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: `Payload exceeds the ${_req.path.startsWith('/api/cycle-counts') ? env.MAX_IMPORT_BODY : env.MAX_JSON_BODY} limit.` } });
    return;
  }

  const code = (err as { code?: unknown })?.code;
  if (typeof code === 'string') {
    // Node socket errors (ECONNREFUSED, ETIMEDOUT…) or SQLSTATE class 08 = connection failures
    const isConnection = code.startsWith('E') || code.startsWith('08');
    // PostgreSQL errors carry a 5-character SQLSTATE code
    const isPg = code.length === 5;
    if (isConnection || isPg) {
      // eslint-disable-next-line no-console
      console.error('Database error', err);
      res.status(isConnection ? 503 : 500).json({
        error: {
          code: isConnection ? 'DATABASE_UNAVAILABLE' : 'DATABASE_ERROR',
          message: isConnection ? 'Database is unavailable.' : 'A database error occurred while processing the request.',
        },
      });
      return;
    }
  }

  // eslint-disable-next-line no-console
  console.error('Unhandled error', err);
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: env.isProd ? 'An unexpected error occurred.' : (err as Error)?.message ?? 'Unknown error',
    },
  });
};
