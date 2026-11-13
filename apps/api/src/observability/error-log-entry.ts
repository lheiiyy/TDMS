import { errors, ids } from '@tdms/shared';
import type { ErrorLogEntry } from '../database/error-log.writer.js';
import { redact } from './redact.js';

export const MESSAGE_MAX_CHARS = 500;
export const STACK_MAX_FRAMES = 20;
export const STACK_MAX_CHARS = 2000;
export const PAYLOAD_MAX_CHARS = 50000;

/** The path only: the query string (and any fragment) is dropped, as in the FS-05 log line. */
export function routeOf(url: string): string {
  return url.split('?')[0]!.split('#')[0]!;
}

export function errorClassOf(thrown: unknown): string {
  const name = (thrown as { constructor?: { name?: unknown } } | null | undefined)?.constructor
    ?.name;
  return typeof name === 'string' && name !== '' ? name : 'Unknown';
}

/** A real V8 frame, "at fn (file:line:col)" or "at file:line:col"; a message line starting with "at " does not match. */
function isFrame(line: string): boolean {
  return /^at\s.*:\d+:\d+\)?$/.test(line);
}

/**
 * Stack frames only: every line that is not an "at ..." frame is dropped, so the first line (which
 * repeats the message, possibly over several lines) never reaches error_log. At most 20 frames and
 * 2,000 characters, cut at a whole frame.
 */
export function trimStack(stack: unknown): string | null {
  if (typeof stack !== 'string') return null;
  const frames = stack
    .split('\n')
    .map((line) => line.trim())
    .filter(isFrame)
    .slice(0, STACK_MAX_FRAMES);
  let out = '';
  for (const frame of frames) {
    const next = out === '' ? frame : `${out}\n${frame}`;
    if (next.length > STACK_MAX_CHARS) break;
    out = next;
  }
  if (out === '' && frames.length > 0) out = frames[0]!.slice(0, STACK_MAX_CHARS);
  return out === '' ? null : out;
}

/**
 * Only the app's own typed errors (AppError, which includes the validation errors) carry a message
 * into error_log, cut to 500 characters. Any other message is null: driver and library messages
 * can echo row values.
 */
export function messageOf(thrown: unknown): string | null {
  if (!(thrown instanceof errors.AppError)) return null;
  return thrown.message.slice(0, MESSAGE_MAX_CHARS);
}

/** AppError code; SERVER for any other 5xx; otherwise null (http_status and error_class tell). */
export function codeOf(thrown: unknown, httpStatus: number): string | null {
  if (thrown instanceof errors.AppError) return thrown.code;
  return httpStatus >= 500 ? 'SERVER' : null;
}

const FIELD_PATH_RE = /^[A-Za-z0-9_$.[\]-]{1,100}$/;
const TOKEN_CODE_RE = /^[A-Z][A-Z0-9_]{0,39}$/;
const RULE_ID_RE = /^RULE-\d{3,4}$/;
const MAX_FIELDS = 50;
/** Detail keys that may carry an entity or record ID; the value is kept only if it is a valid registry ID. */
const ID_KEYS = ['entity_id', 'record_id'] as const;

function isRegistryId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    ids.parse(value);
    return true;
  } catch {
    return false;
  }
}

function isRowVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

interface FieldRef {
  path: string;
  code: string | null;
}

/**
 * Field names with their field codes only. The real shape is [{ path, code, message }]; the
 * message and any other key are dropped. The older object shape { field: text } keeps the field
 * name only (the text is dropped). A name or code that does not look like one is dropped.
 */
function fieldRefsOf(fields: unknown): FieldRef[] {
  const refs: FieldRef[] = [];
  if (Array.isArray(fields)) {
    for (const item of fields) {
      const { path, code } = (item ?? {}) as { path?: unknown; code?: unknown };
      if (typeof path !== 'string' || !FIELD_PATH_RE.test(path)) continue;
      refs.push({
        path,
        code: typeof code === 'string' && TOKEN_CODE_RE.test(code) ? code : null,
      });
    }
  } else if (fields !== null && typeof fields === 'object') {
    for (const path of Object.keys(fields)) {
      if (FIELD_PATH_RE.test(path)) refs.push({ path, code: null });
    }
  }
  return refs.slice(0, MAX_FIELDS);
}

/**
 * The payload is an ALLOW-list of the AppError's details, never a request or response body:
 * `code` and `rule_id` (when they look like one), the field names with their field codes,
 * entity and record IDs (only valid registry IDs), and `row_version`. Every other detail key is
 * dropped, whatever it holds. CONFLICT's `current` (the whole current record) leaves only its
 * `row_version`. The result then passes through the FS-05 redact() as a second guard. Null when
 * nothing is left.
 */
export function payloadOf(thrown: unknown): string | null {
  if (!(thrown instanceof errors.AppError)) return null;
  const d = thrown.details as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof d.code === 'string' && TOKEN_CODE_RE.test(d.code)) out.code = d.code;
  if (typeof d.rule_id === 'string' && RULE_ID_RE.test(d.rule_id)) out.rule_id = d.rule_id;
  if ('fields' in d) {
    const refs = fieldRefsOf(d.fields);
    if (refs.length > 0) out.fields = refs;
  }
  for (const key of ID_KEYS) if (isRegistryId(d[key])) out[key] = d[key];
  const rowVersion =
    d.current !== null && typeof d.current === 'object'
      ? (d.current as { row_version?: unknown }).row_version
      : d.row_version;
  if (isRowVersion(rowVersion)) out.row_version = rowVersion;
  if (Object.keys(out).length === 0) return null;
  const text = JSON.stringify(redact(out));
  return text.length <= PAYLOAD_MAX_CHARS ? text : JSON.stringify({ truncated: true });
}

export interface FailedRequest {
  thrown: unknown;
  httpStatus: number;
  requestId: string | undefined;
  method: string | undefined;
  url: string;
  durationMs: number | undefined;
  environment: string;
}

/** Builds the error_log row for a failed request. Pure: no I/O, no clock. */
export function buildErrorLogEntry(f: FailedRequest): ErrorLogEntry {
  return {
    requestId: f.requestId ?? null,
    environment: f.environment,
    method: f.method ?? null,
    route: routeOf(f.url),
    httpStatus: f.httpStatus,
    code: codeOf(f.thrown, f.httpStatus),
    errorClass: errorClassOf(f.thrown),
    message: messageOf(f.thrown),
    stack: trimStack((f.thrown as { stack?: unknown } | null | undefined)?.stack),
    durationMs: f.durationMs ?? null,
    userId: null, // no authentication before FS-14
    entityRef: null,
    payload: payloadOf(f.thrown),
  };
}
