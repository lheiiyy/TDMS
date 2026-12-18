// FS-23 T1: pure rules of admin.edit, the AMB-16 closed-month decision and the audit viewer query.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIT_PAGE_DEFAULT,
  RECORDED_IN_MONTH_KEY,
  auditNewValue,
  checkAuditListQuery,
  checkEditRequest,
  decideClosedMonth,
  decodeCursor,
  diff,
  encodeCursor,
} from './admin-edit-rules.js';

const good = {
  entity: 'widgets',
  id: 'WID-0001',
  row_version: 2,
  changes: { name: 'B' },
  reason: ' typo ',
};
const paths = (r: ReturnType<typeof checkEditRequest>): string[] =>
  r.ok ? [] : r.fields.map((f) => `${f.path}:${f.code}`);

test('checkEditRequest accepts a good body and trims the reason', () => {
  const r = checkEditRequest(good);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.reason, 'typo');
    assert.equal(r.value.rowVersion, 2);
    assert.deepEqual(r.value.changes, { name: 'B' });
  }
});

test('checkEditRequest needs a reason: missing, null, blank and non-text are refused', () => {
  const noReason: Record<string, unknown> = { ...good };
  delete noReason.reason;
  assert.deepEqual(paths(checkEditRequest(noReason)), ['reason:REQUIRED']);
  assert.deepEqual(paths(checkEditRequest({ ...good, reason: null })), ['reason:REQUIRED']);
  assert.deepEqual(paths(checkEditRequest({ ...good, reason: '   ' })), ['reason:REQUIRED']);
  assert.deepEqual(paths(checkEditRequest({ ...good, reason: 5 })), ['reason:TYPE']);
  assert.deepEqual(paths(checkEditRequest({ ...good, reason: 'x'.repeat(501) })), [
    'reason:LENGTH',
  ]);
});

test('checkEditRequest refuses unknown keys, a role, bad types and protected fields', () => {
  assert.deepEqual(paths(checkEditRequest({ ...good, role: 'admin' })), ['role:UNKNOWN_FIELD']);
  assert.deepEqual(paths(checkEditRequest({ ...good, entity: 'Bad Entity' })), ['entity:FORMAT']);
  assert.deepEqual(paths(checkEditRequest({ ...good, row_version: 1.5 })), ['row_version:TYPE']);
  assert.deepEqual(paths(checkEditRequest({ ...good, row_version: 0 })), ['row_version:RANGE']);
  assert.deepEqual(paths(checkEditRequest({ ...good, changes: {} })), ['changes:REQUIRED']);
  assert.deepEqual(paths(checkEditRequest({ ...good, changes: [] })), ['changes:TYPE']);
  assert.deepEqual(paths(checkEditRequest({ ...good, changes: { row_version: 9 } })), [
    'changes.row_version:VALUE',
  ]);
  assert.deepEqual(paths(checkEditRequest({ ...good, changes: { _recorded_in_month: 'x' } })), [
    'changes._recorded_in_month:FORMAT',
  ]);
  assert.deepEqual(paths(checkEditRequest(null)).sort(), [
    'changes:REQUIRED',
    'entity:REQUIRED',
    'id:REQUIRED',
    'reason:REQUIRED',
    'row_version:REQUIRED',
  ]);
});

test('diff keeps only fields that change, old and new, and none when nothing changes', () => {
  const d = diff({ name: 'A', n: 1, z: null }, { name: 'B', n: 1, z: null, extra: 'x' });
  assert.deepEqual(d.fields, ['extra', 'name']);
  assert.deepEqual(d.oldValue, { extra: null, name: 'A' });
  assert.deepEqual(d.newValue, { extra: 'x', name: 'B' });
  assert.deepEqual(diff({ a: 1 }, { a: 1 }).fields, []);
});

test('AMB-16: a closed month needs a reason and is recorded in the next open month', () => {
  assert.deepEqual(decideClosedMonth({ closed: false, reason: null, nextOpenMonth: null }), {
    allowed: true,
    recordedInMonth: null,
  });
  assert.deepEqual(decideClosedMonth({ closed: true, reason: 'fix', nextOpenMonth: '2026-11' }), {
    allowed: true,
    recordedInMonth: '2026-11',
  });
  assert.deepEqual(decideClosedMonth({ closed: true, reason: ' ', nextOpenMonth: '2026-11' }), {
    allowed: false,
    reason: 'REASON_REQUIRED',
  });
  assert.deepEqual(decideClosedMonth({ closed: true, reason: null, nextOpenMonth: '2026-11' }), {
    allowed: false,
    reason: 'REASON_REQUIRED',
  });
  assert.deepEqual(decideClosedMonth({ closed: true, reason: 'fix', nextOpenMonth: null }), {
    allowed: false,
    reason: 'NO_OPEN_MONTH',
  });
  assert.deepEqual(decideClosedMonth({ closed: true, reason: 'fix', nextOpenMonth: '2026-13' }), {
    allowed: false,
    reason: 'NO_OPEN_MONTH',
  });
});

test('auditNewValue adds the reserved month key only for a closed-month correction', () => {
  assert.deepEqual(auditNewValue({ a: 1 }, null), { a: 1 });
  assert.deepEqual(auditNewValue({ a: 1 }, '2026-11'), {
    a: 1,
    [RECORDED_IN_MONTH_KEY]: '2026-11',
  });
});

test('the cursor round-trips and a malformed cursor is refused', () => {
  const c = { at: '2026-12-18T01:02:03.123456Z', id: 'AUD-000042' };
  assert.deepEqual(decodeCursor(encodeCursor(c)), c);
  for (const bad of [
    '',
    'not a cursor',
    '!!!',
    'e30',
    encodeCursor({ at: 'yesterday', id: 'AUD-000001' }),
    5,
    null,
  ])
    assert.equal(decodeCursor(bad), null);
  assert.equal(decodeCursor(btoa(JSON.stringify({ t: c.at, i: c.id, x: 1 }))), null);
});

test('checkAuditListQuery defaults, filters and refusals', () => {
  const d = checkAuditListQuery({});
  assert.equal(d.ok && d.value.limit, AUDIT_PAGE_DEFAULT);
  const cur = encodeCursor({ at: '2026-12-18T01:02:03.123456Z', id: 'AUD-000042' });
  const r = checkAuditListQuery({
    cursor: cur,
    limit: '10',
    user_id: 'USR-0001',
    entity: 'brands',
    record_id: 'BRD-0001',
    action: 'MASTER.BRAND.CREATED',
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-31T00:00:00.000Z',
  });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.limit, 10);
    assert.equal(r.value.after?.id, 'AUD-000042');
    assert.equal(r.value.filters.userId, 'USR-0001');
    assert.equal(r.value.filters.entity, 'brands');
  }
  const bad = (q: unknown): string[] => {
    const x = checkAuditListQuery(q);
    return x.ok ? [] : x.fields.map((f) => `${f.path}:${f.code}`);
  };
  assert.deepEqual(bad({ colour: 'red' }), ['colour:UNKNOWN_FIELD']);
  assert.deepEqual(bad({ limit: '51' }), ['limit:RANGE']);
  assert.deepEqual(bad({ limit: '0' }), ['limit:RANGE']);
  assert.deepEqual(bad({ limit: 'ten' }), ['limit:TYPE']);
  assert.deepEqual(bad({ cursor: 'garbage!' }), ['cursor:FORMAT']);
  assert.deepEqual(bad({ from: '2026-12-01' }), ['from:FORMAT']);
  assert.deepEqual(bad({ action: 'lower' }), ['action:FORMAT']);
  assert.deepEqual(bad({ entity: 'Bad' }), ['entity:FORMAT']);
  assert.deepEqual(bad({ from: '2026-12-31T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' }), [
    'to:RANGE',
  ]);
  assert.deepEqual(bad({ user_id: ['a'] }), ['user_id:TYPE']);
});
