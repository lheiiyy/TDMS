'use strict';
// Slice 1-004: the Apps Script adapters for Lock and Cache, run against stand-ins for LockService and CacheService, with the same
// portable contracts as the fakes. The real services are checked in the dev project by the contract runner (tools/build-contract-runner.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { register } = require('./contract-runner');
const Ports = require('../../src/platform/ports');
const Lock = require('../../src/platform/lock');
const Cache = require('../../src/platform/cache');
const epochFake = require('../fakes/epochstore');

// ---- Lock ----
function lockService() {
  const state = { held: false, calls: [] };
  return {
    state: state,
    getScriptLock() {
      let mine = false;
      return {
        tryLock(ms) {
          state.calls.push(['tryLock', ms]);
          if (state.held) return false;
          state.held = true;
          mine = true;
          return true;
        },
        releaseLock() {
          state.calls.push(['releaseLock']);
          if (mine) {
            state.held = false;
            mine = false;
          }
        },
      };
    },
  };
}

register('lock adapter', require('./contracts/lock.contract'), () => {
  const svc = lockService();
  return { port: Lock.create(svc), other: Lock.create(svc) };
});

test('lock adapter: it asks the service for the script lock and passes the wait time through', () => {
  const svc = lockService();
  const lock = Lock.create(svc);
  assert.equal(lock.tryAcquire(1500), true);
  assert.deepEqual(svc.state.calls, [['tryLock', 1500]]);
});

test('lock adapter: release asks the service only when this execution holds the lock', () => {
  const svc = lockService();
  const lock = Lock.create(svc);
  lock.release();
  assert.deepEqual(svc.state.calls, []);
  lock.tryAcquire(0);
  lock.release();
  lock.release();
  assert.deepEqual(svc.state.calls, [['tryLock', 0], ['releaseLock']]);
});

test('lock adapter: a lock that was not obtained is not marked as held', () => {
  const svc = lockService();
  const a = Lock.create(svc);
  const b = Lock.create(svc);
  a.tryAcquire(0);
  assert.equal(b.tryAcquire(0), false);
  b.release();
  assert.deepEqual(svc.state.calls.filter((c) => c[0] === 'releaseLock'), [], 'b never held it, so b does not release');
  assert.equal(svc.state.held, true);
});

test('lock adapter: nothing is read from the service at file load, only when create() is called', () => {
  assert.equal(typeof Lock.create, 'function');
  assert.deepEqual(Object.keys(Lock), ['create']);
});

// ---- Cache ----
function scriptCache() {
  const data = new Map();
  const calls = [];
  return {
    data: data,
    calls: calls,
    get: (k) => (data.has(k) ? data.get(k).value : null),
    put(k, v, ttl) {
      if (Buffer.byteLength(v, 'utf8') > Ports.LIMITS.CACHE_MAX_VALUE_BYTES) throw new Error('Argument too large: value');
      if (ttl > Ports.LIMITS.CACHE_MAX_TTL_SECONDS) throw new Error('ttl too long');
      calls.push(['put', k, ttl]);
      data.set(k, { value: v, ttl: ttl });
    },
    remove: (k) => { data.delete(k); },
  };
}

register('cache adapter', require('./contracts/cache.contract'), () => {
  const sc = scriptCache();
  const epochs = epochFake.create();
  return { port: Cache.create(epochs.store, sc), evictAll: () => sc.data.clear() };
});

test('cache adapter: a ttl above the platform maximum is shortened to it before the service is called', () => {
  const sc = scriptCache();
  const c = Cache.create(epochFake.create().store, sc);
  assert.equal(c.put('k', 'v', 999999), true);
  assert.deepEqual(sc.calls, [['put', 'k', Ports.LIMITS.CACHE_MAX_TTL_SECONDS]]);
});

test('cache adapter: the size limit counts bytes, not characters, and the service is not called for a value that is too big', () => {
  const sc = scriptCache();
  const c = Cache.create(epochFake.create().store, sc);
  const wide = 'é'.repeat(60000); // 2 bytes each, 120000 bytes, 60000 characters
  assert.equal(c.put('wide', wide, 60), false);
  assert.equal(c.put('euro', '€'.repeat(34134), 60), false, '3 bytes each: 102402 bytes');
  assert.equal(c.put('ok', '€'.repeat(34133), 60), true, '102399 bytes');
  assert.equal(sc.calls.length, 1);
});

test('cache adapter: a value the service no longer has reads as null, and an undefined answer is also null', () => {
  const sc = scriptCache();
  const c = Cache.create(epochFake.create().store, sc);
  sc.get = () => undefined;
  assert.equal(c.get('k'), null);
});

test('cache adapter: epochs come from the epoch store, not from the cache (eviction cannot reset them)', () => {
  const sc = scriptCache();
  const epochs = epochFake.create();
  const c = Cache.create(epochs.store, sc);
  assert.equal(c.bumpEpoch('perm'), 1);
  sc.data.clear();
  assert.equal(c.getEpoch('perm'), 1);
  assert.equal(sc.calls.length, 0, 'the script cache is never used for epochs');
  assert.deepEqual(epochs.touched, ['EPOCH_perm', 'EPOCH_perm']);
});

test('cache adapter: an epoch store is required', () => {
  assert.throws(() => Cache.create(null, scriptCache()), /epoch store/i);
  assert.throws(() => Cache.create({ read: () => 0 }, scriptCache()), /epoch store/i);
});

// ---- Clock and Ids (existing adapters) against the same contracts, with stand-ins for Utilities and Session ----
const crypto = require('node:crypto');
global.Session = { getScriptTimeZone: () => 'Asia/Manila' };
global.Utilities = {
  formatDate: (d, tz, f) => {
    assert.equal(f, 'yyyy-MM-dd');
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  },
  getUuid: () => crypto.randomUUID(),
};
register('clock adapter', require('./contracts/clock.contract'), () => ({ port: require('../../src/platform/clock') }));
register('ids adapter', require('./contracts/ids.contract'), () => ({ port: require('../../src/platform/ids') }));
