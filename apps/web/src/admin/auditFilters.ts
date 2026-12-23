// The Audit log filters as typed, turned into the query `GET /audit` accepts (FS-27b). Pure. The API is
// the authority; these checks mirror `checkAuditListQuery` in packages/shared (admin-edit-rules) so a
// wrong entry gets a message under its field instead of a failed call. auditFilters.test.ts runs the
// shared rule on the same inputs, so the two cannot drift apart.
import type { ApiError } from '../auth/client';
import type { AuditFilters } from './client';

export type AuditFilterErrors = Partial<Record<keyof AuditFilters, string>>;

/**
 * Mirrors ORG_UTC_OFFSET_MINUTES in packages/shared (jobs): the organisation's time zone is
 * Asia/Manila (CONFIGURATION SY-011), UTC+08:00 all year.
 */
export const ORG_UTC_OFFSET_MINUTES = 8 * 60;

const DAY_MS = 24 * 60 * 60 * 1000;
const ID_MAX = 64;
const CONTROL = /[\u0000-\u001f\u007f]/;
const ENTITY = /^[a-z][a-z0-9_]{0,59}$/;
const ACTION = /^[A-Z][A-Z0-9_.]{0,59}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const ID_TEXT = 'Enter at most 64 characters.';
const DATE_TEXT = 'Enter a valid date as yyyy-mm-dd.';
const MESSAGES: Record<keyof AuditFilters, string> = {
  user_id: ID_TEXT,
  record_id: ID_TEXT,
  entity: 'Use lower-case letters, numbers and underscores, starting with a letter.',
  action: 'Use capital letters, numbers, dots and underscores, starting with a letter.',
  from: DATE_TEXT,
  to: DATE_TEXT,
};
export const RANGE_TEXT = 'The To date must not be before the From date.';

/** Screen order; the first invalid field gets the focus. */
export const AUDIT_FILTER_NAMES: readonly (keyof AuditFilters)[] = [
  'user_id',
  'entity',
  'record_id',
  'action',
  'from',
  'to',
];

/**
 * The first and last millisecond, in UTC, of one calendar day of the organisation; undefined when the
 * text is not a real date (2026-02-30) or a bound falls outside the years the API takes.
 */
export function orgDayBounds(day: string): { start: string; end: string } | undefined {
  if (!DAY.test(day)) return undefined;
  const midnight = Date.parse(`${day}T00:00:00.000Z`);
  if (Number.isNaN(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) {
    return undefined;
  }
  const first = midnight - ORG_UTC_OFFSET_MINUTES * 60_000;
  const start = new Date(first).toISOString();
  return start < '0001' ? undefined : { start, end: new Date(first + DAY_MS - 1).toISOString() };
}

/** The query to send and the message per wrong field. Send the query only when `errors` is empty. */
export function auditQuery(typed: AuditFilters): {
  query: AuditFilters;
  errors: AuditFilterErrors;
} {
  const query: Partial<Record<keyof AuditFilters, string>> = {};
  const errors: AuditFilterErrors = {};
  for (const name of AUDIT_FILTER_NAMES) {
    const value = (typed[name] ?? '').trim();
    if (value === '') continue;
    let sent: string | undefined;
    if (name === 'from') sent = orgDayBounds(value)?.start;
    else if (name === 'to') sent = orgDayBounds(value)?.end;
    else if (name === 'entity') sent = ENTITY.test(value) ? value : undefined;
    else if (name === 'action') sent = ACTION.test(value) ? value : undefined;
    else sent = value.length <= ID_MAX && !CONTROL.test(value) ? value : undefined;
    if (sent === undefined) errors[name] = MESSAGES[name];
    else query[name] = sent;
  }
  if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
    errors.to = RANGE_TEXT;
  }
  return { query, errors };
}

/** The fields the API refused (a VALIDATION error), with this screen's own text, never the server's. */
export function auditErrorsFromApi(error: ApiError): AuditFilterErrors {
  const errors: AuditFilterErrors = {};
  if (error.code !== 'VALIDATION') return errors;
  for (const problem of error.fields ?? []) {
    const name = AUDIT_FILTER_NAMES.find((entry) => entry === problem.path);
    if (name !== undefined) errors[name] = problem.code === 'RANGE' ? RANGE_TEXT : MESSAGES[name];
  }
  return errors;
}
