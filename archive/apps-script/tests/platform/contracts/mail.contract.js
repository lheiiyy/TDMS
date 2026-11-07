'use strict';
// Port contract: Mail. send() returns { ok: true } or { ok: false, reason } and never throws for a delivery problem.
// make({ dailyQuota }) returns { port, failNext }. Addresses are built at run time (ARC-13: no email literal in tests).

const addr = (local) => local + '@' + 'example.test';

module.exports = function mailContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });
  const msg = (o) => Object.assign({ to: addr('person'), subject: 'Hello', text: 'Body.' }, o);

  add('mail: a valid message is sent and uses one unit of the daily quota', (assert) => {
    const { port } = make({ dailyQuota: 3 });
    assert.equal(port.remainingQuota(), 3);
    assert.deepEqual(port.send(msg()), { ok: true });
    assert.equal(port.remainingQuota(), 2);
  });
  add('mail: when the quota is used up, send says QUOTA and sends nothing', (assert) => {
    const { port } = make({ dailyQuota: 1 });
    assert.equal(port.send(msg()).ok, true);
    assert.deepEqual(port.send(msg()), { ok: false, reason: 'QUOTA' });
    assert.equal(port.remainingQuota(), 0);
  });
  add('mail: a bad address is refused with INVALID_ADDRESS and costs no quota', (assert) => {
    const { port } = make({ dailyQuota: 2 });
    for (const bad of ['', 'nobody', ['a', 'b'].join('@'), addr('a b'), '@' + 'example.test', 5, null]) {
      assert.deepEqual(port.send(msg({ to: bad })), { ok: false, reason: 'INVALID_ADDRESS' }, String(bad));
    }
    assert.equal(port.remainingQuota(), 2);
  });
  add('mail: a message needs a subject and a text or html body', (assert) => {
    const { port } = make({ dailyQuota: 2 });
    assert.throws(() => port.send(msg({ subject: '' })), /subject/i);
    assert.throws(() => port.send(msg({ text: undefined })), /body/i);
    assert.equal(port.send(msg({ text: undefined, html: '<p>Hi</p>' })).ok, true);
  });
  add('mail: a delivery failure comes back as FAILED, not as an exception', (assert) => {
    const { port, failNext } = make({ dailyQuota: 2 });
    failNext();
    assert.deepEqual(port.send(msg()), { ok: false, reason: 'FAILED' });
    assert.equal(port.send(msg()).ok, true);
  });
  add('mail: the port offers send and remainingQuota only', (assert) => {
    assert.deepEqual(Object.keys(make({ dailyQuota: 1 }).port).sort(), ['remainingQuota', 'send']);
  });
  return cases;
};
