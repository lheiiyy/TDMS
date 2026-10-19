'use strict';
// Script Properties (ARCHITECTURE §16.2). The only place PropertiesService may appear (ARC-04, D076).
// Values are read inside the functions, never at file load (ARC-10). `props` is injectable for tests.
//
// Three things live here:
//  - read(): the ENV and DB_ID reader used by the environment guard;
//  - propsPort(): the Props port, read only (get, keys);
//  - epochStore(): the durable counters behind the cache epochs (D077). It reads and writes ONLY keys that start with EPOCH_, holds whole
//    numbers from 0 and never lowers one. bump() must be called while holding the script lock (withLock), because it reads and then writes.
const Env = (function () {
  const EPOCH_PREFIX = 'EPOCH_';
  const EPOCH_NAME = /^[A-Za-z0-9_]{1,40}$/;
  const EPOCH_VALUE = /^(0|[1-9][0-9]{0,15})$/;

  function propsOf(props, needs) {
    const p = props || PropertiesService.getScriptProperties();
    for (const m of needs) if (!p || typeof p[m] !== 'function') throw new Error('A Script Properties object with ' + needs.join(' and ') + ' is required.');
    return p;
  }

  // Returns { env, dbId }; a missing property is undefined. dbId must never be returned to a client.
  function read(props) {
    const p = props || PropertiesService.getScriptProperties();
    return { env: p.getProperty('ENV') || undefined, dbId: p.getProperty('DB_ID') || undefined };
  }

  // The Props port: get(name) is text or null (an empty value is null); keys() is the sorted list of names. There is no write.
  function propsPort(props) {
    const p = propsOf(props, ['getProperty', 'getKeys']);
    return {
      get(name) {
        if (typeof name !== 'string' || name === '') throw new Error('Invalid property name.');
        const v = p.getProperty(name);
        return typeof v === 'string' && v !== '' ? v : null;
      },
      keys: () => p.getKeys().slice().sort(),
    };
  }

  function epochKey(name) {
    if (typeof name !== 'string' || !EPOCH_NAME.test(name)) throw new Error('Invalid epoch name.');
    return EPOCH_PREFIX + name;
  }

  function epochValue(raw) {
    if (raw === null || raw === undefined) return 0;
    if (typeof raw !== 'string' || !EPOCH_VALUE.test(raw)) throw new Error('Invalid epoch value in storage.');
    const n = Number(raw);
    if (!Number.isSafeInteger(n)) throw new Error('Invalid epoch value in storage.');
    return n;
  }

  // The epoch store: { read(name), bump(name) }. Only getProperty and setProperty are used, only on EPOCH_ keys.
  function epochStore(props) {
    const p = propsOf(props, ['getProperty', 'setProperty']);
    return {
      read: (name) => epochValue(p.getProperty(epochKey(name))),
      bump(name) {
        const key = epochKey(name);
        let next = epochValue(p.getProperty(key)) + 1;
        // Read again just before the write: if another execution raised it meanwhile, go above that value, never below.
        const again = epochValue(p.getProperty(key));
        if (again >= next) next = again + 1;
        if (!Number.isSafeInteger(next)) throw new Error('Invalid epoch value in storage.');
        p.setProperty(key, String(next));
        return next;
      },
    };
  }

  return Object.freeze({ read: read, propsPort: propsPort, epochStore: epochStore });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Env;
