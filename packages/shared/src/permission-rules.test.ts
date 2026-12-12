import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, type PermissionRow } from './permission-rules.js';

const row = (over: Partial<PermissionRow>): PermissionRow => ({
  roleCode: 'officer',
  permissionCode: 'PERM-010',
  scopeKind: 'all',
  decision: 'allow',
  effectiveFrom: new Date('2026-01-01T00:00:00Z'),
  ...over,
});
const NOW = new Date('2026-06-01T00:00:00Z');

test('no row denies (fail closed)', () => {
  assert.deepEqual(decide([], 'officer', 'PERM-010', NOW), { allowed: false });
});
test('an allow row allows with its scope kind', () => {
  assert.deepEqual(decide([row({ scopeKind: 'own' })], 'officer', 'PERM-010', NOW), {
    allowed: true,
    scopeKind: 'own',
  });
});
test('the latest effective row wins', () => {
  const rows = [
    row({}),
    row({ decision: 'deny', effectiveFrom: new Date('2026-03-01T00:00:00Z') }),
  ];
  assert.equal(decide(rows, 'officer', 'PERM-010', NOW).allowed, false);
});
test('a future row is ignored until it takes effect', () => {
  const rows = [
    row({}),
    row({ decision: 'deny', effectiveFrom: new Date('2026-09-01T00:00:00Z') }),
  ];
  assert.equal(decide(rows, 'officer', 'PERM-010', NOW).allowed, true);
});
test('rows of another role or another PERM id never count', () => {
  const rows = [row({ roleCode: 'admin' }), row({ permissionCode: 'PERM-011' })];
  assert.equal(decide(rows, 'officer', 'PERM-010', NOW).allowed, false);
});
test('an unknown scope kind denies', () => {
  const bad = row({ scopeKind: 'team' as never });
  assert.equal(decide([bad], 'officer', 'PERM-010', NOW).allowed, false);
});
