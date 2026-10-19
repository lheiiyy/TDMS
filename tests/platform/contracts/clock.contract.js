'use strict';
// Port contract: Clock. Run against the fake now and against the Apps Script adapter in slice 1-004.
const test = require('node:test');
const assert = require('node:assert/strict');
const DateRules = require('../../../src/rules/dates');

module.exports = function clockContract(label, make) {
  test(`${label} clock: now() is a strict ISO-8601 UTC timestamp`, () => {
    const { port } = make();
    assert.equal(DateRules.isValidTimestamp(port.now()), true);
  });
  test(`${label} clock: today() is a real yyyy-mm-dd date`, () => {
    const { port } = make();
    assert.equal(DateRules.isValidDate(port.today()), true);
  });
  test(`${label} clock: the port offers now and today only`, () => {
    const { port } = make();
    assert.deepEqual(Object.keys(port).sort(), ['now', 'today']);
  });
};
