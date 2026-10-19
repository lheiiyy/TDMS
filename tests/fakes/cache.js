'use strict';
// In-memory fake of the Cache port. create() returns { port, evictAll, advanceSeconds }.
// Values are text with a TTL (clamped to the platform maximum). Epoch counters are durable: eviction does not reset them.
const Ports = require('../../src/platform/ports');

function create() {
  const values = new Map();
  const epochs = new Map();
  let now = 0;

  function checkKey(key) {
    if (typeof key !== 'string' || key === '' || key.length > Ports.LIMITS.CACHE_MAX_KEY) throw new Error('Invalid cache key.');
  }
  function checkEpoch(name) {
    if (typeof name !== 'string' || name === '') throw new Error('Invalid epoch name.');
  }

  const port = {
    get(key) {
      checkKey(key);
      const e = values.get(key);
      if (!e) return null;
      if (e.expires <= now) {
        values.delete(key);
        return null;
      }
      return e.value;
    },
    put(key, value, ttlSeconds) {
      checkKey(key);
      if (typeof value !== 'string') throw new Error('The cache stores text values only.');
      if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1) throw new Error('Invalid ttl.');
      if (Buffer.byteLength(value, 'utf8') > Ports.LIMITS.CACHE_MAX_VALUE_BYTES) return false;
      values.set(key, { value: value, expires: now + Math.min(ttlSeconds, Ports.LIMITS.CACHE_MAX_TTL_SECONDS) * 1000 });
      return true;
    },
    remove(key) {
      checkKey(key);
      values.delete(key);
    },
    getEpoch(name) {
      checkEpoch(name);
      return epochs.get(name) || 0;
    },
    bumpEpoch(name) {
      checkEpoch(name);
      const next = (epochs.get(name) || 0) + 1;
      epochs.set(name, next);
      return next;
    },
  };
  return {
    port: port,
    evictAll: () => values.clear(),
    advanceSeconds: (s) => { now += s * 1000; },
  };
}

module.exports = { create };
