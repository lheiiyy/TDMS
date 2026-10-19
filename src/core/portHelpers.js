'use strict';
// Helpers over the platform ports (slice 1-003). Each takes the port as an argument and names no platform global (ARC-15), so the
// same code runs against a fake in Node and against the Apps Script adapter. Errors is read at call time (load order does not matter).
const PortHelpers = (function () {
  const DEFAULT_RETRY_AFTER = 2; // seconds; a technical default for BUSY (SY-004), not a business rule

  // Runs fn inside the script lock (ARCHITECTURE §14.2). A wait that times out is BUSY with retry_after; the lock is always released.
  function withLock(lock, waitMs, fn, opts) {
    if (!lock || typeof lock.tryAcquire !== 'function' || typeof lock.release !== 'function') throw new Error('A lock port is required.');
    if (typeof fn !== 'function') throw new Error('A function is required.');
    const retryAfter = opts && opts.retryAfter !== undefined ? opts.retryAfter : DEFAULT_RETRY_AFTER;
    if (!lock.tryAcquire(waitMs)) throw Errors.busy(retryAfter);
    try {
      return fn();
    } finally {
      try {
        lock.release();
      } catch (e) {
        // the lock expires on its own; a failed release must not hide the result or the original error
      }
    }
  }

  // Epoch protocol (ARCHITECTURE §12). The entry carries the epoch read BEFORE the loader ran, so a bump during the load makes the
  // stored entry stale at once. Eviction, a damaged entry or a failing cache all fall back to the loader. A value too big to cache is
  // returned without being stored. Errors from the loader are never hidden.
  function cachedRead(cache, epochName, key, ttlSeconds, loader) {
    if (typeof loader !== 'function') throw new Error('The loader must be a function.');
    let epoch = null;
    try {
      epoch = cache.getEpoch(epochName);
      const raw = cache.get(key);
      if (raw !== null) {
        const hit = parseEntry(raw);
        if (hit !== null && hit.e === epoch) return hit.v;
      }
    } catch (e) {
      epoch = null;
    }
    const value = loader();
    if (value === undefined || typeof value === 'function') throw new Error('The loader must return a value JSON can carry.');
    if (epoch !== null) {
      try {
        cache.put(key, JSON.stringify({ e: epoch, v: value }), ttlSeconds);
      } catch (e) {
        // a cache that cannot be written is the same as no cache
      }
    }
    return value;
  }

  function parseEntry(raw) {
    try {
      const o = JSON.parse(raw);
      return o !== null && typeof o === 'object' && typeof o.e === 'number' && 'v' in o ? o : null;
    } catch (e) {
      return null;
    }
  }

  // Apps Script quota wording (from Google's documentation; still [VERIFY] in the dev project). A message is never passed on.
  const QUOTA_TEXT = /^(Exception: )?(Service invoked too many times|Service using too much computer time|Limit Exceeded)/i;

  // For a catch block around a platform call: a quota error becomes QUOTA, an AppError is kept, anything else becomes SERVER.
  function mapPlatformError(thrown) {
    if (thrown instanceof Errors.AppError) return thrown;
    if (thrown instanceof Error && typeof thrown.message === 'string' && QUOTA_TEXT.test(thrown.message)) return Errors.quota();
    return Errors.fromThrown(thrown);
  }

  return Object.freeze({ withLock: withLock, cachedRead: cachedRead, mapPlatformError: mapPlatformError });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PortHelpers;
