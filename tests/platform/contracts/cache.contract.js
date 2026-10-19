'use strict';
// Port contract: Cache (ARCHITECTURE §12). Values are text. Eviction is normal: get() may return null at any time.
// The epoch counters are durable: they never go backwards and eviction does not reset them. make() returns { port, evictAll }.
const test = require('node:test');
const assert = require('node:assert/strict');
const Ports = require('../../../src/platform/ports');

module.exports = function cacheContract(label, make) {
  test(`${label} cache: put then get returns the text; an unknown key is null`, () => {
    const { port } = make();
    assert.equal(port.get('k'), null);
    assert.equal(port.put('k', 'v', 60), true);
    assert.equal(port.get('k'), 'v');
  });
  test(`${label} cache: remove deletes, and removing an unknown key is harmless`, () => {
    const { port } = make();
    port.put('k', 'v', 60);
    port.remove('k');
    assert.equal(port.get('k'), null);
    port.remove('nope');
  });
  test(`${label} cache: only text is stored; a bad key or ttl is a programming error`, () => {
    const { port } = make();
    for (const v of [5, null, undefined, {}, ['x']]) assert.throws(() => port.put('k', v, 60), /value/i);
    for (const k of ['', 5, null, 'x'.repeat(Ports.LIMITS.CACHE_MAX_KEY + 1)]) assert.throws(() => port.put(k, 'v', 60), /key/i);
    for (const ttl of [0, -1, 1.5, '60', null, undefined]) assert.throws(() => port.put('k', 'v', ttl), /ttl/i);
  });
  test(`${label} cache: a value over the size limit is not cached and put says false`, () => {
    const { port } = make();
    assert.equal(port.put('big', 'x'.repeat(Ports.LIMITS.CACHE_MAX_VALUE_BYTES + 1), 60), false);
    assert.equal(port.get('big'), null);
    assert.equal(port.put('edge', 'x'.repeat(Ports.LIMITS.CACHE_MAX_VALUE_BYTES), 60), true);
  });
  test(`${label} cache: a ttl above the maximum is accepted and shortened`, () => {
    const { port } = make();
    assert.equal(port.put('k', 'v', Ports.LIMITS.CACHE_MAX_TTL_SECONDS * 10), true);
  });
  test(`${label} cache: eviction empties the values and the caller reads again`, () => {
    const { port, evictAll } = make();
    port.put('k', 'v', 60);
    evictAll();
    assert.equal(port.get('k'), null);
  });
  test(`${label} cache: epochs start at 0, go up by 1 on each bump, are per name, and survive eviction`, () => {
    const { port, evictAll } = make();
    assert.equal(port.getEpoch('settings'), 0);
    assert.equal(port.bumpEpoch('settings'), 1);
    assert.equal(port.bumpEpoch('settings'), 2);
    assert.equal(port.getEpoch('settings'), 2);
    assert.equal(port.getEpoch('perm'), 0);
    evictAll();
    assert.equal(port.getEpoch('settings'), 2);
    assert.equal(port.bumpEpoch('settings'), 3);
  });
  test(`${label} cache: an epoch name must be non-empty text`, () => {
    const { port } = make();
    for (const bad of ['', 5, null, undefined]) {
      assert.throws(() => port.getEpoch(bad), /epoch/i);
      assert.throws(() => port.bumpEpoch(bad), /epoch/i);
    }
  });
  test(`${label} cache: the port offers get, put, remove, getEpoch and bumpEpoch only`, () => {
    assert.deepEqual(Object.keys(make().port).sort(), ['bumpEpoch', 'get', 'getEpoch', 'put', 'remove']);
  });
};
