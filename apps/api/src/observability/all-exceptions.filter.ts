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
    const isConflict = exception instanceof errors.AppError && exception.code === 'CONFLICT';
    const status = isConflict
      ? 409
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
    if (isConflict) this.replyConflict(exception, host, requestId);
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

  /** A stale write (row_version) answers 409 with the failure envelope and the current record (FS-09). */
  private replyConflict(exception: unknown, host: ArgumentsHost, requestId: string | undefined) {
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
      .status(409)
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
