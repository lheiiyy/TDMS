import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Holds the request id (and the request's start, a monotonic process.hrtime value) for the whole
 * life of one request, so any log line or error_log row can carry them.
 */
const storage = new AsyncLocalStorage<{ requestId: string; startedAt?: bigint }>();

export function runWithRequestId<T>(requestId: string, fn: () => T, startedAt?: bigint): T {
  return storage.run({ requestId, startedAt }, fn);
}

export function currentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}

/** Whole milliseconds since the current request started, or undefined outside a request. */
export function currentRequestDurationMs(): number | undefined {
  const startedAt = storage.getStore()?.startedAt;
  if (startedAt === undefined) return undefined;
  return Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6);
}
