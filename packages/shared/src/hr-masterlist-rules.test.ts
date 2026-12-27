import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS } from './import-rules.js';
import {
  OPTIONAL_COLUMNS,
  REFUSED_COLUMNS,
  REQUIRED_COLUMNS,
  checkHrRow,
  decideMatch,
  fileKeys,
  isReviewError,
  reconcile,
  sameName,
} from './hr-masterlist-rules.js';

const eq = (a: unknown, b: unknown) => assert.deepStrictEqual(a, b);

// Clearly fake synthetic values only (D096, D097).
const good = (over: Record<string, string> = {}): Record<string, string> => ({
  legacy_ref: 'HR-001',
  first_name: 'Test',
  last_name: 'Person 001',
  mobile: '09000000001',
  hr_employee_no: 'TEST-0001',
  location_ref: 'LOC-0001',
  position_ref: 'POS-0001',
  ...over,
});
const none = { holder: null, mobileMatches: 0, storeMatches: 0 };

describe('hr_employee kind and contract (FS-38)', () => {
  it('is an import kind; required and optional do not overlap; account columns are refused', () => {
    assert.ok((KINDS as readonly string[]).includes('hr_employee'));
    eq(REQUIRED_COLUMNS[0], 'legacy_ref');
    for (const c of [...OPTIONAL_COLUMNS, ...REFUSED_COLUMNS])
      assert.ok(!(REQUIRED_COLUMNS as readonly string[]).includes(c));
    for (const c of ['user_role', 'short_name', 'password'])
      assert.ok((REFUSED_COLUMNS as readonly string[]).includes(c));
  });
});

describe('checkHrRow', () => {
  it('accepts a person and employee row', () => {
    const r = checkHrRow(good());
    eq(r.errors, []);
    eq(r.person?.mobile, '09000000001');
    eq(r.employee?.location_id, 'LOC-0001');
  });
  it('keeps the HR number as exact text: "9E-26" and a 12-digit number round-trip', () => {
    eq(checkHrRow(good({ hr_employee_no: '9E-26' })).employee?.hr_employee_no, '9E-26');
    eq(
      checkHrRow(good({ hr_employee_no: '000123456789' })).employee?.hr_employee_no,
      '000123456789',
    );
  });
  it('reports one code per column and never a cell value', () => {
    const r = checkHrRow(good({ mobile: 'abc', location_ref: 'nope', date_hired: '2026-13-40' }));
    assert.ok(r.errors.some((e) => e.field === 'mobile'));
    assert.ok(r.errors.some((e) => e.field === 'date_hired'));
    assert.ok(r.errors.length >= 2);
    assert.ok(checkHrRow(good({ first_name: '' })).errors.some((e) => e.field === 'first_name'));
    assert.equal(new Set(r.errors.map((e) => e.field)).size, r.errors.length);
    assert.ok(!JSON.stringify(r.errors).includes('abc'));
    eq(r.person, null);
  });
  it('ignores account columns: no user is ever read', () => {
    const r = checkHrRow(good({ user_role: 'admin', short_name: 'x' }));
    eq(r.errors, []);
    assert.ok(!('user' in r));
  });
});

describe('fileKeys', () => {
  it('flags the HR number and the person (name and mobile) inside one file', () => {
    const a = fileKeys(good());
    const b = fileKeys(good({ legacy_ref: 'HR-002', first_name: ' TEST ' }));
    eq(a, b);
    eq(
      a.map((k) => k.field),
      ['hr_employee_no', 'mobile', 'location_ref'],
    );
    eq(a.find((k) => k.field === 'hr_employee_no')!.code, undefined);
    eq(a.filter((k) => k.code === 'POSSIBLE_DUPLICATE').length, 2);
    // The same name at another store is another key.
    const other = fileKeys(good({ location_ref: 'LOC-0002', mobile: '09000000002' }));
    eq(
      a.find((k) => k.field === 'location_ref')!.key ===
        other.find((k) => k.field === 'location_ref')!.key,
      false,
    );
  });
});

describe('decideMatch (L(d) option A)', () => {
  const row = { first_name: 'Test', last_name: 'Person 001' };
  it('matches an HR number held by the same name, ignoring case and spacing', () => {
    eq(
      decideMatch(row, {
        ...none,
        holder: { person_id: 'PER-000009', first_name: ' TEST', last_name: 'person  001' },
      }),
      { outcome: 'matched', personId: 'PER-000009' },
    );
  });
  it('sends an HR number held by another name to review, never a merge', () => {
    eq(
      decideMatch(row, {
        ...none,
        holder: { person_id: 'PER-000009', first_name: 'Other', last_name: 'Person' },
      }),
      {
        outcome: 'review',
        error: { field: 'hr_employee_no', code: 'DUPLICATE' },
      },
    );
  });
  it('HR number wins over name and mobile', () => {
    eq(
      decideMatch(row, {
        holder: { person_id: 'P', first_name: 'Test', last_name: 'Person 001' },
        mobileMatches: 2,
        storeMatches: 1,
      }).outcome,
      'matched',
    );
  });
  it('sends name and mobile, then name and store, to review', () => {
    eq(decideMatch(row, { ...none, mobileMatches: 1 }), {
      outcome: 'review',
      error: { field: 'mobile', code: 'POSSIBLE_DUPLICATE' },
    });
    eq(decideMatch(row, { ...none, storeMatches: 1 }), {
      outcome: 'review',
      error: { field: 'location_ref', code: 'POSSIBLE_DUPLICATE' },
    });
  });
  it('creates when nothing matches', () => eq(decideMatch(row, none), { outcome: 'create' }));
  it('sameName ignores middle names (only first and last)', () =>
    assert.ok(sameName(row, { first_name: 'test', last_name: 'PERSON 001' })));
  it('isReviewError tells ambiguity from a plain rejection', () => {
    assert.ok(isReviewError({ field: 'mobile', code: 'POSSIBLE_DUPLICATE' }));
    assert.ok(isReviewError({ field: 'hr_employee_no', code: 'DUPLICATE' }));
    assert.ok(!isReviewError({ field: 'mobile', code: 'FORMAT' }));
    assert.ok(!isReviewError({ field: 'legacy_ref', code: 'DUPLICATE' }));
  });
});

describe('reconcile', () => {
  const base = {
    created: 3,
    matched: 1,
    unchanged: 1,
    review: 2,
    rejected: 2,
    skipped: 1,
    pending: 0,
    sha256: 'a'.repeat(64),
  };
  it('reconciles when the counts add up to the source rows', () => {
    const r = reconcile({ ...base, sourceRows: 10 });
    assert.equal(r.reconciled, true);
    assert.equal(r.source_sha256, 'a'.repeat(64));
  });
  it('flags a mismatch', () =>
    assert.equal(reconcile({ ...base, sourceRows: 11 }).reconciled, false));
});
