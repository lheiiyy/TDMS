import { errors } from '@tdms/shared';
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

/**
 * The payload is only the AppError's details (field list, rule id, retry_after), passed through
 * the FS-05 redact(). Never a request or response body. CONFLICT's `current` (the whole current
 * record, free text included) is dropped: redact() works by key name only, so at most its
 * `row_version` is kept. Null when there is nothing.
 */
export function payloadOf(thrown: unknown): string | null {
  if (!(thrown instanceof errors.AppError)) return null;
  const { current, ...rest } = thrown.details as Record<string, unknown>;
  const rowVersion = (current as { row_version?: unknown } | null | undefined)?.row_version;
  const details: Record<string, unknown> =
    typeof rowVersion === 'number' ? { ...rest, row_version: rowVersion } : rest;
  if (Object.keys(details).length === 0) return null;
  const text = JSON.stringify(redact(details));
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
