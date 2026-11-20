import type { ErrorLogEntry } from '../database/error-log.writer.js';
import { errorClassOf, messageOf, trimStack } from '../observability/error-log-entry.js';
import { redact } from '../observability/redact.js';

/** error_log code for every job that ends Failed (FS-13). */
export const JOB_FAILED = 'JOB_FAILED';

/** error_class for a job whose lease ran out (the worker died or hung). */
export const LEASE_EXPIRED = 'LeaseExpired';

/** The longest jobs.last_error the table accepts (CHECK in migration 0004). */
export const LAST_ERROR_MAX_CHARS = 500;

/**
 * The text kept in jobs.last_error: the error class, plus the message only for the app's own typed
 * errors (the error_log rule: library and driver messages can echo row values). At most 500
 * characters. Pure.
 */
export function lastErrorOf(thrown: unknown): string {
  const cls = errorClassOf(thrown);
  const message = messageOf(thrown);
  return (message ? `${cls}: ${message}` : cls).slice(0, LAST_ERROR_MAX_CHARS);
}

export interface FailedJob {
  id: string;
  type: string;
  attempts: number;
  /** The last error; for a lease that ran out there is none (use errorClass). */
  thrown?: unknown;
  errorClass?: string;
  environment: string;
}

/**
 * The error_log row for a job that ended Failed. Same privacy rules as a failed request: message only
 * from typed errors, stack frames only, payload through the FS-05 redact(). The job payload itself
 * is never copied. Pure.
 */
export function buildJobErrorLogEntry(f: FailedJob): ErrorLogEntry {
  const thrown = f.thrown;
  return {
    requestId: null,
    environment: f.environment,
    method: null,
    route: null,
    httpStatus: null,
    code: JOB_FAILED,
    errorClass: f.errorClass ?? errorClassOf(thrown),
    message: thrown === undefined ? null : messageOf(thrown),
    stack:
      thrown === undefined
        ? null
        : trimStack((thrown as { stack?: unknown } | null | undefined)?.stack),
    durationMs: null,
    userId: null,
    entityRef: `job:${f.id}`,
    payload: JSON.stringify(redact({ job_type: f.type, attempts: f.attempts })),
  };
}
