'use strict';
// Port contract: Props (Script Properties). Read only: values are set by hand by the owner. The real adapter is core/env (D076).
// make({ ENV: 'test', DB_ID: '...' }) returns { port }.

module.exports = function propsContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });
  add('props: get returns the text value, and null for a missing name', (assert) => {
    const { port } = make({ ENV: 'test', OTHER: 'x' });
    assert.equal(port.get('ENV'), 'test');
    assert.equal(port.get('MISSING'), null);
  });
  add('props: an empty value reads as null, never undefined', (assert) => {
    const { port } = make({ ENV: '' });
    assert.equal(port.get('ENV'), null);
    assert.equal(port.get('NOPE') === undefined, false);
  });
  add('props: keys lists the names, sorted', (assert) => {
    const { port } = make({ B: '1', A: '2' });
    assert.deepEqual(port.keys(), ['A', 'B']);
  });
  add('props: a name must be non-empty text', (assert) => {
    const { port } = make({});
    for (const bad of ['', 5, null, undefined]) assert.throws(() => port.get(bad), /name/i);
  });
  add('props: the port is read only (no set, put, remove or delete)', (assert) => {
    const { port } = make({});
    assert.deepEqual(Object.keys(port).sort(), ['get', 'keys']);
  });
  return cases;
};
