import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS } from './import-rules.js';
import { OPTIONAL_COLUMNS, REQUIRED_COLUMNS, checkTddRow, fileKeys } from './tdd-team-rules.js';

const eq = (a: unknown, b: unknown) => assert.deepStrictEqual(a, b);

// Clearly fake synthetic values only (D096, D097): "Test Person", HR numbers "TEST-0001", mobiles in the 0900 placeholder range.
const good = (over: Record<string, string> = {}): Record<string, string> => ({
  legacy_ref: 'TDD-001',
  first_name: 'Test',
  last_name: 'Person 001',
  mobile: '09000000001',
  hr_employee_no: 'TEST-0001',
  location_ref: 'LOC-0001',
  position_ref: 'POS-0001',
  ...over,
});

describe('tdd_team kind and contract (FS-37)', () => {
  it('is an import kind, with legacy_ref first and no overlap between required and optional', () => {
    assert.ok((KINDS as readonly string[]).includes('tdd_team'));
    eq(REQUIRED_COLUMNS[0], 'legacy_ref');
    for (const c of OPTIONAL_COLUMNS)
      assert.ok(!(REQUIRED_COLUMNS as readonly string[]).includes(c));
  });
});

describe('checkTddRow', () => {
  it('accepts a person and employee row with no user', () => {
    const r = checkTddRow(good());
    eq(r.errors, []);
    eq(r.legacyRef, 'TDD-001');
    eq(r.user, null);
    eq(r.person?.mobile, '09000000001');
    eq(r.employee?.hr_employee_no, 'TEST-0001');
    eq(r.employee?.location_id, 'LOC-0001');
  });
  it('keeps the HR number as exact text: "9E-26" and a 12-digit number round-trip', () => {
    eq(checkTddRow(good({ hr_employee_no: '9E-26' })).employee?.hr_employee_no, '9E-26');
    eq(
      checkTddRow(good({ hr_employee_no: '000123456789' })).employee?.hr_employee_no,
      '000123456789',
    );
  });
  it('accepts a user with a role and a short name, when the HR number is digits', () => {
    const r = checkTddRow(
      good({ hr_employee_no: '900000001', user_role: 'officer', short_name: 'Test Officer 1' }),
    );
    eq(r.errors, []);
    eq(r.user, { role_code: 'officer', short_name: 'Test Officer 1' });
  });
  it('refuses a user with a non-digit HR number on user_role', () => {
    eq(checkTddRow(good({ user_role: 'officer', short_name: 'Test Officer 1' })).errors, [
      { field: 'user_role', code: 'HR_NUMBER_NOT_DIGITS' },
    ]);
  });
  it('needs a short name with a role, and a role with a short name', () => {
    eq(checkTddRow(good({ hr_employee_no: '900000001', user_role: 'officer' })).errors, [
      { field: 'short_name', code: 'REQUIRED' },
    ]);
    eq(checkTddRow(good({ short_name: 'Test Officer 1' })).errors, [
      { field: 'user_role', code: 'REQUIRED' },
    ]);
  });
  it('refuses an unknown role (no trainee role, no free text)', () => {
    eq(
      checkTddRow(good({ hr_employee_no: '900000001', user_role: 'trainee', short_name: 'X' }))
        .errors,
      [{ field: 'user_role', code: 'VALUE' }],
    );
  });
  it('reports each bad column once, by column, without echoing a value', () => {
    const r = checkTddRow(good({ mobile: 'abc', location_ref: 'nope', date_hired: '2026-13-40' }));
    const cols = r.errors.map((e) => e.field).sort();
    eq(cols, ['date_hired', 'location_ref', 'mobile']);
    eq(checkTddRow(good({ first_name: '' })).errors, [{ field: 'first_name', code: 'REQUIRED' }]);
    assert.ok(!JSON.stringify(r.errors).includes('abc'));
    eq(r.person, null);
    eq(r.employee, null);
  });
  it('maps blank cells and missing optional columns to none', () => {
    const r = checkTddRow(good({ middle_name: '', suffix: ' ', birth_date: '' }));
    eq(r.errors, []);
    eq(r.person?.middle_name, null);
    eq(r.person?.birth_date, null);
  });
});

describe('fileKeys', () => {
  it('keys the HR number exactly and the user short name without case', () => {
    eq(fileKeys(good({ user_role: 'officer', short_name: 'Test A' })), [
      { field: 'hr_employee_no', key: 'tdd:hr:TEST-0001' },
      { field: 'mobile', key: 'tdd:person:test|person 001|09000000001' },
      { field: 'short_name', key: 'tdd:short:test a' },
    ]);
    eq(fileKeys(good()), [
      { field: 'hr_employee_no', key: 'tdd:hr:TEST-0001' },
      { field: 'mobile', key: 'tdd:person:test|person 001|09000000001' },
    ]);
  });
});
