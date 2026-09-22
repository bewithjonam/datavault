import type { RequestHandler } from 'express';
import type { ZodTypeAny, z } from 'zod';
import { ValidationError } from '../errors.js';

type Source = 'body' | 'query' | 'params';

/**
 * Validates req[source] against a zod schema and stores the parsed value in
 * res.locals[source] (Express 5 makes req.query read-only).
 */
export function validate<S extends ZodTypeAny>(source: Source, schema: S): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((i) => ({
        path: i.path.length ? i.path.join('.') : source,
        message: i.message,
      }));
      next(new ValidationError(`Invalid request ${source}.`, details));
      return;
    }
    (res.locals as Record<Source, unknown>)[source] = result.data as z.infer<S>;
    next();
  };
}

export function parsed<T>(res: { locals: Record<string, unknown> }, source: Source): T {
  return res.locals[source] as T;
}
