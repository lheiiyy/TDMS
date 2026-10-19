'use strict';
// Port contract: Ids.

module.exports = function idsContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });
  add('ids: uuid() is a lower-case version 4 UUID', (assert) => {
    const { port } = make();
    assert.match(port.uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  add('ids: uuid() never repeats', (assert) => {
    const { port } = make();
    const seen = new Set();
    for (let i = 0; i < 500; i++) seen.add(port.uuid());
    assert.equal(seen.size, 500);
  });
  add('ids: the port offers uuid only', (assert) => {
    assert.deepEqual(Object.keys(make().port), ['uuid']);
  });
  return cases;
};
