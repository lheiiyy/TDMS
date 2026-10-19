'use strict';
// Port contract: Lock (the one script lock, ARCHITECTURE §14.2). make() returns { port, other } where `other` is a second
// execution sharing the same lock.
const test = require('node:test');
const assert = require('node:assert/strict');

module.exports = function lockContract(label, make) {
  test(`${label} lock: a free lock is acquired and can be acquired again after release`, () => {
    const { port } = make();
    assert.equal(port.tryAcquire(0), true);
    port.release();
    assert.equal(port.tryAcquire(0), true);
    port.release();
  });
  test(`${label} lock: while one execution holds it, another gets false, and gets it after the release`, () => {
    const { port, other } = make();
    assert.equal(port.tryAcquire(0), true);
    assert.equal(other.tryAcquire(0), false);
    port.release();
    assert.equal(other.tryAcquire(0), true);
    other.release();
  });
  test(`${label} lock: release without holding the lock is harmless`, () => {
    const { port, other } = make();
    port.release();
    assert.equal(other.tryAcquire(0), true);
    other.release();
  });
  test(`${label} lock: a wait time must be a whole number of milliseconds, 0 or more`, () => {
    const { port } = make();
    for (const bad of [-1, 1.5, '5', null, undefined, NaN]) assert.throws(() => port.tryAcquire(bad), /wait/i);
  });
  test(`${label} lock: the port offers tryAcquire and release only`, () => {
    assert.deepEqual(Object.keys(make().port).sort(), ['release', 'tryAcquire']);
  });
};
