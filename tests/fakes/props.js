'use strict';
// In-memory fake of the Props port (Script Properties, read only). create({ NAME: 'value' }) returns { port }.
// An empty value reads as null, like the real reader.
function create(values) {
  const data = Object.assign({}, values || {});
  function name(n) {
    if (typeof n !== 'string' || n === '') throw new Error('Invalid property name.');
    return n;
  }
  return {
    port: {
      get: (n) => {
        name(n);
        return Object.prototype.hasOwnProperty.call(data, n) && data[n] !== '' ? String(data[n]) : null;
      },
      keys: () => Object.keys(data).sort(),
    },
  };
}

module.exports = { create };
