'use strict';
// Slice 1-003: the port list, and every port contract run against its in-memory fake. Slice 1-004 runs the same contracts against
// the Apps Script adapters (owner-run, dev environment).
const test = require('node:test');
const assert = require('node:assert/strict');
const Ports = require('../../src/platform/ports');

const F = {
  clock: require('../fakes/clock'),
  ids: require('../fakes/ids'),
  lock: require('../fakes/lock'),
  cache: require('../fakes/cache'),
  props: require('../fakes/props'),
  mail: require('../fakes/mail'),
  http: require('../fakes/http'),
  fileStore: require('../fakes/filestore'),
  pdf: require('../fakes/pdf'),
  epochStore: require('../fakes/epochstore'),
};

const { register } = require('./contract-runner');

register('fake', require('./contracts/clock.contract'), () => F.clock.create());
register('fake', require('./contracts/ids.contract'), () => F.ids.create());
register('fake', require('./contracts/lock.contract'), () => F.lock.create());
register('fake', require('./contracts/cache.contract'), () => F.cache.create());
register('fake', require('./contracts/props.contract'), (values) => F.props.create(values));
register('fake', require('./contracts/mail.contract'), (opts) => F.mail.create(opts));
register('fake', require('./contracts/http.contract'), (opts) => F.http.create(opts));
register('fake', require('./contracts/filestore.contract'), () => F.fileStore.create());
register('fake', require('./contracts/pdf.contract'), () => F.pdf.create());
register('fake', require('./contracts/epochstore.contract'), () => F.epochStore.create());

test('ports: the list is the nine ports of ROADMAP 1-003 plus Ids, each a frozen list of method names', () => {
  assert.deepEqual(Object.keys(Ports.METHODS).sort(), ['cache', 'clock', 'fileStore', 'http', 'ids', 'lock', 'mail', 'pdf', 'props']);
  assert.equal(Object.isFrozen(Ports.METHODS), true);
  for (const m of Object.values(Ports.METHODS)) {
    assert.equal(Object.isFrozen(m), true);
    assert.ok(m.length > 0);
  }
});

test('ports: each fake offers exactly the methods of its port, no more (extras live on the fake, not on the port)', () => {
  const made = {
    clock: F.clock.create(), ids: F.ids.create(), lock: F.lock.create(), cache: F.cache.create(), props: F.props.create({}),
    mail: F.mail.create({ dailyQuota: 1 }), http: F.http.create({ allowHosts: [], routes: {} }), fileStore: F.fileStore.create(), pdf: F.pdf.create(),
  };
  for (const [name, methods] of Object.entries(Ports.METHODS)) {
    assert.deepEqual(Object.keys(made[name].port).sort(), [...methods].sort(), name);
    for (const m of methods) assert.equal(typeof made[name].port[m], 'function', name + '.' + m);
  }
});

test('ports: the limits are the platform values from ARCHITECTURE §12 (the 100 KB value size is still [VERIFY])', () => {
  assert.deepEqual(Ports.LIMITS, { CACHE_MAX_KEY: 250, CACHE_MAX_VALUE_BYTES: 102400, CACHE_MAX_TTL_SECONDS: 21600 });
  assert.equal(Object.isFrozen(Ports.LIMITS), true);
});

test('ports: no mail limit or other business rule is written into the port list or the fakes', () => {
  assert.equal('MAIL_DAILY_QUOTA' in Ports.LIMITS, false);
  assert.equal(F.mail.create().port.remainingQuota(), 100, 'the daily quota is a constructor option, default 100 (measured in S-06)');
  assert.equal(F.mail.create({ dailyQuota: 7 }).port.remainingQuota(), 7);
  assert.equal(F.mail.create({ dailyQuota: 0 }).port.remainingQuota(), 0);
  assert.throws(() => F.mail.create({ dailyQuota: -1 }), /quota/i);
  assert.throws(() => F.mail.create({ dailyQuota: 1.5 }), /quota/i);
});

test('fakes: the controls work (clock moves, cache expires, lock is shared, mail records)', () => {
  const clock = F.clock.create({ now: '2026-10-19T16:30:00.000Z', utcOffsetMinutes: 480 });
  assert.equal(clock.port.now(), '2026-10-19T16:30:00.000Z');
  assert.equal(clock.port.today(), '2026-10-20', 'today follows the organisation zone, not UTC');
  clock.advanceMs(3600000);
  assert.equal(clock.port.now(), '2026-10-19T17:30:00.000Z');

  const ids = F.ids.create();
  assert.equal(ids.port.uuid(), '00000000-0000-4000-8000-000000000001');
  assert.equal(ids.port.uuid(), '00000000-0000-4000-8000-000000000002');

  const cache = F.cache.create();
  cache.port.put('k', 'v', 10);
  cache.advanceSeconds(9);
  assert.equal(cache.port.get('k'), 'v');
  cache.advanceSeconds(1);
  assert.equal(cache.port.get('k'), null);

  const lock = F.lock.create();
  lock.port.tryAcquire(0);
  assert.equal(lock.other.tryAcquire(250), false);
  assert.deepEqual(lock.waits, [0, 250]);

  const mail = F.mail.create();
  mail.port.send({ to: 'a' + '@' + 'example.test', subject: 'S', text: 'T' });
  assert.equal(mail.sent.length, 1);
});
