'use strict';
// In-memory fake of the Ids port: a counter that gives valid, repeatable version 4 UUIDs.
function create() {
  let n = 0;
  return {
    port: {
      uuid: () => {
        n += 1;
        return '00000000-0000-4000-8000-' + n.toString(16).padStart(12, '0');
      },
    },
  };
}

module.exports = { create };
