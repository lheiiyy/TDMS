// FS-29 T8: WF-011 skeleton rules (docs/WORKFLOWS.md WF-011; plan S7).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WF011_REASON_MAX,
  checkDeactivation,
  deactivateTransition,
  deactivationRecord,
  statusRecord,
  wf011State,
} from './wf-011.js';

const codes = (r: { ok: boolean; fields?: { path: string; code: string }[] }) =>
  r.ok ? [] : (r.fields ?? []).map((f) => `${f.path}:${f.code}`);
const TODAY = '2026-12-14';

test('states map to the stored status', () => {
  assert.equal(wf011State('active'), 'Active');
  assert.equal(wf011State('inactive'), 'Deactivated');
  assert.throws(() => wf011State('closed' as never));
});

test('Active to Deactivated is a change; Deactivated again is none', () => {
  assert.deepEqual(deactivateTransition('active'), {
    from: 'Active',
    to: 'Deactivated',
    next: 'inactive',
    changed: true,
  });
  assert.equal(deactivateTransition('inactive').changed, false);
});

test('deactivation: reason required and trimmed; effective date defaults to today', () => {
  assert.deepEqual(checkDeactivation({ row_version: 2, reason: '  Store closed  ' }, TODAY), {
    ok: true,
    value: { rowVersion: 2, reason: 'Store closed', effectiveDate: TODAY },
  });
  const dated = checkDeactivation(
    { row_version: 1, reason: 'Lease ended', effective_date: '2026-12-31' },
    TODAY,
  );
  assert.equal(dated.ok && dated.value.effectiveDate, '2026-12-31');
});

test('deactivation: refuses a missing, blank or long reason, a bad date and unknown fields', () => {
  assert.deepEqual(codes(checkDeactivation({ row_version: 1 }, TODAY)), ['reason:REQUIRED']);
  assert.deepEqual(codes(checkDeactivation({ row_version: 1, reason: '   ' }, TODAY)), [
    'reason:LENGTH',
  ]);
  assert.deepEqual(
    codes(checkDeactivation({ row_version: 1, reason: 'x'.repeat(WF011_REASON_MAX + 1) }, TODAY)),
    ['reason:LENGTH'],
  );
  assert.deepEqual(
    codes(checkDeactivation({ row_version: 1, reason: 'r', effective_date: '2026-02-30' }, TODAY)),
    ['effective_date:FORMAT'],
  );
  assert.deepEqual(codes(checkDeactivation({ row_version: 1, reason: 'r', x: 1 }, TODAY)), [
    'x:UNKNOWN_FIELD',
  ]);
  assert.equal(checkDeactivation(null, TODAY).ok, false);
});

test('status record: the deactivation record carries the reason and the effective date', () => {
  const input = { rowVersion: 1, reason: 'Closed', effectiveDate: '2026-12-20' };
  assert.deepEqual(deactivationRecord('LOC-0001', input), {
    entity: 'locations',
    recordId: 'LOC-0001',
    fromStatus: 'active',
    toStatus: 'inactive',
    effectiveDate: '2026-12-20',
    remark: 'Closed',
  });
  assert.equal(statusRecord('LOC-0001', 'inactive', 'active', '2026-12-21', null).remark, null);
});
