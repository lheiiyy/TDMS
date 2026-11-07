'use strict';
// Port contract: Clock. Run against the fake now and against the Apps Script adapter in slice 1-004.

module.exports = function clockContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });
  const { DateRules } = deps;
  add('clock: now() is a strict ISO-8601 UTC timestamp', (assert) => {
    const { port } = make();
    assert.equal(DateRules.isValidTimestamp(port.now()), true);
  });
  add('clock: today() is a real yyyy-mm-dd date', (assert) => {
    const { port } = make();
    assert.equal(DateRules.isValidDate(port.today()), true);
  });
  add('clock: the port offers now and today only', (assert) => {
    const { port } = make();
    assert.deepEqual(Object.keys(port).sort(), ['now', 'today']);
  });
  return cases;
};
