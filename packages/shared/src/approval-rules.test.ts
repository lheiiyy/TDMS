import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as r from './approval-rules.js';

const expect = (actual: unknown) => ({
  toBe: (e: unknown) => assert.strictEqual(actual, e),
  toEqual: (e: unknown) => assert.deepStrictEqual(actual, e),
});
const eachCase = <T extends unknown[]>(
  rows: readonly T[],
  title: string,
  fn: (...a: T) => void,
): void => {
  for (const row of rows) it(`${title} ${JSON.stringify(row)}`, () => fn(...row));
};

const own = (code: string): r.HeldRole[] => [{ code, delegated: false }];
const base = {
  requestedBy: 'USR-000001',
  requesterRole: 'supervisor',
  approverId: 'USR-000002',
  approverRoles: own('manager'),
  endorser: null,
} as const;

describe('approval rules: transitions', () => {
  it('only pending moves, to approved, rejected or withdrawn', () => {
    for (const from of r.STATUSES)
      for (const to of r.STATUSES) {
        const expected = from === 'pending' && to !== 'pending';
        expect({ from, to, ok: r.canTransition(from, to) }).toEqual({ from, to, ok: expected });
      }
  });
  it('has the three kinds and four statuses only', () => {
    expect(r.KINDS).toEqual(['DELEGATION', 'EMPLOYEE_DEACTIVATION', 'CAPAR_CLOSURE']);
    expect(r.STATUSES).toEqual(['pending', 'approved', 'rejected', 'withdrawn']);
  });
});

describe('approval rules: DELEGATION (DL-02)', () => {
  const cases: [string, string, boolean][] = [
    ['supervisor', 'manager', true],
    ['manager', 'senior', true],
    ['senior', 'admin', true],
    ['supervisor', 'senior', true],
    ['supervisor', 'admin', false],
    ['manager', 'manager', false],
    ['manager', 'admin', false],
    ['senior', 'senior', false],
    ['supervisor', 'supervisor', false],
    ['supervisor', 'officer', false],
  ];
  eachCase(cases, 'requester/approver/ok', (requesterRole, approver, ok) => {
    const v = r.mayDecide({
      ...base,
      kind: 'DELEGATION',
      requesterRole,
      approverRoles: own(approver),
    });
    expect(v.allowed).toBe(ok);
  });
  it('an officer requester has no approver', () => {
    expect(r.mayDecide({ ...base, kind: 'DELEGATION', requesterRole: 'officer' })).toEqual({
      allowed: false,
      reason: 'REQUESTER_ROLE',
    });
  });
  it('refuses self-approval even with the right role', () => {
    expect(
      r.mayDecide({
        ...base,
        kind: 'DELEGATION',
        approverId: base.requestedBy,
        approverRoles: own('manager'),
      }),
    ).toEqual({ allowed: false, reason: 'SELF_APPROVAL' });
  });
  it('never approves through a role held only by delegation (DL-02)', () => {
    const v = r.mayDecide({
      ...base,
      kind: 'DELEGATION',
      approverRoles: [
        { code: 'supervisor', delegated: false },
        { code: 'manager', delegated: true },
      ],
    });
    expect(v).toEqual({ allowed: false, reason: 'DELEGATED_ROLE' });
  });
  it('a delegated role does not stop an own role from approving', () => {
    const v = r.mayDecide({
      ...base,
      kind: 'DELEGATION',
      approverRoles: [
        { code: 'manager', delegated: false },
        { code: 'senior', delegated: true },
      ],
    });
    expect(v.allowed).toBe(true);
  });
});

describe('approval rules: EMPLOYEE_DEACTIVATION (E-03)', () => {
  const k = { ...base, kind: 'EMPLOYEE_DEACTIVATION' } as const;
  eachCase(
    ['officer', 'supervisor', 'manager', 'senior'].map((x) => [x] as [string]),
    'role may not approve',
    (role) => {
      expect(r.mayDecide({ ...k, approverRoles: own(role) })).toEqual({
        allowed: false,
        reason: 'ROLE_NOT_ALLOWED',
      });
    },
  );
  it('Admin approves', () => {
    expect(r.mayDecide({ ...k, approverRoles: own('admin') }).allowed).toBe(true);
  });
  it('Admin may not approve own request', () => {
    expect(r.mayDecide({ ...k, approverId: k.requestedBy, approverRoles: own('admin') })).toEqual({
      allowed: false,
      reason: 'SELF_APPROVAL',
    });
  });
  it('Admin by delegation only is refused', () => {
    expect(
      r.mayDecide({
        ...k,
        approverRoles: [
          { code: 'manager', delegated: false },
          { code: 'admin', delegated: true },
        ],
      }),
    ).toEqual({ allowed: false, reason: 'DELEGATED_ROLE' });
  });
});

describe('approval rules: CAPAR_CLOSURE (AR-15, D072)', () => {
  const k = { ...base, kind: 'CAPAR_CLOSURE', requesterRole: 'officer' } as const;
  const officerEndorser = { userId: 'USR-000009', roleCode: 'officer' };
  eachCase(
    ['supervisor', 'manager', 'senior', 'admin'].map((x) => [x] as [string]),
    'another role may close',
    (role) => {
      expect(
        r.mayDecide({ ...k, approverRoles: own(role), endorser: officerEndorser }).allowed,
      ).toBe(true);
    },
  );
  it('an Officer may not close', () => {
    expect(r.mayDecide({ ...k, approverRoles: own('officer'), endorser: officerEndorser })).toEqual(
      {
        allowed: false,
        reason: 'ROLE_NOT_ALLOWED',
      },
    );
  });
  eachCase(
    ['supervisor', 'manager', 'senior', 'admin'].map((x) => [x] as [string]),
    'the role who endorsed the case may also close it (the exception)',
    (role) => {
      const v = r.mayDecide({
        ...k,
        requestedBy: 'USR-000002',
        approverId: 'USR-000002',
        approverRoles: own(role),
        endorser: { userId: 'USR-000002', roleCode: role },
      });
      expect(v.allowed).toBe(true);
    },
  );
  it('a requester who did not endorse cannot close their own request', () => {
    const v = r.mayDecide({
      ...k,
      requestedBy: 'USR-000002',
      approverId: 'USR-000002',
      approverRoles: own('supervisor'),
      endorser: { userId: 'USR-000009', roleCode: 'supervisor' },
    });
    expect(v).toEqual({ allowed: false, reason: 'SELF_APPROVAL' });
  });
  it('an unknown endorser is refused, nothing is guessed', () => {
    expect(r.mayDecide({ ...k, approverRoles: own('manager'), endorser: null })).toEqual({
      allowed: false,
      reason: 'ENDORSER_UNKNOWN',
    });
  });
  it('a delegated S+ role does not close', () => {
    expect(
      r.mayDecide({
        ...k,
        approverRoles: [
          { code: 'officer', delegated: false },
          { code: 'supervisor', delegated: true },
        ],
        endorser: officerEndorser,
      }),
    ).toEqual({ allowed: false, reason: 'DELEGATED_ROLE' });
  });
});

describe('approval rules: inbox filter and checks', () => {
  it('shows each role only what it may decide', () => {
    expect(r.inboxFilter('officer')).toEqual({ kinds: [], delegationRequesterRoles: [] });
    expect(r.inboxFilter('supervisor')).toEqual({
      kinds: ['CAPAR_CLOSURE'],
      delegationRequesterRoles: [],
    });
    expect(r.inboxFilter('manager').delegationRequesterRoles).toEqual(['supervisor']);
    expect(r.inboxFilter('senior').delegationRequesterRoles).toEqual(['supervisor', 'manager']);
    expect(r.inboxFilter('admin')).toEqual({
      kinds: ['CAPAR_CLOSURE', 'EMPLOYEE_DEACTIVATION'],
      delegationRequesterRoles: ['senior'],
    });
    expect(r.inboxFilter('storehead').kinds).toEqual([]);
  });
  it('requires a remark to reject and to approve a deactivation', () => {
    expect(r.remarkRequired('DELEGATION', 'rejected')).toBe(true);
    expect(r.remarkRequired('DELEGATION', 'approved')).toBe(false);
    expect(r.remarkRequired('EMPLOYEE_DEACTIVATION', 'approved')).toBe(true);
  });
  it('checkCreate accepts three kinds, refuses a fourth and unknown fields', () => {
    const ok = r.checkCreate({
      kind: 'DELEGATION',
      subject_type: 'delegation',
      subject_id: 'DLG-000001',
    });
    expect(ok.ok).toBe(true);
    expect(r.checkCreate({ kind: 'LEAVE', subject_type: 'x', subject_id: 'y' }).ok).toBe(false);
    expect(
      r.checkCreate({ kind: 'DELEGATION', subject_type: 'x', subject_id: 'y', status: 'approved' })
        .ok,
    ).toBe(false);
  });
  it('checkDecisionBody and checkListQuery validate', () => {
    expect(r.checkDecisionBody({ row_version: 1, decision: 'approved' }).ok).toBe(true);
    expect(r.checkDecisionBody({ row_version: 1, decision: 'withdrawn' }).ok).toBe(false);
    expect(r.checkDecisionBody({ decision: 'approved' }).ok).toBe(false);
    expect(r.checkListQuery({ status: 'pending', limit: '5' }).ok).toBe(true);
    expect(r.checkListQuery({ status: 'nope' }).ok).toBe(false);
    expect(r.checkWithdrawReason('  ').ok).toBe(false);
    expect(r.checkWithdrawReason('Delegation cancelled.').ok).toBe(true);
  });
});
