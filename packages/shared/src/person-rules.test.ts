// FS-34 T2: pure person rules (DATA-MODEL ENT-020 and ENT-021, D006, plan L2). Synthetic values only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aliasKey,
  canEndDate,
  checkAliasCreate,
  checkAliasEnd,
  checkDuplicateQuery,
  checkPersonCreate,
  checkPersonListQuery,
  checkPersonMerge,
  checkPersonTransition,
  checkPersonUpdate,
  isPossibleDuplicate,
  mergeRefusal,
  normaliseMobile,
  normaliseName,
  windowsOverlap,
} from './person-rules.js';

const base = {
  first_name: 'Test',
  last_name: 'Person 001',
  mobile: '09000000001',
  birth_date: null as string | null,
};

test('normaliseName trims, collapses spaces and folds case; accents stay', () => {
  assert.equal(normaliseName('  Test   PERSON  '), 'test person');
  assert.notEqual(normaliseName('Tést'), normaliseName('Test'));
});

test('normaliseMobile keeps digits and rewrites the 63 prefix of a 12-digit number to 09', () => {
  assert.equal(normaliseMobile('0900 000 0001'), '09000000001');
  assert.equal(normaliseMobile('+63 900 000 0001'), '09000000001');
  assert.equal(normaliseMobile('639000000001'), '09000000001');
  assert.equal(normaliseMobile('(0900) 000-0001'), '09000000001');
  assert.equal(normaliseMobile('12345'), null);
  assert.equal(normaliseMobile('abc'), null);
  assert.equal(normaliseMobile('1234567890123456'), null);
});

test('duplicate rule: same names and mobile is a hit; case, spacing, middle name and suffix do not matter', () => {
  assert.equal(
    isPossibleDuplicate(base, { ...base, first_name: ' TEST ', last_name: 'person  001' }),
    true,
  );
});

test('duplicate rule: same mobile alone, or same name alone, is not a hit', () => {
  assert.equal(isPossibleDuplicate(base, { ...base, first_name: 'Other' }), false);
  assert.equal(isPossibleDuplicate(base, { ...base, last_name: 'Other' }), false);
  assert.equal(isPossibleDuplicate(base, { ...base, mobile: '09000000002' }), false);
});

test('duplicate rule: birth date decides only when both sides have one', () => {
  const a = { ...base, birth_date: '2000-01-01' };
  assert.equal(isPossibleDuplicate(a, { ...base, birth_date: '2000-01-02' }), false);
  assert.equal(isPossibleDuplicate(a, { ...base, birth_date: '2000-01-01' }), true);
  assert.equal(isPossibleDuplicate(a, base), true);
  assert.equal(isPossibleDuplicate(base, a), true);
});

test('alias windows overlap on a shared day, and an open end reaches forward', () => {
  const w = (valid_from: string, valid_to: string | null) => ({ valid_from, valid_to });
  assert.equal(windowsOverlap(w('2026-01-01', '2026-01-31'), w('2026-01-31', null)), true);
  assert.equal(windowsOverlap(w('2026-01-01', '2026-01-31'), w('2026-02-01', null)), false);
  assert.equal(windowsOverlap(w('2026-03-01', null), w('2026-01-01', '2026-02-28')), false);
  assert.equal(windowsOverlap(w('2026-01-01', null), w('2026-05-01', null)), true);
});

test('an alias is end-dated once, and not before it starts', () => {
  assert.equal(canEndDate({ valid_from: '2026-01-10', valid_to: null }, '2026-01-10'), true);
  assert.equal(canEndDate({ valid_from: '2026-01-10', valid_to: null }, '2026-01-09'), false);
  assert.equal(
    canEndDate({ valid_from: '2026-01-10', valid_to: '2026-02-01' }, '2026-03-01'),
    false,
  );
});

test('aliasKey trims and upper-cases', () => {
  assert.equal(aliasKey(' temp-26-0001 '), 'TEMP-26-0001');
});

test('merge refusal: same person, or an inactive or merged-away side', () => {
  const a = { id: 'PER-000001', is_active: true, merged_into_id: null };
  const b = { id: 'PER-000002', is_active: true, merged_into_id: null };
  assert.equal(mergeRefusal(a, b), null);
  assert.equal(mergeRefusal(a, a), 'SAME');
  assert.equal(mergeRefusal({ ...a, is_active: false }, b), 'INACTIVE');
  assert.equal(
    mergeRefusal(a, { ...b, merged_into_id: 'PER-000009', is_active: false }),
    'INACTIVE',
  );
});

test('create: required fields, trimmed text, normalised mobile, blank middle name is none', () => {
  const r = checkPersonCreate({
    first_name: ' Test ',
    middle_name: '  ',
    last_name: 'Person 001',
    mobile: '+63 900 000 0001',
  });
  assert.equal(r.ok, true);
  if (r.ok)
    assert.deepEqual(r.value, {
      first_name: 'Test',
      middle_name: null,
      last_name: 'Person 001',
      suffix: null,
      mobile: '09000000001',
      birth_date: null,
      confirmNotDuplicate: false,
      reason: null,
    });
  const missing = checkPersonCreate({ first_name: 'Test' });
  assert.equal(missing.ok, false);
});

test('create: a bad mobile, an unknown field and an invalid date are refused without echoing the value', () => {
  for (const body of [
    { ...base, mobile: '12' },
    { ...base, extra: 1 },
    { ...base, birth_date: '2000-02-30' },
  ]) {
    const r = checkPersonCreate(body);
    assert.equal(r.ok, false);
    if (!r.ok) assert.doesNotMatch(JSON.stringify(r.fields), /Test|Person|0900|12/);
  }
});

test('create: confirm_not_duplicate needs a reason', () => {
  assert.equal(checkPersonCreate({ ...base, confirm_not_duplicate: true }).ok, false);
  const r = checkPersonCreate({ ...base, confirm_not_duplicate: true, reason: 'Different person' });
  assert.equal(r.ok && r.value.confirmNotDuplicate, true);
});

test('update: row_version and at least one field; mobile is normalised', () => {
  assert.equal(checkPersonUpdate({ row_version: 1 }).ok, false);
  assert.equal(checkPersonUpdate({ mobile: '09000000002' }).ok, false);
  const r = checkPersonUpdate({ row_version: 2, mobile: '0900 000 0002', suffix: null });
  assert.deepEqual(r.ok && r.value, { rowVersion: 2, mobile: '09000000002', suffix: null });
  assert.equal(checkPersonUpdate({ row_version: 1, first_name: null }).ok, false);
});

test('transition: a written reason is required', () => {
  assert.equal(checkPersonTransition({ row_version: 1 }).ok, false);
  assert.equal(checkPersonTransition({ row_version: 1, reason: '   ' }).ok, false);
  const r = checkPersonTransition({ row_version: 1, reason: ' Left ' });
  assert.deepEqual(r.ok && r.value, { rowVersion: 1, reason: 'Left' });
});

test('duplicate-check body', () => {
  const r = checkDuplicateQuery({ ...base, mobile: '+639000000001' });
  assert.deepEqual(r.ok && r.value, { ...base, mobile: '09000000001' });
  assert.equal(checkDuplicateQuery({ first_name: 'Test' }).ok, false);
});

test('alias create and end-date bodies', () => {
  const r = checkAliasCreate({ alias_type: 'TEMP', value: ' tmp-0001 ', valid_from: '2026-01-01' });
  assert.deepEqual(r.ok && r.value, {
    alias_type: 'TEMP',
    value: 'TMP-0001',
    valid_from: '2026-01-01',
    valid_to: null,
  });
  assert.equal(
    checkAliasCreate({ alias_type: 'OTHER', value: 'x', valid_from: '2026-01-01' }).ok,
    false,
  );
  assert.equal(
    checkAliasCreate({
      alias_type: 'HR_NO',
      value: '1',
      valid_from: '2026-02-01',
      valid_to: '2026-01-01',
    }).ok,
    false,
  );
  assert.deepEqual(checkAliasEnd({ valid_to: '2026-03-01' }), {
    ok: true,
    value: { valid_to: '2026-03-01' },
  });
  assert.equal(checkAliasEnd({}).ok, false);
});

test('list query: defaults, include_inactive, page_size and cursor limits', () => {
  assert.deepEqual(checkPersonListQuery({}), {
    ok: true,
    value: { includeInactive: false, pageSize: 50, after: null },
  });
  const r = checkPersonListQuery({
    include_inactive: 'true',
    page_size: '10',
    cursor: 'PER-000005',
  });
  assert.deepEqual(r.ok && r.value, { includeInactive: true, pageSize: 10, after: 'PER-000005' });
  for (const q of [
    { include_inactive: 'yes' },
    { page_size: '51' },
    { cursor: 'x' },
    { other: '1' },
  ])
    assert.equal(checkPersonListQuery(q).ok, false);
});

test('checkPersonMerge: a preview needs only into_id; a confirm needs reason and both row versions', () => {
  const p = checkPersonMerge({ into_id: 'PER-000002' });
  assert.deepEqual(p.ok && p.value, {
    intoId: 'PER-000002',
    confirm: false,
    reason: null,
    rowVersion: null,
    intoRowVersion: null,
  });
  assert.equal(checkPersonMerge({ into_id: 'x' }).ok, false);
  assert.equal(checkPersonMerge({ into_id: 'PER-000002', confirm: true }).ok, false);
  assert.equal(
    checkPersonMerge({ into_id: 'PER-000002', confirm: true, reason: 'Same', row_version: 1 }).ok,
    false,
  );
  const c = checkPersonMerge({
    into_id: 'PER-000002',
    confirm: true,
    reason: ' Same person ',
    row_version: 1,
    into_row_version: 3,
  });
  assert.deepEqual(c.ok && c.value, {
    intoId: 'PER-000002',
    confirm: true,
    reason: 'Same person',
    rowVersion: 1,
    intoRowVersion: 3,
  });
});
