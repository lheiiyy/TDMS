'use strict';
// withLock and cachedRead (slice 1-003). Both take the port as an argument and never name a platform global.
const test = require('node:test');
const assert = require('node:assert/strict');

global.Envelope = require('../../src/core/envelope');
global.Errors = require('../../src/core/errors');
const H = require('../../src/core/portHelpers');
const lockFake = require('../fakes/lock');
const cacheFake = require('../fakes/cache');

test('withLock: runs the function inside the lock and returns its result, then releases', () => {
  const { port, other } = lockFake.create();
  let inside = null;
  const r = H.withLock(port, 100, () => {
    inside = other.tryAcquire(0);
    return 42;
  });
  assert.equal(r, 42);
  assert.equal(inside, false, 'the lock was held during the function');
  assert.equal(other.tryAcquire(0), true, 'and is free afterwards');
});

test('withLock: a timeout is a BUSY AppError with retry_after, and the function never runs', () => {
  const { port, other } = lockFake.create();
  other.tryAcquire(0);
  let ran = false;
  assert.throws(() => H.withLock(port, 50, () => { ran = true; }), (e) => e instanceof Errors.AppError && e.code === 'BUSY' && e.details.retry_after === 2);
  assert.equal(ran, false);
  assert.throws(() => H.withLock(port, 50, () => {}, { retryAfter: 5 }), (e) => e.details.retry_after === 5);
});

test('withLock: the lock is released when the function throws, and the error is passed on unchanged', () => {
  const { port, other } = lockFake.create();
  const boom = new Error('boom');
  assert.throws(() => H.withLock(port, 0, () => { throw boom; }), (e) => e === boom);
  assert.equal(other.tryAcquire(0), true);
});

test('withLock: a failing release does not hide the result or the original error', () => {
  const port = { tryAcquire: () => true, release: () => { throw new Error('release failed'); } };
  assert.equal(H.withLock(port, 0, () => 'ok'), 'ok');
  const boom = new Error('boom');
  assert.throws(() => H.withLock(port, 0, () => { throw boom; }), (e) => e === boom);
});

test('withLock: bad arguments are programming errors', () => {
  const { port } = lockFake.create();
  assert.throws(() => H.withLock(null, 0, () => {}), /lock/i);
  assert.throws(() => H.withLock(port, 0, 'x'), /function/i);
});

test('cachedRead: the first read loads and stores, the second is served from the cache', () => {
  const { port } = cacheFake.create();
  let loads = 0;
  const load = () => { loads += 1; return { a: [1, 2], b: 'x' }; };
  assert.deepEqual(H.cachedRead(port, 'ref', 'ref:brands', 60, load), { a: [1, 2], b: 'x' });
  assert.deepEqual(H.cachedRead(port, 'ref', 'ref:brands', 60, load), { a: [1, 2], b: 'x' });
  assert.equal(loads, 1);
});

test('cachedRead: a bump of the epoch makes the stored entry stale, and the next read rebuilds', () => {
  const { port } = cacheFake.create();
  let n = 0;
  const load = () => ({ n: ++n });
  assert.deepEqual(H.cachedRead(port, 'ref', 'ref:t', 60, load), { n: 1 });
  port.bumpEpoch('ref');
  assert.deepEqual(H.cachedRead(port, 'ref', 'ref:t', 60, load), { n: 2 });
  assert.deepEqual(H.cachedRead(port, 'ref', 'ref:t', 60, load), { n: 2 });
});

test('cachedRead: an epoch bumped while the loader runs leaves an entry that the next read rejects', () => {
  const { port } = cacheFake.create();
  let n = 0;
  const load = () => {
    port.bumpEpoch('ref');
    return { n: ++n };
  };
  H.cachedRead(port, 'ref', 'ref:t', 60, load);
  assert.deepEqual(H.cachedRead(port, 'ref', 'ref:t', 60, () => ({ n: 99 })), { n: 99 });
});

test('cachedRead: eviction is normal, the loader runs again', () => {
  const { port, evictAll } = cacheFake.create();
  let n = 0;
  const load = () => ({ n: ++n });
  H.cachedRead(port, 'ref', 'k', 60, load);
  evictAll();
  assert.deepEqual(H.cachedRead(port, 'ref', 'k', 60, load), { n: 2 });
});

test('cachedRead: a value too big to cache is still returned, and a damaged entry is rebuilt', () => {
  const { port } = cacheFake.create();
  const big = { s: 'x'.repeat(200000) };
  assert.deepEqual(H.cachedRead(port, 'ref', 'big', 60, () => big), big);
  assert.equal(port.get('big'), null);
  port.put('bad', 'not json {', 60);
  assert.deepEqual(H.cachedRead(port, 'ref', 'bad', 60, () => ({ ok: 1 })), { ok: 1 });
  port.put('shape', JSON.stringify({ nothing: true }), 60);
  assert.deepEqual(H.cachedRead(port, 'ref', 'shape', 60, () => ({ ok: 2 })), { ok: 2 });
});

test('cachedRead: if the cache itself fails, the loader result is returned uncached; a loader error is not hidden', () => {
  const broken = { get: () => { throw new Error('cache down'); }, put: () => { throw new Error('cache down'); }, getEpoch: () => { throw new Error('cache down'); }, bumpEpoch: () => 1, remove: () => {} };
  assert.deepEqual(H.cachedRead(broken, 'ref', 'k', 60, () => ({ v: 1 })), { v: 1 });
  const { port } = cacheFake.create();
  const boom = new Error('loader failed');
  assert.throws(() => H.cachedRead(port, 'ref', 'k', 60, () => { throw boom; }), (e) => e === boom);
});

test('cachedRead: the loader must return something JSON can carry (not undefined, not a function)', () => {
  const { port } = cacheFake.create();
  assert.throws(() => H.cachedRead(port, 'ref', 'k', 60, () => undefined), /loader/i);
  assert.throws(() => H.cachedRead(port, 'ref', 'k', 60, 'x'), /loader/i);
  assert.equal(H.cachedRead(port, 'ref', 'nul', 60, () => null), null);
});

test('cachedRead: two different keys under one epoch name do not mix', () => {
  const { port } = cacheFake.create();
  assert.deepEqual(H.cachedRead(port, 'ref', 'a', 60, () => 'A'), 'A');
  assert.deepEqual(H.cachedRead(port, 'ref', 'b', 60, () => 'B'), 'B');
  assert.deepEqual(H.cachedRead(port, 'ref', 'a', 60, () => 'X'), 'A');
});

test('mapPlatformError: an Apps Script quota message becomes QUOTA, an AppError is kept, anything else is SERVER', () => {
  // The quota wording is from Google's documentation and is still [VERIFY] in the dev project.
  for (const text of [
    'Service invoked too many times for one day: properties.',
    'Exception: Service invoked too many times in a short time: cache. Try Utilities.sleep(1000) between calls.',
    'Service using too much computer time for one day',
    'Limit Exceeded: Email Total Recipients.',
  ]) {
    const e = H.mapPlatformError(new Error(text));
    assert.equal(e instanceof Errors.AppError, true);
    assert.equal(e.code, 'QUOTA', text);
    assert.doesNotMatch(e.message, /properties|cache|Email|Utilities/);
  }
  const kept = Errors.forbidden();
  assert.equal(H.mapPlatformError(kept), kept);
  for (const other of [new Error('Cannot read properties of undefined'), new Error('Exceeded maximum execution time'), 'service invoked too many times', null, undefined, { message: 'Service invoked too many times' }]) {
    assert.equal(H.mapPlatformError(other).code, 'SERVER');
  }
});
