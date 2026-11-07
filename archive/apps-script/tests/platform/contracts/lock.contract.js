'use strict';
// Port contract: Lock (the one script lock, ARCHITECTURE §14.2). make() returns { port, other }. `other` is a second execution sharing
// the same lock; it exists only in Node (the fake). In one Apps Script run there is no second execution, so those cases are skipped
// there (spike S-06 measured that a second execution cannot take the lock while one holds it).

module.exports = function lockContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });
  add('lock: a free lock is acquired and can be acquired again after release', (assert) => {
    const { port } = make();
    assert.equal(port.tryAcquire(0), true);
    port.release();
    assert.equal(port.tryAcquire(0), true);
    port.release();
  });
  add('lock: while one execution holds it, another gets false, and gets it after the release', (assert) => {
    const { port, other } = make();
    assert.equal(port.tryAcquire(0), true);
    assert.equal(other.tryAcquire(0), false);
    port.release();
    assert.equal(other.tryAcquire(0), true);
    other.release();
  }, ['other']);
  add('lock: release without holding the lock is harmless', (assert) => {
    const { port, other } = make();
    port.release();
    assert.equal(port.tryAcquire(0), true);
    port.release();
    if (other) {
      assert.equal(other.tryAcquire(0), true);
      other.release();
    }
  });
  add('lock: acquiring again while this execution already holds the lock is a programming error, and the lock stays held', (assert) => {
    const { port } = make();
    assert.equal(port.tryAcquire(0), true);
    assert.throws(() => port.tryAcquire(0), /already held/i);
    port.release();
    assert.equal(port.tryAcquire(0), true);
    port.release();
  });
  add('lock: a wait time must be a whole number of milliseconds, 0 or more', (assert) => {
    const { port } = make();
    for (const bad of [-1, 1.5, '5', null, undefined, NaN]) assert.throws(() => port.tryAcquire(bad), /wait/i);
  });
  add('lock: the port offers tryAcquire and release only', (assert) => {
    assert.deepEqual(Object.keys(make().port).sort(), ['release', 'tryAcquire']);
  });
  return cases;
};
