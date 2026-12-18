// Admin correction and audit viewer rules (FS-23; API-CONTRACT section 8.15; PERMISSIONS AMB-16; RULE-145).
// Pure: no I/O, no clock. The request checks use the same field codes and fixed messages as the validation
// kernel, and a message never echoes the submitted value.
import { isValidTimestamp } from './dates.js';
import type { FieldProblem } from './envelope.js';

export type Checked<T> = { ok: true; value: T } | { ok: false; fields: FieldProblem[] };

const MESSAGES = {
  REQUIRED: 'Required.',
  TYPE: 'Wrong type.',
  UNKNOWN_FIELD: 'Unknown field.',
  FORMAT: 'Invalid format.',
  LENGTH: 'Wrong length.',
  RANGE: 'Out of range.',
  VALUE: 'Not an allowed value.',
} as const;
type Code = keyof typeof MESSAGES;

const problem = (path: string, code: Code): FieldProblem => ({
  path,
  code,
  message: MESSAGES[code],
});
const isPlain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const shown = (k: string): string => (k.length > 40 ? k.slice(0, 40) : k);

/** The key of the audit `new_value` that records the open month of a closed-month correction (plan L1). */
export const RECORDED_IN_MONTH_KEY = '_recorded_in_month';
export const REASON_MAX = 500;
export const ENTITY_PATTERN = /^[a-z][a-z0-9_]{0,59}$/;
export const FIELD_PATTERN = /^[a-z][a-z0-9_]{0,59}$/;
export const RECORD_ID_MAX = 64;
export const MONTH_PATTERN = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
/** Fields no Admin correction may change: identity, concurrency and bookkeeping columns. */
export const PROTECTED_FIELDS: readonly string[] = [
  'id',
  'row_version',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
];
const CONTROL = /[\u0000-\u001f\u007f]/;

export interface AdminEditRequest {
  entity: string;
  id: string;
  rowVersion: number;
  changes: Record<string, unknown>;
  reason: string;
}

const EDIT_KEYS = ['entity', 'id', 'row_version', 'changes', 'reason'];

/** Checks the body of `admin.edit` `{entity, id, row_version, changes, reason}` (plan L3). The reason is trimmed. */
export function checkEditRequest(body: unknown): Checked<AdminEditRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  for (const k of Object.keys(b))
    if (!EDIT_KEYS.includes(k)) fields.push(problem(shown(k), 'UNKNOWN_FIELD'));

  let entity = '';
  if (b.entity === undefined) fields.push(problem('entity', 'REQUIRED'));
  else if (typeof b.entity !== 'string') fields.push(problem('entity', 'TYPE'));
  else if (!ENTITY_PATTERN.test(b.entity)) fields.push(problem('entity', 'FORMAT'));
  else entity = b.entity;

  let id = '';
  if (b.id === undefined) fields.push(problem('id', 'REQUIRED'));
  else if (typeof b.id !== 'string') fields.push(problem('id', 'TYPE'));
  else if (b.id.length < 1 || b.id.length > RECORD_ID_MAX || CONTROL.test(b.id))
    fields.push(problem('id', 'FORMAT'));
  else id = b.id;

  let rowVersion = 0;
  if (b.row_version === undefined) fields.push(problem('row_version', 'REQUIRED'));
  else if (typeof b.row_version !== 'number' || !Number.isInteger(b.row_version))
    fields.push(problem('row_version', 'TYPE'));
  else if (b.row_version < 1) fields.push(problem('row_version', 'RANGE'));
  else rowVersion = b.row_version;

  let reason = '';
  if (b.reason === undefined || b.reason === null) fields.push(problem('reason', 'REQUIRED'));
  else if (typeof b.reason !== 'string') fields.push(problem('reason', 'TYPE'));
  else {
    const t = b.reason.trim();
    if (t === '') fields.push(problem('reason', 'REQUIRED'));
    else if (t.length > REASON_MAX) fields.push(problem('reason', 'LENGTH'));
    else reason = t;
  }

  let changes: Record<string, unknown> = {};
  if (b.changes === undefined) fields.push(problem('changes', 'REQUIRED'));
  else if (!isPlain(b.changes)) fields.push(problem('changes', 'TYPE'));
  else {
    const keys = Object.keys(b.changes);
    if (keys.length === 0) fields.push(problem('changes', 'REQUIRED'));
    for (const k of keys) {
      if (!FIELD_PATTERN.test(k)) fields.push(problem('changes.' + shown(k), 'FORMAT'));
      else if (PROTECTED_FIELDS.includes(k)) fields.push(problem('changes.' + k, 'VALUE'));
    }
    changes = b.changes;
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { entity, id, rowVersion, changes, reason } };
}

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export interface EditDiff {
  /** The fields whose value really changes, with the value before and after. Equal values are dropped. */
  oldValue: Record<string, unknown>;
  newValue: Record<string, unknown>;
  fields: string[];
}

/** The old and new values of the changed fields only. An empty `fields` list means nothing changes. */
export function diff(current: Record<string, unknown>, changes: Record<string, unknown>): EditDiff {
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  const fields: string[] = [];
  for (const k of Object.keys(changes).sort()) {
    if (same(current[k], changes[k])) continue;
    oldValue[k] = current[k] === undefined ? null : current[k];
    newValue[k] = changes[k] === undefined ? null : changes[k];
    fields.push(k);
  }
  return { oldValue, newValue, fields };
}

export type ClosedMonthDecision =
  | { allowed: true; recordedInMonth: string | null }
  | { allowed: false; reason: 'REASON_REQUIRED' | 'NO_OPEN_MONTH' };

/**
 * AMB-16 (decided by Leo, 2026-12-17/18; RULE-145): a correction to a record inside a closed month is allowed
 * only with a written reason, and it is recorded in the next open month; the closed month's stored results are
 * not changed. A record outside a closed month is a normal edit (`recordedInMonth` null).
 */
export function decideClosedMonth(input: {
  closed: boolean;
  reason: string | null | undefined;
  nextOpenMonth: string | null | undefined;
}): ClosedMonthDecision {
  if (!input.closed) return { allowed: true, recordedInMonth: null };
  if (typeof input.reason !== 'string' || input.reason.trim() === '')
    return { allowed: false, reason: 'REASON_REQUIRED' };
  if (typeof input.nextOpenMonth !== 'string' || !MONTH_PATTERN.test(input.nextOpenMonth))
    return { allowed: false, reason: 'NO_OPEN_MONTH' };
  return { allowed: true, recordedInMonth: input.nextOpenMonth };
}

/** The audit `new_value` of an edit: the changed fields, plus the reserved month key for a closed-month correction. */
export function auditNewValue(
  newValue: Record<string, unknown>,
  recordedInMonth: string | null,
): Record<string, unknown> {
  return recordedInMonth === null
    ? { ...newValue }
    : { ...newValue, [RECORDED_IN_MONTH_KEY]: recordedInMonth };
}

// ---- audit viewer ----

export const AUDIT_PAGE_DEFAULT = 50;
export const AUDIT_PAGE_MAX = 50;
const PG_TS = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$/;
export const AUDIT_ID_PATTERN = /^AUD-[0-9]{6}$/;

export interface AuditCursor {
  /** `created_at` of the last row of the previous page, as a UTC text with up to microseconds. */
  at: string;
  id: string;
}

export function encodeCursor(c: AuditCursor): string {
  const b64 = btoa(JSON.stringify({ t: c.at, i: c.id }));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Strict: null for anything that is not a cursor this module produced. */
export function decodeCursor(s: unknown): AuditCursor | null {
  if (typeof s !== 'string' || s.length === 0 || s.length > 200 || !/^[A-Za-z0-9_-]+$/.test(s))
    return null;
  try {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    const o = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as unknown;
    if (!isPlain(o) || Object.keys(o).length !== 2) return null;
    if (typeof o.t !== 'string' || !PG_TS.test(o.t)) return null;
    if (typeof o.i !== 'string' || !AUDIT_ID_PATTERN.test(o.i)) return null;
    return { at: o.t, id: o.i };
  } catch {
    return null;
  }
}

export interface AuditListQuery {
  limit: number;
  after: AuditCursor | null;
  filters: {
    userId?: string;
    entity?: string;
    recordId?: string;
    action?: string;
    from?: string;
    to?: string;
  };
}

const QUERY_KEYS = ['cursor', 'limit', 'user_id', 'entity', 'record_id', 'action', 'from', 'to'];
const ACTION_PATTERN = /^[A-Z][A-Z0-9_.]{0,59}$/;

/** Checks the query of `audit.list` (plan L3). An unknown key is `UNKNOWN_FIELD` (API-CONTRACT section 6.1). */
export function checkAuditListQuery(query: unknown): Checked<AuditListQuery> {
  const q = isPlain(query) ? query : {};
  const fields: FieldProblem[] = [];
  for (const k of Object.keys(q))
    if (!QUERY_KEYS.includes(k)) fields.push(problem(shown(k), 'UNKNOWN_FIELD'));
  const text = (key: string, ok: (s: string) => boolean): string | undefined => {
    const v = q[key];
    if (v === undefined) return undefined;
    if (typeof v !== 'string') fields.push(problem(key, 'TYPE'));
    else if (!ok(v)) fields.push(problem(key, 'FORMAT'));
    else return v;
    return undefined;
  };
  const plainId = (s: string): boolean =>
    s.length >= 1 && s.length <= RECORD_ID_MAX && !CONTROL.test(s);

  let limit = AUDIT_PAGE_DEFAULT;
  if (q.limit !== undefined) {
    if (typeof q.limit !== 'string' || !/^[0-9]{1,6}$/.test(q.limit))
      fields.push(problem('limit', 'TYPE'));
    else {
      const n = Number(q.limit);
      if (n < 1 || n > AUDIT_PAGE_MAX) fields.push(problem('limit', 'RANGE'));
      else limit = n;
    }
  }
  let after: AuditCursor | null = null;
  if (q.cursor !== undefined) {
    if (typeof q.cursor !== 'string') fields.push(problem('cursor', 'TYPE'));
    else {
      after = decodeCursor(q.cursor);
      if (after === null) fields.push(problem('cursor', 'FORMAT'));
    }
  }
  const filters: AuditListQuery['filters'] = {};
  const userId = text('user_id', plainId);
  if (userId !== undefined) filters.userId = userId;
  const entity = text('entity', (s) => ENTITY_PATTERN.test(s));
  if (entity !== undefined) filters.entity = entity;
  const recordId = text('record_id', plainId);
  if (recordId !== undefined) filters.recordId = recordId;
  const action = text('action', (s) => ACTION_PATTERN.test(s));
  if (action !== undefined) filters.action = action;
  const from = text('from', (s) => isValidTimestamp(s));
  if (from !== undefined) filters.from = from;
  const to = text('to', (s) => isValidTimestamp(s));
  if (to !== undefined) filters.to = to;
  if (filters.from !== undefined && filters.to !== undefined && filters.from > filters.to)
    fields.push(problem('to', 'RANGE'));
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { limit, after, filters } };
}
