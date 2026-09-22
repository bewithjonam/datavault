export interface ParseResult {
  ok: true;
  value: unknown;
  recordCount: number;
}
export interface ParseFailure {
  ok: false;
  message: string;
  line?: number;
  column?: number;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Parse JSON text and pre-validate its top-level shape, mirroring the server rules. */
export function analyseJson(text: string): ParseResult | ParseFailure {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, message: 'Paste or upload some JSON to get started.' };

  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON';
    const m = /position (\d+)/.exec(msg);
    if (m) {
      const pos = Number(m[1]);
      const before = trimmed.slice(0, pos);
      const line = before.split('\n').length;
      const column = pos - before.lastIndexOf('\n');
      return { ok: false, message: msg, line, column };
    }
    return { ok: false, message: msg };
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return { ok: false, message: 'Array is empty. Add at least one object.' };
    const bad = value.findIndex((v) => !isPlainObject(v));
    if (bad !== -1) return { ok: false, message: `Item at index ${bad} is not an object. Every array item must be a JSON object.` };
    return { ok: true, value, recordCount: value.length };
  }
  if (isPlainObject(value)) {
    if (Object.keys(value).length === 0) return { ok: false, message: 'Object is empty. Add at least one property.' };
    return { ok: true, value, recordCount: 1 };
  }
  return { ok: false, message: `Top-level value must be an object or an array of objects, not ${value === null ? 'null' : typeof value}.` };
}

export function prettyPrint(text: string): string {
  return JSON.stringify(JSON.parse(text), null, 2);
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
