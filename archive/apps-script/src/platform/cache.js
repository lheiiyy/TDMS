'use strict';
// Cache adapter (ARC-16: CacheService only here). Wraps the script cache (ARCHITECTURE §12). Values are text. The cache can forget
// anything at any time, so epochs do NOT live here: they come from an epoch store (D077), which keeps them durable.
// create(epochStore) gets the cache when it is called, never at file load (ARC-10). `scriptCache` is injectable for tests.
// The epoch store is { read(name), bump(name) }; bump must be called while holding the script lock (see core/portHelpers withLock).
const Cache = (function () {
  const MAX_KEY = 250;
  const MAX_VALUE_BYTES = 102400; // 100 KB; still [VERIFY] in the dev project
  const MAX_TTL_SECONDS = 21600; // 6 hours

  function utf8Length(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) {
        n += 4;
        i += 1;
      } else n += 3;
    }
    return n;
  }

  function checkKey(key) {
    if (typeof key !== 'string' || key === '' || key.length > MAX_KEY) throw new Error('Invalid cache key.');
  }

  function checkEpochName(name) {
    if (typeof name !== 'string' || name === '') throw new Error('Invalid epoch name.');
  }

  function create(epochStore, scriptCache) {
    if (!epochStore || typeof epochStore.read !== 'function' || typeof epochStore.bump !== 'function') throw new Error('An epoch store is required.');
    const cache = scriptCache || CacheService.getScriptCache();
    return {
      get(key) {
        checkKey(key);
        const v = cache.get(key);
        return typeof v === 'string' ? v : null;
      },
      // false when the value is too big to cache (the caller then reads from the sheet); a ttl above the maximum is shortened.
      put(key, value, ttlSeconds) {
        checkKey(key);
        if (typeof value !== 'string') throw new Error('The cache stores text values only.');
        if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1) throw new Error('Invalid ttl.');
        if (utf8Length(value) > MAX_VALUE_BYTES) return false;
        cache.put(key, value, Math.min(ttlSeconds, MAX_TTL_SECONDS));
        return true;
      },
      remove(key) {
        checkKey(key);
        cache.remove(key);
      },
      getEpoch(name) {
        checkEpochName(name);
        return epochStore.read(name);
      },
      bumpEpoch(name) {
        checkEpochName(name);
        return epochStore.bump(name);
      },
    };
  }

  return Object.freeze({ create: create });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Cache;
