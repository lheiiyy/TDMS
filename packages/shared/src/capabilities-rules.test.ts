import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actingAs,
  capabilityList,
  widestScope,
  type HeldDelegation,
  type PermVerdicts,
} from './capabilities-rules.js';

const allow = (scopeKind: 'all' | 'brand' | 'stores' | 'own') => ({
  allowed: true as const,
  scopeKind,
});
const deny = { allowed: false as const };

test('own role only: allowed ids are listed with their scope, denied ids are absent', () => {
  const rows: PermVerdicts[] = [
    { perm: 'PERM-010', verdicts: [allow('own')] },
    { perm: 'PERM-110', verdicts: [deny] },
  ];
  assert.deepEqual(capabilityList(rows), [{ perm: 'PERM-010', scope: 'own' }]);
});

test('own plus delegated role takes the widest scope', () => {
  const rows: PermVerdicts[] = [{ perm: 'PERM-010', verdicts: [allow('own'), allow('brand')] }];
  assert.deepEqual(capabilityList(rows), [{ perm: 'PERM-010', scope: 'brand' }]);
  assert.equal(
    capabilityList([{ perm: 'PERM-010', verdicts: [deny, allow('stores')] }])[0]?.scope,
    'stores',
  );
});

test('nothing allowed gives an empty list and no widest scope', () => {
  assert.deepEqual(capabilityList([{ perm: 'PERM-010', verdicts: [deny] }]), []);
  assert.deepEqual(capabilityList([]), []);
  assert.equal(widestScope([]), null);
  assert.equal(
    widestScope([
      { perm: 'a', scope: 'own' },
      { perm: 'b', scope: 'all' },
    ]),
    'all',
  );
});

const d = (over: Partial<HeldDelegation>): HeldDelegation => ({
  delegationId: 'DLG-0001',
  roleCode: 'manager',
  delegatorUserId: 'USR-0002',
  delegatorName: 'Maria',
  startDate: '2026-06-01',
  endDate: '2026-06-10',
  storedStatus: 'requested',
  decision: 'approved',
  fromRoleNow: 'manager',
  fromActive: true,
  toActive: true,
  ...over,
});

test('acting_as: none, one active, ended and future ignored', () => {
  assert.equal(actingAs([], '2026-06-05'), null);
  assert.deepEqual(actingAs([d({})], '2026-06-05'), {
    delegation_id: 'DLG-0001',
    role: 'manager',
    delegator: { user_id: 'USR-0002', short_name: 'Maria' },
    until: '2026-06-10',
  });
  assert.equal(actingAs([d({})], '2026-06-11'), null);
  assert.equal(actingAs([d({})], '2026-05-31'), null);
  assert.equal(actingAs([d({ endDate: '2026-06-10' })], '2026-06-10')?.until, '2026-06-10');
});

test('acting_as ignores cancelled, unapproved, inactive and changed-role delegations', () => {
  const today = '2026-06-05';
  for (const over of [
    { storedStatus: 'cancelled' as const },
    { decision: 'pending' as const },
    { decision: 'rejected' as const },
    { fromActive: false },
    { toActive: false },
    { fromRoleNow: 'officer' },
    { roleCode: 'admin', fromRoleNow: 'admin' },
  ])
    assert.equal(actingAs([d(over)], today), null);
});

test('acting_as with several in force picks the latest end date, then the lowest id', () => {
  const a = d({ delegationId: 'DLG-0002', endDate: '2026-06-09' });
  const b = d({ delegationId: 'DLG-0003', endDate: '2026-06-12' });
  const c = d({ delegationId: 'DLG-0001', endDate: '2026-06-12' });
  assert.equal(actingAs([a, b], '2026-06-05')?.delegation_id, 'DLG-0003');
  assert.equal(actingAs([a, b, c], '2026-06-05')?.delegation_id, 'DLG-0001');
});
