'use strict';
// In-memory epoch store: the same read/bump surface as Env.epochStore(), over a Map. Records every key it touches.
function create() {
  const data = new Map();
  const touched = [];
  function key(name) {
    if (typeof name !== 'string' || !/^[A-Za-z0-9_]{1,40}$/.test(name)) throw new Error('Invalid epoch name.');
    const k = 'EPOCH_' + name;
    touched.push(k);
    return k;
  }
  return {
    store: {
      read: (name) => data.get(key(name)) || 0,
      bump: (name) => {
        const k = key(name);
        const next = (data.get(k) || 0) + 1;
        data.set(k, next);
        return next;
      },
    },
    touched: touched,
    exactNames: true,
  };
}

module.exports = { create };
