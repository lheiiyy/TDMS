// FS-26 T1: pure integrity rules, each with a planted defect.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReport,
  capEntries,
  checkHistoryChains,
  findSequenceGaps,
  INTEGRITY_CHECKS,
  REPORT_LIMIT,
  type CheckResult,
  type StatusHistoryRow,
} from './integrity-rules.js';

const row = (
  id: string,
  rec: string,
  from: string | null,
  to: string,
  entity = 'brands',
): StatusHistoryRow => ({
  id,
  entity,
  record_id: rec,
  from_status: from,
  to_status: to,
});

test('a clean chain gives no entry', () => {
  assert.deepEqual(
    checkHistoryChains([
      row('HIS-00000001', 'B1', null, 'Active'),
      row('HIS-00000002', 'B1', 'Active', 'Inactive'),
      row('HIS-00000003', 'B2', null, 'Active'),
    ]),
    [],
  );
});

test('a broken link and a first row with a from_status are reported', () => {
  const e = checkHistoryChains([
    row('HIS-00000001', 'B1', null, 'Active'),
    row('HIS-00000002', 'B1', 'Draft', 'Inactive'),
    row('HIS-00000003', 'B2', 'Active', 'Inactive'),
  ]);
  assert.deepEqual(
    e.map((x) => x.ref),
    ['HIS-00000002', 'HIS-00000003'],
  );
});

test('the same record id under another entity is a separate chain', () => {
  assert.deepEqual(
    checkHistoryChains([
      row('HIS-00000001', 'X', null, 'A', 'brands'),
      row('HIS-00000002', 'X', null, 'A', 'regions'),
    ]),
    [],
  );
});

test('sequence gaps are the missing numbers between the smallest and the largest', () => {
  assert.deepEqual(findSequenceGaps([1, 2, 3]), []);
  assert.deepEqual(findSequenceGaps([1, 4, 4, 6]), [2, 3, 5]);
  assert.deepEqual(findSequenceGaps([]), []);
  assert.deepEqual(findSequenceGaps([7]), []);
});

test('capEntries cuts at the limit and keeps the real count', () => {
  const many = Array.from({ length: REPORT_LIMIT + 5 }, (_, i) => ({ ref: `r${i}`, detail: 'd' }));
  const c = capEntries(many);
  assert.equal(c.entries.length, REPORT_LIMIT);
  assert.equal(c.count, REPORT_LIMIT + 5);
  assert.equal(c.truncated, true);
  assert.deepEqual(capEntries(many.slice(0, 2)), {
    count: 2,
    entries: many.slice(0, 2),
    truncated: false,
  });
  assert.equal(capEntries(many.slice(0, 2), 500).count, 500);
});

test('the report is ok only when every check is empty', () => {
  const empty: CheckResult = { count: 0, entries: [], truncated: false };
  const checks = Object.fromEntries(INTEGRITY_CHECKS.map((c) => [c, empty])) as Record<
    (typeof INTEGRITY_CHECKS)[number],
    CheckResult
  >;
  assert.equal(buildReport('t', checks, []).ok, true);
  const bad = { ...checks, audit_gaps: capEntries([{ ref: 'AUD-1', detail: 'x' }]) };
  const r = buildReport('t', bad, ['b', 'a', 'a']);
  assert.equal(r.ok, false);
  assert.deepEqual(r.unchecked_types, ['a', 'b']);
});
