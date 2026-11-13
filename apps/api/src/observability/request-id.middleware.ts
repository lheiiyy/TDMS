import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { JsonLogger } from './json-logger.js';
import { runWithRequestId } from './request-context.js';

export const REQUEST_ID_HEADER = 'x-request-id';
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function isSafeRequestId(value: string): boolean {
  return SAFE_ID.test(value);
}

/** Accepts the incoming id only when it is a single safe value; otherwise generates one. */
export function resolveRequestId(incoming: string | string[] | undefined): string {
  if (typeof incoming === 'string' && isSafeRequestId(incoming)) return incoming;
  return randomUUID();
}

const requestLog = new JsonLogger();

/** Sets the id, returns it in the response header, logs one line when the response is done. */
export function requestIdMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
): void {
  const requestId = resolveRequestId(req.headers[REQUEST_ID_HEADER]);
  res.setHeader(REQUEST_ID_HEADER, requestId);
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    requestLog.write('log', {
      msg: 'request',
      requestId,
      method: req.method,
      path: (req.url ?? '').split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs * 10) / 10,
    });
  });
  runWithRequestId(requestId, next, started);
}
