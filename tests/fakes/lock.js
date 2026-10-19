'use strict';
// In-memory fake of the Lock port: one shared script lock. create() returns { port, other, waits }:
// `port` and `other` are two executions of the same script that share the lock; `waits` records every wait time asked for.
// The fake never really waits: a lock held by the other execution answers false at once.
function create() {
  const state = { holder: null };
  const waits = [];
  function execution(name) {
    return {
      tryAcquire(waitMs) {
        if (!Number.isInteger(waitMs) || waitMs < 0) throw new Error('The wait must be a whole number of milliseconds, 0 or more.');
        waits.push(waitMs);
        if (state.holder === name) throw new Error('The lock is already held by this execution.');
        if (state.holder !== null) return false;
        state.holder = name;
        return true;
      },
      release() {
        if (state.holder === name) state.holder = null;
      },
    };
  }
  return { port: execution('a'), other: execution('b'), waits: waits };
}

module.exports = { create };
