// FS-10 acceptance 2: no backdating; "today" is an argument.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkAfterCurrent,
  checkGroupTotal,
  checkNotBackdated,
  parseWorkingWeekdays,
  workingWeekdaysRule,
  WORKING_WEEKDAYS_DEFAULT,
} from './settings-rules.js';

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

// FS-10 acceptance 3: a total-100 group is checked as one whole.
test('a group totalling 100 is accepted', () => {
  assert.deepEqual(checkGroupTotal({ a: '40', b: '35', c: '25' }), []);
  assert.deepEqual(checkGroupTotal({ a: '100' }), []);
  assert.deepEqual(checkGroupTotal({ a: '100', b: '0' }), []);
});

test('a group totalling 99 or 101 is refused as GROUP_TOTAL', () => {
  for (const g of [
    { a: '40', b: '35', c: '24' },
    { a: '40', b: '35', c: '26' },
  ])
    assert.deepEqual(
      checkGroupTotal(g).map((p) => p.code),
      ['GROUP_TOTAL'],
    );
});

test('a non-whole, negative, blank or non-text value is refused as NOT_WHOLE_NUMBER', () => {
  for (const bad of ['33.5', '-10', '', ' 50', '1e2', '101', 50, null])
    assert.equal(checkGroupTotal({ a: bad, b: '50' })[0]?.code, 'NOT_WHOLE_NUMBER', String(bad));
});

test('an empty group is refused as EMPTY', () => {
  assert.deepEqual(
    checkGroupTotal({}).map((p) => p.code),
    ['EMPTY'],
  );
});

// FS-11 acceptance 5: CFG-108 working weekdays, 1 to 7 entries, each 1 to 7, no repeats.
test('the documented CFG-108 default and other valid lists are accepted', () => {
  assert.equal(WORKING_WEEKDAYS_DEFAULT, '[1,2,3,4,5]');
  for (const ok of [WORKING_WEEKDAYS_DEFAULT, '[1]', '[7,1]', '[1,2,3,4,5,6]', '[1,2,3,4,5,6,7]'])
    assert.deepEqual(workingWeekdaysRule(ok), [], ok);
  assert.deepEqual(parseWorkingWeekdays('[1, 2, 3, 4, 5, 6]'), [1, 2, 3, 4, 5, 6]);
});

test('a list with 0 or 8 entries is refused as LENGTH', () => {
  assert.deepEqual(
    workingWeekdaysRule('[]').map((p) => p.code),
    ['LENGTH'],
  );
  assert.deepEqual(
    workingWeekdaysRule('[1,2,3,4,5,6,7,1]').map((p) => p.code),
    ['LENGTH'],
  );
});

test('a weekday of 0 or 8, a fraction or a text entry is refused as RANGE', () => {
  for (const bad of ['[0]', '[8]', '[1,2,8]', '[1.5]', '["1"]', '[null]', '[-1]'])
    assert.ok(
      workingWeekdaysRule(bad).some((p) => p.code === 'RANGE'),
      bad,
    );
});

test('a repeated weekday is refused as REPEATED', () => {
  assert.deepEqual(
    workingWeekdaysRule('[1,2,2]').map((p) => p.code),
    ['REPEATED'],
  );
});

test('a value that is not the JSON text of a list is refused as FORMAT', () => {
  for (const bad of ['1,2,3,4,5', '', '{"a":1}', '5', 'null', undefined, null, 12345, [1, 2, 3]])
    assert.deepEqual(
      workingWeekdaysRule(bad).map((p) => p.code),
      ['FORMAT'],
    );
});

test('parseWorkingWeekdays gives null for an invalid value, never a guess', () => {
  for (const bad of ['[]', '[0]', '[1,1]', '1,2,3,4,5', undefined])
    assert.equal(parseWorkingWeekdays(bad), null);
});
