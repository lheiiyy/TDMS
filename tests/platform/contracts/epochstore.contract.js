'use strict';
// Port contract: epoch store, the durable counters behind the Cache epochs (D077). make() returns { store, touched }, where `touched`
// lists every storage key the store has read or written (so a test can prove it stays inside its own prefix). make() may also return
// `exactNames: true` when names reach the store unchanged.
// Epochs are whole numbers from 0, per name, and never go down.
module.exports = function epochStoreContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });

  add('epochstore: an unused name reads 0, and each bump adds exactly 1, per name', (assert) => {
    const { store } = make();
    assert.equal(store.read('settings'), 0);
    assert.equal(store.bump('settings'), 1);
    assert.equal(store.bump('settings'), 2);
    assert.equal(store.read('settings'), 2);
    assert.equal(store.read('perm'), 0);
    assert.equal(store.bump('perm'), 1);
    assert.equal(store.read('settings'), 2);
  });
  add('epochstore: a name is 1 to 40 letters, digits or underscores; anything else is refused', (assert) => {
    const { store } = make();
    for (const bad of ['', 'a b', 'a-b', 'a.b', '../x', 'EPOCH_x/../ENV', 'x'.repeat(41), 5, null, undefined, {}]) {
      assert.throws(() => store.read(bad), /epoch name/i);
      assert.throws(() => store.bump(bad), /epoch name/i);
    }
  });
  // The runner in Apps Script puts a prefix on every name, so the exact 40-character limit is checked only where names are used as given.
  add('epochstore: a name of exactly 40 characters is accepted', (assert) => {
    const { store } = make();
    assert.equal(store.read('x'.repeat(40)), 0);
  }, ['exactNames']);
  add('epochstore: it only ever touches keys that start with EPOCH_ (ENV, DB_ID and the rest are never read or written)', (assert) => {
    const { store, touched } = make();
    store.read('ENV');
    store.bump('DB_ID');
    store.bump('settings');
    store.read('settings');
    assert.ok(touched.length > 0);
    assert.ok(touched.every((k) => /^EPOCH_[A-Za-z0-9_]{1,40}$/.test(k)), 'touched: ' + touched.join(','));
  }, ['touched']);
  add('epochstore: the surface is read and bump only (no set, no reset, no lower)', (assert) => {
    const { store } = make();
    assert.deepEqual(Object.keys(store).sort(), ['bump', 'read']);
  });
  return cases;
};
