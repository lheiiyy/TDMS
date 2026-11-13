import { AsyncLocalStorage } from 'node:async_hooks';

/** Holds the request id for the whole life of one request, so any log line can carry it. */
const storage = new AsyncLocalStorage<{ requestId: string }>();

export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return storage.run({ requestId }, fn);
}

export function currentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}
