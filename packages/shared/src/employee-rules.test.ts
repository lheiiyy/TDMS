// FS-35 T2: pure employee rules (DATA-MODEL ENT-022 and ENT-023, plan L2). Synthetic values only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignmentRefusal,
  canEndDate,
  canTransition,
  checkAssignmentCreate,
  checkAssignmentEnd,
  checkEmployeeCreate,
  checkEmployeeListQuery,
  checkEmployeeTransition,
  checkEmployeeUpdate,
  dayBefore,
  isHrNumber,
} from './employee-rules.js';

const base = {
  person_id: 'PER-000001',
  hr_employee_no: 'TEST-0001',
  location_id: 'LOC-0001',
  position_id: 'POS-0001',
};

test('HR number is text: "9E-26", "TEST-0001" and a 12-digit value are accepted unchanged', () => {
  for (const v of ['9E-26', 'TEST-0001', '000000000001', '0012', '1e5', '+12']) {
    assert.equal(isHrNumber(v), true, v);
    const r = checkEmployeeCreate({ ...base, hr_employee_no: v });
    assert.ok(r.ok);
    assert.equal(r.value.hr_employee_no, v);
  }
});

test('HR number refuses blank, white space, control characters, over 20 characters and non-text', () => {
  for (const v of [
    '',
    ' ',
    ' A1',
    'A1 ',
    'A 1',
    'A\t1',
    'A\u00001',
    'A\u00851',
    'A\u009f1',
    'A'.repeat(21),
    12,
    null,
  ]) {
    assert.equal(isHrNumber(v), false, String(v));
    assert.equal(checkEmployeeCreate({ ...base, hr_employee_no: v }).ok, false, String(v));
  }
  assert.equal(isHrNumber('A'.repeat(20)), true);
});

test('create needs person, HR number, location and position; optional fields default to null', () => {
  const r = checkEmployeeCreate(base);
  assert.ok(r.ok);
  assert.equal(r.value.employment_type, null);
  assert.equal(r.value.date_hired, null);
  for (const k of Object.keys(base)) {
    const rest: Record<string, string> = { ...base };
    delete rest[k];
    assert.equal(checkEmployeeCreate(rest).ok, false, k);
  }
  assert.equal(checkEmployeeCreate({ ...base, person_id: 'PER-1' }).ok, false);
  assert.equal(checkEmployeeCreate({ ...base, extra: 1 }).ok, false);
});

test('create keeps the date order: regularization and separation not before hire', () => {
  assert.equal(
    checkEmployeeCreate({ ...base, date_hired: '2026-01-10', regularization_date: '2026-01-09' })
      .ok,
    false,
  );
  assert.equal(
    checkEmployeeCreate({ ...base, date_hired: '2026-01-10', date_separated: '2026-01-09' }).ok,
    false,
  );
  assert.ok(
    checkEmployeeCreate({ ...base, date_hired: '2026-01-10', regularization_date: '2026-07-10' })
      .ok,
  );
});

test('update needs row_version and one field; location and position are refused', () => {
  assert.equal(checkEmployeeUpdate({ row_version: 1 }).ok, false);
  assert.equal(checkEmployeeUpdate({ hr_employee_no: '9E-26' }).ok, false);
  assert.equal(checkEmployeeUpdate({ row_version: 1, location_id: 'LOC-0001' }).ok, false);
  const r = checkEmployeeUpdate({ row_version: 2, hr_employee_no: '9E-26', agency_name: '' });
  assert.ok(r.ok);
  assert.deepEqual(r.value, { rowVersion: 2, hr_employee_no: '9E-26', agency_name: null });
  assert.equal(checkEmployeeUpdate({ row_version: 1, hr_employee_no: null }).ok, false);
});

test('transition needs row_version and a written reason', () => {
  assert.equal(checkEmployeeTransition({ row_version: 1 }).ok, false);
  assert.equal(checkEmployeeTransition({ row_version: 1, reason: '  ' }).ok, false);
  const r = checkEmployeeTransition({ row_version: 1, reason: ' Synthetic test ' });
  assert.ok(r.ok);
  assert.equal(r.value.reason, 'Synthetic test');
  assert.equal(canTransition('active', 'deactivated'), true);
  assert.equal(canTransition('active', 'active'), false);
});

test('dayBefore crosses month and year ends', () => {
  assert.equal(dayBefore('2026-03-01'), '2026-02-28');
  assert.equal(dayBefore('2026-01-01'), '2025-12-31');
  assert.equal(dayBefore('2028-03-01'), '2028-02-29');
});

test('assignmentRefusal: not in the future, strictly after every earlier window', () => {
  const open = [{ effective_from: '2026-01-01', effective_to: null }];
  assert.equal(assignmentRefusal(open, '2026-02-01', '2026-12-20'), null);
  assert.equal(assignmentRefusal(open, '2026-12-21', '2026-12-20'), 'FUTURE');
  assert.equal(assignmentRefusal(open, '2026-01-01', '2026-12-20'), 'NOT_AFTER_LATEST');
  assert.equal(assignmentRefusal(open, '2025-12-31', '2026-12-20'), 'NOT_AFTER_LATEST');
  const closed = [
    { effective_from: '2026-01-01', effective_to: '2026-03-31' },
    { effective_from: '2026-04-01', effective_to: null },
  ];
  assert.equal(assignmentRefusal(closed, '2026-04-02', '2026-12-20'), null);
  assert.equal(assignmentRefusal(closed, '2026-03-15', '2026-12-20'), 'NOT_AFTER_LATEST');
  assert.equal(assignmentRefusal([], '2026-04-02', '2026-12-20'), null);
  const onlyClosed = [{ effective_from: '2026-01-01', effective_to: '2026-03-31' }];
  assert.equal(assignmentRefusal(onlyClosed, '2026-03-31', '2026-12-20'), 'NOT_AFTER_LATEST');
  assert.equal(assignmentRefusal(onlyClosed, '2026-04-01', '2026-12-20'), null);
});

test('canEndDate: once, not before the start, not in the future', () => {
  const open = { effective_from: '2026-01-01', effective_to: null };
  assert.equal(canEndDate(open, '2026-06-01', '2026-12-20'), true);
  assert.equal(canEndDate(open, '2026-01-01', '2026-12-20'), true);
  assert.equal(canEndDate(open, '2025-12-31', '2026-12-20'), false);
  assert.equal(canEndDate(open, '2026-12-21', '2026-12-20'), false);
  assert.equal(
    canEndDate({ ...open, effective_to: '2026-02-01' }, '2026-03-01', '2026-12-20'),
    false,
  );
});

test('assignment input checks', () => {
  const ok = checkAssignmentCreate({
    location_id: 'LOC-0002',
    position_id: 'POS-0002',
    effective_from: '2026-02-01',
    reason: '',
  });
  assert.ok(ok.ok);
  assert.equal(ok.value.reason, null);
  assert.equal(checkAssignmentCreate({ location_id: 'LOC-0002' }).ok, false);
  assert.equal(checkAssignmentEnd({}).ok, false);
  assert.ok(checkAssignmentEnd({ effective_to: '2026-02-01' }).ok);
});

test('list query: defaults, include_inactive, page_size, cursor, unknown key', () => {
  const d = checkEmployeeListQuery({});
  assert.ok(d.ok);
  assert.deepEqual(d.value, { includeInactive: false, pageSize: 50, after: null });
  const q = checkEmployeeListQuery({
    include_inactive: 'true',
    page_size: '5',
    cursor: 'EMP-000003',
  });
  assert.ok(q.ok);
  assert.deepEqual(q.value, { includeInactive: true, pageSize: 5, after: 'EMP-000003' });
  assert.equal(checkEmployeeListQuery({ include_inactive: 'yes' }).ok, false);
  assert.equal(checkEmployeeListQuery({ page_size: '0' }).ok, false);
  assert.equal(checkEmployeeListQuery({ page_size: '51' }).ok, false);
  assert.equal(checkEmployeeListQuery({ cursor: 'PER-000001' }).ok, false);
  assert.equal(checkEmployeeListQuery({ nope: '1' }).ok, false);
});
