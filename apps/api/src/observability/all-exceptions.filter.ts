import { Catch, HttpException, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { JsonLogger } from './json-logger.js';
import { currentRequestId } from './request-context.js';

interface HttpRequestLike {
  method?: string;
  originalUrl?: string;
  url?: string;
}

const log = new JsonLogger();

/**
 * Logs every failed request as a structured line (5xx error, 4xx warn) with the request id, the
 * method, the path without its query string, the status and the error class. No message text and
 * no stack. The response itself is left to Nest's default handling, so the body does not change.
 */
@Catch()
export class AllExceptionsFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost): void {
    const req = host.switchToHttp().getRequest<HttpRequestLike>();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    log.write(status >= 500 ? 'error' : 'warn', {
      msg: 'request failed',
      requestId: currentRequestId(),
      method: req.method,
      path: (req.originalUrl ?? req.url ?? '').split('?')[0],
      status,
      errorClass:
        (exception as { constructor?: { name?: string } })?.constructor?.name ?? 'Unknown',
    });
    super.catch(exception, host);
  }
}
