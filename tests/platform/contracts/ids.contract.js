'use strict';
// Port contract: Ids.
const test = require('node:test');
const assert = require('node:assert/strict');

module.exports = function idsContract(label, make) {
  test(`${label} ids: uuid() is a lower-case version 4 UUID`, () => {
    const { port } = make();
    assert.match(port.uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  test(`${label} ids: uuid() never repeats`, () => {
    const { port } = make();
    const seen = new Set();
    for (let i = 0; i < 500; i++) seen.add(port.uuid());
    assert.equal(seen.size, 500);
  });
  test(`${label} ids: the port offers uuid only`, () => {
    assert.deepEqual(Object.keys(make().port), ['uuid']);
  });
};
