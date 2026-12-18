// Small helpers shared by the FS-24 rule files (recycle bin, reassignment queue). Pure: no I/O, no clock.
import type { FieldProblem } from './envelope.js';

export type Checked<T> = { ok: true; value: T } | { ok: false; fields: FieldProblem[] };

export const MESSAGES = {
  REQUIRED: 'Required.',
  TYPE: 'Wrong type.',
  UNKNOWN_FIELD: 'Unknown field.',
  FORMAT: 'Invalid format.',
  LENGTH: 'Wrong length.',
  RANGE: 'Out of range.',
  VALUE: 'Not an allowed value.',
} as const;
export type Code = keyof typeof MESSAGES;

export const problem = (path: string, code: Code): FieldProblem => ({
  path,
  code,
  message: MESSAGES[code],
});
export const isPlain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
export const shown = (k: string): string => (k.length > 40 ? k.slice(0, 40) : k);
export const CONTROL = /[\u0000-\u001f\u007f]/;
export const REASON_MAX = 500;
export const PAGE_DEFAULT = 50;
export const PAGE_MAX = 50;
const PG_TS = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$/;

/** Reads a required, trimmed text field with a maximum length; pushes a problem and returns '' when it fails. */
export function requiredText(
  b: Record<string, unknown>,
  key: string,
  max: number,
  fields: FieldProblem[],
): string {
  const v = b[key];
  if (v === undefined || v === null) fields.push(problem(key, 'REQUIRED'));
  else if (typeof v !== 'string') fields.push(problem(key, 'TYPE'));
  else {
    const t = v.trim();
    if (t === '') fields.push(problem(key, 'REQUIRED'));
    else if (t.length > max) fields.push(problem(key, 'LENGTH'));
    else if (CONTROL.test(t)) fields.push(problem(key, 'FORMAT'));
    else return t;
  }
  return '';
}

export function rowVersionOf(b: Record<string, unknown>, fields: FieldProblem[]): number {
  const v = b.row_version;
  if (v === undefined) fields.push(problem('row_version', 'REQUIRED'));
  else if (typeof v !== 'number' || !Number.isInteger(v))
    fields.push(problem('row_version', 'TYPE'));
  else if (v < 1) fields.push(problem('row_version', 'RANGE'));
  else return v;
  return 0;
}

export function unknownKeys(
  b: Record<string, unknown>,
  allowed: readonly string[],
  fields: FieldProblem[],
): void {
  for (const k of Object.keys(b))
    if (!allowed.includes(k)) fields.push(problem(shown(k), 'UNKNOWN_FIELD'));
}

export interface PageCursor {
  /** The time of the last row of the previous page, as UTC text with up to microseconds. */
  at: string;
  id: string;
}

export function encodeCursor(c: PageCursor): string {
  return btoa(JSON.stringify({ t: c.at, i: c.id }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Strict: null for anything that is not a cursor this module produced. */
export function decodeCursor(s: unknown, idPattern: RegExp): PageCursor | null {
  if (typeof s !== 'string' || s.length === 0 || s.length > 200 || !/^[A-Za-z0-9_-]+$/.test(s))
    return null;
  try {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    const o = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as unknown;
    if (!isPlain(o) || Object.keys(o).length !== 2) return null;
    if (typeof o.t !== 'string' || !PG_TS.test(o.t)) return null;
    if (typeof o.i !== 'string' || !idPattern.test(o.i)) return null;
    return { at: o.t, id: o.i };
  } catch {
    return null;
  }
}

/** Reads `limit` (1..50, default 50) and `cursor` of a list query. */
export function pageParams(
  q: Record<string, unknown>,
  idPattern: RegExp,
  fields: FieldProblem[],
): { limit: number; after: PageCursor | null } {
  let limit = PAGE_DEFAULT;
  if (q.limit !== undefined) {
    if (typeof q.limit !== 'string' || !/^[0-9]{1,6}$/.test(q.limit))
      fields.push(problem('limit', 'TYPE'));
    else {
      const n = Number(q.limit);
      if (n < 1 || n > PAGE_MAX) fields.push(problem('limit', 'RANGE'));
      else limit = n;
    }
  }
  let after: PageCursor | null = null;
  if (q.cursor !== undefined) {
    if (typeof q.cursor !== 'string') fields.push(problem('cursor', 'TYPE'));
    else {
      after = decodeCursor(q.cursor, idPattern);
      if (after === null) fields.push(problem('cursor', 'FORMAT'));
    }
  }
  return { limit, after };
}
