'use strict';
// Port contract: Props (Script Properties). Read only: values are set by hand by the owner. The real adapter is core/env (D076).
// make({ ENV: 'test', DB_ID: '...' }) returns { port }.
const test = require('node:test');
const assert = require('node:assert/strict');

module.exports = function propsContract(label, make) {
  test(`${label} props: get returns the text value, and null for a missing name`, () => {
    const { port } = make({ ENV: 'test', OTHER: 'x' });
    assert.equal(port.get('ENV'), 'test');
    assert.equal(port.get('MISSING'), null);
  });
  test(`${label} props: an empty value reads as null, never undefined`, () => {
    const { port } = make({ ENV: '' });
    assert.equal(port.get('ENV'), null);
    assert.equal(port.get('NOPE') === undefined, false);
  });
  test(`${label} props: keys lists the names, sorted`, () => {
    const { port } = make({ B: '1', A: '2' });
    assert.deepEqual(port.keys(), ['A', 'B']);
  });
  test(`${label} props: a name must be non-empty text`, () => {
    const { port } = make({});
    for (const bad of ['', 5, null, undefined]) assert.throws(() => port.get(bad), /name/i);
  });
  test(`${label} props: the port is read only (no set, put, remove or delete)`, () => {
    const { port } = make({});
    assert.deepEqual(Object.keys(port).sort(), ['get', 'keys']);
  });
};
