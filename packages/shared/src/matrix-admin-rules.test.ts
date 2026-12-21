import test from 'node:test';
import assert from 'node:assert/strict';
import * as rules from './matrix-admin-rules.js';
import { MATRIX_ROLES, PERM_IDS, matrixCell } from './permission-matrix.js';

// FS-22 T1: matrix admin and EXECom flag rules (D094, D037, AMB-14; plan L1 A, L2 A, L3 A).

const REASON = 'Matrix correction approved.';
const edit = (over: Record<string, unknown> = {}) => ({
  permission_code: 'PERM-061',
  role_code: 'officer',
  decision: 'allow',
  scope_kind: 'all',
  ...over,
});
const paths = (r: ReturnType<typeof rules.validateMatrixEdits>): string[] =>
  r.ok ? [] : r.fields.map((f) => `${f.path}:${f.code}`);

// ---- canClearExecomFlag (L3 A: only clearing the last active holder is refused)

test('canClearExecomFlag: zero holders, clearing an unflagged user is allowed', () => {
  assert.equal(rules.canClearExecomFlag([], 'USR-0001'), true);
});

test('canClearExecomFlag: one holder, clearing that holder is refused', () => {
  assert.equal(rules.canClearExecomFlag(['USR-0001'], 'USR-0001'), false);
});

test('canClearExecomFlag: two holders, clearing one is allowed', () => {
  assert.equal(rules.canClearExecomFlag(['USR-0001', 'USR-0002'], 'USR-0001'), true);
});

test('canClearExecomFlag: clearing a user who is not an active holder is allowed', () => {
  assert.equal(rules.canClearExecomFlag(['USR-0001'], 'USR-0009'), true);
});

// ---- checkExecomFlagBody

test('checkExecomFlagBody accepts {execom_officer, reason, row_version} and trims the reason', () => {
  const r = rules.checkExecomFlagBody({
    execom_officer: true,
    reason: '  Named by the EXECom.  ',
    row_version: 3,
  });
  assert.deepEqual(r, {
    ok: true,
    value: { execomOfficer: true, reason: 'Named by the EXECom.', rowVersion: 3 },
  });
});

test('checkExecomFlagBody refuses missing, wrong type, short reason and unknown fields', () => {
  const r = rules.checkExecomFlagBody({ execom_officer: 'yes', reason: 'abc', user_id: 'x' });
  assert.equal(r.ok, false);
  assert.deepEqual(r.ok ? [] : r.fields.map((f) => `${f.path}:${f.code}`).sort(), [
    'execom_officer:TYPE',
    'reason:LENGTH',
    'row_version:REQUIRED',
    'user_id:UNKNOWN_FIELD',
  ]);
  const empty = rules.checkExecomFlagBody({ execom_officer: false, reason: '   ', row_version: 0 });
  assert.deepEqual(empty.ok ? [] : empty.fields.map((f) => `${f.path}:${f.code}`).sort(), [
    'reason:REQUIRED',
    'row_version:RANGE',
  ]);
  assert.equal(rules.checkExecomFlagBody(null).ok, false);
});

// ---- validateMatrixEdits (shape)

test('validateMatrixEdits accepts one to ten cells and returns them in camel case', () => {
  const r = rules.validateMatrixEdits({ reason: REASON, edits: [edit()] });
  assert.deepEqual(r, {
    ok: true,
    value: {
      reason: REASON,
      edits: [
        { permissionCode: 'PERM-061', roleCode: 'officer', decision: 'allow', scopeKind: 'all' },
      ],
    },
  });
  const ten = PERM_IDS.slice(0, 10).map((p) => edit({ permission_code: p }));
  assert.equal(rules.validateMatrixEdits({ reason: REASON, edits: ten }).ok, true);
});

test('validateMatrixEdits refuses empty edits and eleven edits', () => {
  assert.deepEqual(paths(rules.validateMatrixEdits({ reason: REASON, edits: [] })), [
    'edits:REQUIRED',
  ]);
  const eleven = PERM_IDS.slice(0, 11).map((p) => edit({ permission_code: p }));
  assert.deepEqual(paths(rules.validateMatrixEdits({ reason: REASON, edits: eleven })), [
    'edits:LENGTH',
  ]);
  assert.deepEqual(paths(rules.validateMatrixEdits({ reason: REASON, edits: 'x' })), [
    'edits:TYPE',
  ]);
});

test('validateMatrixEdits refuses a duplicate cell', () => {
  const r = rules.validateMatrixEdits({
    reason: REASON,
    edits: [edit(), edit({ decision: 'deny' })],
  });
  assert.deepEqual(paths(r), ['edits.1:VALUE']);
});

test('validateMatrixEdits refuses an unknown PERM id, role, decision and scope kind', () => {
  const r = rules.validateMatrixEdits({
    reason: REASON,
    edits: [
      edit({ permission_code: 'PERM-999' }),
      edit({ role_code: 'store' }),
      edit({ decision: 'maybe' }),
      edit({ scope_kind: 'region' }),
      edit({ extra: 1 }),
      'not an object',
    ],
  });
  assert.deepEqual(paths(r), [
    'edits.0.permission_code:VALUE',
    'edits.1.role_code:VALUE',
    'edits.2.decision:VALUE',
    'edits.3.scope_kind:VALUE',
    'edits.4.extra:UNKNOWN_FIELD',
    'edits.5:TYPE',
  ]);
});

test('validateMatrixEdits refuses an empty, short or long reason and unknown body fields', () => {
  assert.deepEqual(paths(rules.validateMatrixEdits({ edits: [edit()] })), ['reason:REQUIRED']);
  assert.deepEqual(paths(rules.validateMatrixEdits({ reason: '   ', edits: [edit()] })), [
    'reason:REQUIRED',
  ]);
  assert.deepEqual(paths(rules.validateMatrixEdits({ reason: 'abcd', edits: [edit()] })), [
    'reason:LENGTH',
  ]);
  assert.deepEqual(paths(rules.validateMatrixEdits({ reason: 'x'.repeat(501), edits: [edit()] })), [
    'reason:LENGTH',
  ]);
  assert.deepEqual(
    paths(rules.validateMatrixEdits({ reason: REASON, edits: [edit()], actor: 'USR-0001' })),
    ['actor:UNKNOWN_FIELD'],
  );
});

// ---- isLockedCell (L2 A)

test('isLockedCell: the three protected Admin cells are locked (AR-09)', () => {
  for (const p of ['PERM-118', 'PERM-117', 'PERM-113'] as const) {
    assert.equal(rules.isLockedCell(p, 'admin'), true);
    assert.equal(rules.lockedCellRule(p, 'admin'), rules.RULE_ADMIN_LOCKOUT);
  }
});

test('isLockedCell: PERM-117 and PERM-118 are locked for every non-Admin role', () => {
  for (const role of ['officer', 'supervisor', 'manager', 'senior'] as const)
    for (const p of ['PERM-117', 'PERM-118'] as const) {
      assert.equal(rules.isLockedCell(p, role), true);
      assert.equal(rules.lockedCellRule(p, role), rules.RULE_LOCKED_CELL);
    }
});

test('isLockedCell: every question-mark cell and every refine cell is locked', () => {
  assert.ok(rules.QUESTION_CELLS.length > 0);
  for (const [p, role] of rules.QUESTION_CELLS) assert.equal(rules.isLockedCell(p, role), true);
  for (const p of PERM_IDS)
    for (const role of MATRIX_ROLES)
      if (matrixCell(p, role).refine) assert.equal(rules.isLockedCell(p, role), true);
  // Examples: PERM-112 manager is `?`; PERM-045 is `FLAG-001 only` for every role (refine).
  assert.equal(rules.isLockedCell('PERM-112', 'manager'), true);
  assert.equal(rules.isLockedCell('PERM-045', 'senior'), true);
});

test('isLockedCell: an ordinary cell is open, including other Admin cells', () => {
  assert.equal(rules.isLockedCell('PERM-061', 'manager'), false);
  assert.equal(rules.isLockedCell('PERM-114', 'admin'), false);
  assert.equal(rules.isLockedCell('PERM-113', 'senior'), false);
  assert.equal(rules.lockedCellRule('PERM-010', 'officer'), null);
});

test('QUESTION_CELLS are deny in the matrix data and name known PERM ids and roles (D094 b)', () => {
  for (const [p, role] of rules.QUESTION_CELLS) {
    assert.ok((PERM_IDS as readonly string[]).includes(p));
    assert.ok((MATRIX_ROLES as readonly string[]).includes(role));
    assert.equal(matrixCell(p, role).decision, 'deny');
  }
});

// ---- wouldLockOutAdmin (L1 A)

const allowAll = (p: string) => ({
  permissionCode: p,
  roleCode: 'admin',
  decision: 'allow' as const,
  scopeKind: 'all' as const,
});
const safe = () => rules.PROTECTED_ADMIN_PERMS.map(allowAll);

test('wouldLockOutAdmin: all three Admin cells allow with scope all and an active Admin: no lock-out', () => {
  assert.equal(rules.wouldLockOutAdmin({ adminCells: safe(), activeAdmins: 1 }), false);
});

test('wouldLockOutAdmin: each protected cell set to deny is a lock-out', () => {
  for (const p of rules.PROTECTED_ADMIN_PERMS) {
    const cells = safe().map((c) =>
      c.permissionCode === p ? { ...c, decision: 'deny' as const } : c,
    );
    assert.equal(rules.wouldLockOutAdmin({ adminCells: cells, activeAdmins: 1 }), true, p);
  }
});

test('wouldLockOutAdmin: a narrower scope or a missing cell is a lock-out', () => {
  const narrow = safe().map((c) =>
    c.permissionCode === 'PERM-113' ? { ...c, scopeKind: 'own' as const } : c,
  );
  assert.equal(rules.wouldLockOutAdmin({ adminCells: narrow, activeAdmins: 1 }), true);
  assert.equal(rules.wouldLockOutAdmin({ adminCells: safe().slice(1), activeAdmins: 1 }), true);
});

test('wouldLockOutAdmin: no active Admin is a lock-out', () => {
  assert.equal(rules.wouldLockOutAdmin({ adminCells: safe(), activeAdmins: 0 }), true);
});

test('wouldLockOutAdmin: a non-Admin cell is ignored, so an unrelated edit is untouched', () => {
  const cells = [
    ...safe(),
    { permissionCode: 'PERM-118', roleCode: 'senior', decision: 'deny', scopeKind: 'all' },
  ] as const;
  assert.equal(rules.wouldLockOutAdmin({ adminCells: cells, activeAdmins: 1 }), false);
});

// ---- cellsInForce (the matrix read)

test('cellsInForce: latest row not after now per cell; a missing cell is deny with no date', () => {
  const t = (s: string) => new Date(s);
  const rows = [
    {
      id: 'RPM-000001',
      roleCode: 'officer',
      permissionCode: 'PERM-010',
      decision: 'allow' as const,
      scopeKind: 'all' as const,
      effectiveFrom: t('2026-12-12T00:00:00Z'),
    },
    {
      id: 'RPM-000002',
      roleCode: 'officer',
      permissionCode: 'PERM-010',
      decision: 'deny' as const,
      scopeKind: 'all' as const,
      effectiveFrom: t('2026-12-15T00:00:00Z'),
    },
    {
      id: 'RPM-000003',
      roleCode: 'officer',
      permissionCode: 'PERM-010',
      decision: 'allow' as const,
      scopeKind: 'own' as const,
      effectiveFrom: t('2027-01-01T00:00:00Z'),
    },
    {
      id: 'RPM-000004',
      roleCode: 'store',
      permissionCode: 'PERM-010',
      decision: 'allow' as const,
      scopeKind: 'all' as const,
      effectiveFrom: t('2026-12-12T00:00:00Z'),
    },
  ];
  const cells = rules.cellsInForce(rows, t('2026-12-20T00:00:00Z'));
  assert.equal(cells.length, PERM_IDS.length * MATRIX_ROLES.length);
  const one = cells.find((c) => c.permissionCode === 'PERM-010' && c.roleCode === 'officer');
  assert.deepEqual(one, {
    id: 'RPM-000002',
    permissionCode: 'PERM-010',
    roleCode: 'officer',
    decision: 'deny',
    scopeKind: 'all',
    effectiveFrom: t('2026-12-15T00:00:00Z'),
  });
  const missing = cells.find((c) => c.permissionCode === 'PERM-011' && c.roleCode === 'admin');
  assert.deepEqual(missing, {
    id: null,
    permissionCode: 'PERM-011',
    roleCode: 'admin',
    decision: 'deny',
    scopeKind: 'all',
    effectiveFrom: null,
  });
  assert.equal(
    cells.some((c) => (c.roleCode as string) === 'store'),
    false,
  );
});

test('every rule id is a catalogued RULE-nnn id, so the failure envelope keeps it', () => {
  for (const id of [rules.RULE_LAST_HOLDER, rules.RULE_ADMIN_LOCKOUT, rules.RULE_LOCKED_CELL])
    assert.match(id, /^RULE-\d{3,4}$/);
});
