import { z } from 'zod';
import { ValidationError, type ErrorDetail } from '../errors.js';

/** Hard limits that protect the database from abusive payloads. */
export const LIMITS = {
  maxRecordsPerBatch: 10_000,
  maxDepth: 32,
  maxKeyLength: 256,
} as const;

export type JsonObject = Record<string, unknown>;

/**
 * Shape of the POST /api/records request body.
 * `data` may be the already-parsed JSON value, or a raw JSON string
 * (useful for clients that want the server to report parse errors).
 */
export const createRecordsBodySchema = z.object({
  source: z.enum(['paste', 'upload']).default('paste'),
  filename: z.string().trim().min(1).max(255).optional(),
  data: z.unknown(),
});

export type CreateRecordsBody = z.infer<typeof createRecordsBodySchema>;

export const listRecordsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  batchId: z.string().uuid().optional(),
});

export type ListRecordsQuery = z.infer<typeof listRecordsQuerySchema>;

export const idParamSchema = z.object({
  id: z
    .string()
    .regex(/^\d+$/, 'id must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0 && Number.isSafeInteger(n), 'id must be a positive integer'),
});

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Convert a JSON.parse SyntaxError into a friendlier message with line/column when available. */
function describeParseError(err: unknown, raw: string): string {
  const message = err instanceof Error ? err.message : 'Unknown parse error';
  const match = /position (\d+)/.exec(message);
  if (!match) return `Invalid JSON: ${message}`;
  const pos = Number(match[1]);
  const before = raw.slice(0, pos);
  const line = before.split('\n').length;
  const col = pos - before.lastIndexOf('\n');
  return `Invalid JSON at line ${line}, column ${col}: ${message}`;
}

/** Parses `data` when it arrives as a string; otherwise returns it untouched. */
export function parseIfString(data: unknown): unknown {
  if (typeof data !== 'string') return data;
  const trimmed = data.trim();
  if (trimmed.length === 0) throw new ValidationError('JSON input is empty.');
  try {
    return JSON.parse(trimmed);
  } catch (err) {
    throw new ValidationError(describeParseError(err, trimmed));
  }
}

function validateObject(value: JsonObject, path: string, details: ErrorDetail[]): void {
  if (Object.keys(value).length === 0) {
    details.push({ path, message: 'Object must have at least one property.' });
    return;
  }
  checkDepthAndKeys(value, path, 1, details);
}

function checkDepthAndKeys(value: unknown, path: string, depth: number, details: ErrorDetail[]): void {
  if (depth > LIMITS.maxDepth) {
    details.push({ path, message: `Nesting exceeds the maximum depth of ${LIMITS.maxDepth}.` });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => checkDepthAndKeys(item, `${path}[${i}]`, depth + 1, details));
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (key.length === 0) {
        details.push({ path, message: 'Property names must not be empty.' });
      } else if (key.length > LIMITS.maxKeyLength) {
        details.push({ path: `${path}.${key.slice(0, 20)}…`, message: `Property name exceeds ${LIMITS.maxKeyLength} characters.` });
      } else if (key.includes('\u0000')) {
        details.push({ path: `${path}.${key}`, message: 'Property names must not contain NUL characters.' });
      }
      if (typeof child === 'string' && child.includes('\u0000')) {
        details.push({ path: `${path}.${key}`, message: 'String values must not contain NUL characters (unsupported by PostgreSQL jsonb).' });
      }
      checkDepthAndKeys(child, `${path}.${key}`, depth + 1, details);
    }
  }
}

/**
 * Normalises the incoming JSON into a list of objects and validates each one.
 * Accepts a single object or an array of objects.
 * Throws ValidationError (400) with per-record details on failure.
 */
export function normaliseRecords(input: unknown): JsonObject[] {
  const value = parseIfString(input);
  const details: ErrorDetail[] = [];

  let items: unknown[];
  if (Array.isArray(value)) {
    if (value.length === 0) throw new ValidationError('Array must contain at least one object.');
    if (value.length > LIMITS.maxRecordsPerBatch) {
      throw new ValidationError(`Too many records: ${value.length}. Maximum is ${LIMITS.maxRecordsPerBatch} per submission.`);
    }
    items = value;
  } else if (isPlainObject(value)) {
    items = [value];
  } else {
    throw new ValidationError(
      `Top-level JSON must be an object or an array of objects, received ${value === null ? 'null' : typeof value}.`,
    );
  }

  const records: JsonObject[] = [];
  items.forEach((item, i) => {
    const path = `$[${i}]`;
    if (!isPlainObject(item)) {
      details.push({
        path,
        message: `Expected an object, received ${item === null ? 'null' : Array.isArray(item) ? 'array' : typeof item}.`,
      });
      return;
    }
    validateObject(item, path, details);
    records.push(item);
  });

  if (details.length > 0) {
    const n = details.length;
    throw new ValidationError(`${n} validation ${n === 1 ? 'issue' : 'issues'} found.`, details.slice(0, 50));
  }

  return records;
}
