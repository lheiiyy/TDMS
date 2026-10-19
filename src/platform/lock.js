'use strict';
// Lock adapter (ARC-16: LockService only here). Wraps the one script lock (ARCHITECTURE §14.2).
// create() gets the lock when it is called, never at file load (ARC-10). `lockService` is injectable for tests.
const Lock = (function () {
  function create(lockService) {
    const lock = (lockService || LockService).getScriptLock();
    let held = false;
    return {
      // true if this execution now holds the lock. Asking again while this execution already holds it is a programming error.
      tryAcquire(waitMs) {
        if (typeof waitMs !== 'number' || !Number.isInteger(waitMs) || waitMs < 0) throw new Error('The wait must be a whole number of milliseconds, 0 or more.');
        if (held) throw new Error('The lock is already held by this execution.');
        held = lock.tryLock(waitMs) === true;
        return held;
      },
      // Releases only a lock this execution holds; otherwise it does nothing.
      release() {
        if (!held) return;
        held = false;
        lock.releaseLock();
      },
    };
  }
  return Object.freeze({ create: create });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Lock;
