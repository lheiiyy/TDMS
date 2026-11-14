// FS-10 acceptance 2: no backdating; "today" is an argument.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAfterCurrent, checkNotBackdated } from './settings-rules.js';

test('a date before today is refused as BACKDATED', () => {
  assert.deepEqual(
    checkNotBackdated('2026-11-13', '2026-11-14').map((p) => p.code),
    ['BACKDATED'],
  );
});

test('today and a later date are accepted', () => {
  assert.deepEqual(checkNotBackdated('2026-11-14', '2026-11-14'), []);
  assert.deepEqual(checkNotBackdated('2027-01-01', '2026-11-14'), []);
});

test('a malformed or impossible date is refused as FORMAT', () => {
  for (const bad of ['14/11/2026', '2026-02-30', '', undefined, 20261114])
    assert.equal(checkNotBackdated(bad, '2026-11-14')[0]?.code, 'FORMAT');
});

test('a date earlier than or equal to the head is refused as NOT_AFTER_CURRENT', () => {
  assert.deepEqual(
    checkAfterCurrent('2026-11-20', '2026-12-01').map((p) => p.code),
    ['NOT_AFTER_CURRENT'],
  );
  assert.deepEqual(
    checkAfterCurrent('2026-12-01', '2026-12-01').map((p) => p.code),
    ['NOT_AFTER_CURRENT'],
  );
});

test('a date later than the head, or no head, is accepted', () => {
  assert.deepEqual(checkAfterCurrent('2026-12-02', '2026-12-01'), []);
  assert.deepEqual(checkAfterCurrent('2026-12-02', null), []);
  assert.deepEqual(checkAfterCurrent('2026-12-02', undefined), []);
});
