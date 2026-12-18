import { Catch, HttpException, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { envelope, errors } from '@tdms/shared';
import { ErrorLogWriter, type ErrorLogEntry } from '../database/error-log.writer.js';
import { buildErrorLogEntry, errorClassOf, routeOf } from './error-log-entry.js';
import { JsonLogger } from './json-logger.js';
import { currentRequestDurationMs, currentRequestId } from './request-context.js';

interface HttpRequestLike {
  method?: string;
  originalUrl?: string;
  url?: string;
}

const log = new JsonLogger();

/**
 * HTTP status of an AppError that is answered with the failure envelope (FS-09 CONFLICT, FS-14 the
 * auth, validation and CONFIG_MISSING codes). Any other AppError keeps the earlier default handling.
 */
const ENVELOPE_STATUS: Readonly<Record<string, number>> = {
  CONFLICT: 409,
  // FS-24 (Leo, issue #181, option A): a rule refusal such as a referenced delete or the RULE-145 closed-month refusal.
  BLOCKED_BY_RULE: 409,
  // FS-28 (Leo, 2026-12-13): an unknown id (API-CONTRACT section 4).
  NOT_FOUND: 404,
  // FS-29 S8 (Leo, issue #160): a filter outside the caller's scope (API-CONTRACT section 4), never a 500.
  NOT_IN_SCOPE: 403,
  AUTH_FAILED: 401,
  AUTH_REQUIRED: 401,
  SESSION_EXPIRED: 401,
  AUTH_LOCKED: 429,
  FORBIDDEN: 403,
  VALIDATION: 400,
  // FS-14: a required setting is unset (for example CFG-001 to CFG-003 before the bootstrap). Fails closed.
  CONFIG_MISSING: 503,
};

/** Statuses that get an error_log row (FS-08, Leo's proxy decision 2026-11-13). */
export function recordsErrorLog(status: number): boolean {
  return status >= 500 || status === 401 || status === 403 || status === 409;
}

/**
 * Logs every failed request as a structured line (5xx error, 4xx warn) with the request id, the
 * method, the path without its query string, the status and the error class. No message text and
 * no stack. The response itself is left to Nest's default handling, so the body does not change.
 * It then writes an error_log row with the same request id (FS-08), but only for a status that
 * `recordsErrorLog` accepts: 5xx, 401, 403 (denials are counted there, ARCHITECTURE §11) and 409.
 * A 400, 404, 422 or any other 4xx stays in the log line only. That write runs after the response
 * and never changes it; if it fails, a warning line is logged and nothing else happens.
 */
@Catch()
export class AllExceptionsFilter extends BaseExceptionFilter {
  constructor(private readonly errorLog: ErrorLogWriter) {
    super();
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    const req = host.switchToHttp().getRequest<HttpRequestLike>();
    const envelopeStatus =
      exception instanceof errors.AppError ? ENVELOPE_STATUS[exception.code] : undefined;
    const isConflict = envelopeStatus !== undefined;
    const status = isConflict
      ? envelopeStatus
      : exception instanceof HttpException
        ? exception.getStatus()
        : 500;
    const requestId = currentRequestId();
    const url = req.originalUrl ?? req.url ?? '';
    log.write(status >= 500 ? 'error' : 'warn', {
      msg: 'request failed',
      requestId,
      method: req.method,
      path: routeOf(url),
      status,
      errorClass: errorClassOf(exception),
    });
    if (isConflict) this.replyEnvelope(exception, host, requestId, envelopeStatus);
    if (!recordsErrorLog(status)) {
      if (!isConflict) super.catch(exception, host);
      return;
    }
    const entry = buildErrorLogEntry({
      thrown: exception,
      httpStatus: status,
      requestId,
      method: req.method,
      url,
      durationMs: currentRequestDurationMs(),
      environment: process.env.NODE_ENV || 'development',
    });
    if (!isConflict) super.catch(exception, host);
    this.record(entry);
  }

  /** Answers with the failure envelope: a stale write is 409 with the current record (FS-09); FS-14 adds the auth codes. */
  private replyEnvelope(
    exception: unknown,
    host: ArgumentsHost,
    requestId: string | undefined,
    status: number,
  ) {
    const now = new Date().toISOString();
    const body = envelope.fromError(exception, {
      requestId: requestId ?? 'unknown',
      serverTime: now,
      serverDate: now.slice(0, 10),
      build: process.env.BUILD_ID ?? 'dev',
    });
    host
      .switchToHttp()
      .getResponse<{ status(n: number): { json(b: unknown): void } }>()
      .status(status)
      .json(body);
  }

  private record(entry: ErrorLogEntry): void {
    void Promise.resolve()
      .then(() => this.errorLog.write(entry))
      .catch((error: unknown) => {
        log.write('warn', {
          msg: 'error_log write failed',
          requestId: entry.requestId ?? undefined,
          errorClass: errorClassOf(error),
        });
      });
  }
}
