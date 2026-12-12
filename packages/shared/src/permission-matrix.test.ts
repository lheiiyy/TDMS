// Matrix data tests (FS-18). Pure: no clock, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MATRIX_ROLES,
  PERM_IDS,
  PERMISSION_MATRIX,
  isPermId,
  mapCell,
  matrixCell,
} from './permission-matrix.js';

test('every PERM id has exactly five role cells and no Store Head or Area Manager cell', () => {
  for (const p of PERM_IDS) assert.equal(PERMISSION_MATRIX[p].length, MATRIX_ROLES.length, p);
  assert.deepEqual([...MATRIX_ROLES], ['officer', 'supervisor', 'manager', 'senior', 'admin']);
});

test('PERM ids are unique and well formed', () => {
  assert.equal(new Set(PERM_IDS).size, PERM_IDS.length);
  for (const p of PERM_IDS) assert.match(p, /^PERM-\d{3}$/);
  assert.ok(isPermId('PERM-010'));
  assert.ok(!isPermId('PERM-999'));
});

test('D094: only Admin may edit the matrix; Admin may promote', () => {
  for (const r of MATRIX_ROLES)
    assert.equal(matrixCell('PERM-118', r).decision, r === 'admin' ? 'allow' : 'deny', r);
  assert.equal(matrixCell('PERM-034', 'admin').decision, 'allow');
  assert.equal(matrixCell('PERM-034', 'officer').decision, 'deny');
});

test('a question mark or a dash is deny; Own is allow with scope own', () => {
  assert.deepEqual(mapCell('PERM-046', '?'), { decision: 'deny', scopeKind: 'all' });
  assert.deepEqual(mapCell('PERM-014', '—'), { decision: 'deny', scopeKind: 'all' });
  assert.deepEqual(mapCell('PERM-011', 'Own'), { decision: 'allow', scopeKind: 'own' });
  assert.deepEqual(mapCell('PERM-061', 'V'), { decision: 'deny', scopeKind: 'all' });
  assert.deepEqual(mapCell('PERM-071', 'V'), { decision: 'allow', scopeKind: 'all' });
  assert.equal(mapCell('PERM-040', 'Y† (AMB-03)').decision, 'allow');
});

test('every deny with a qualifier names the slice that will refine it', () => {
  for (const p of PERM_IDS)
    for (const c of PERMISSION_MATRIX[p]) if (c.refine) assert.equal(c.decision, 'deny');
  assert.equal(matrixCell('PERM-045', 'admin').refine?.slice, 'FS-22');
});
