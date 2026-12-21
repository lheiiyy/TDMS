import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as r from './delegation-rules.js';

const eq = (a: unknown, b: unknown) => assert.deepStrictEqual(a, b);
const own = (code: string): r.HeldRole[] => [{ code, delegated: false }];
const req = (over: Partial<Parameters<typeof r.checkRequest>[0]> = {}) =>
  r.checkRequest({
    requesterId: 'USR-0001',
    requesterOwnRole: 'manager',
    requesterRoles: own('manager'),
    requestedRole: null,
    delegateId: 'USR-0002',
    delegateRole: 'supervisor',
    delegateActive: true,
    startDate: '2026-12-22',
    endDate: '2026-12-31',
    existing: [],
    ...over,
  });
const reason = (v: r.RequestVerdict) => (v.allowed ? 'OK' : v.reason);

describe('delegation rules: body', () => {
  it('accepts a full body and defaults the role to null', () => {
    const c = r.checkRequestBody({
      to_user_id: 'USR-0002',
      start_date: '2026-12-22',
      end_date: '2026-12-31',
      reason: ' Leave ',
    });
    assert.ok(c.ok);
    if (c.ok)
      eq(c.value, {
        toUserId: 'USR-0002',
        roleCode: null,
        startDate: '2026-12-22',
        endDate: '2026-12-31',
        reason: 'Leave',
      });
  });
  it('requires the end date, the reason and the delegate; refuses unknown keys and FLAG-001 or admin as role', () => {
    const c = r.checkRequestBody({ start_date: '2026-12-22', role_code: 'admin', x: 1 });
    assert.ok(!c.ok);
    if (!c.ok) {
      const paths = c.fields.map((f) => f.path).sort();
      eq(paths, ['end_date', 'reason', 'role_code', 'to_user_id', 'x']);
    }
    assert.ok(
      !r.checkRequestBody({
        to_user_id: 'USR-0002',
        role_code: 'FLAG-001',
        start_date: '2026-12-22',
        end_date: '2026-12-23',
        reason: 'a',
      }).ok,
    );
    assert.ok(
      !r.checkRequestBody({
        to_user_id: 'USR-0002',
        start_date: '2026-02-30',
        end_date: '2026-03-01',
        reason: 'a',
      }).ok,
    );
  });
});

describe('delegation rules: dates (CD-24, plan L3)', () => {
  const d = (startDate: string, endDate: string, today = '2026-12-21') =>
    r.checkDates({ today, startDate, endDate, maxDays: 30 }).map((p) => p.path);
  it('start yesterday refused, today allowed', () => {
    eq(d('2026-12-20', '2026-12-25'), ['start_date']);
    eq(d('2026-12-21', '2026-12-25'), []);
  });
  it('end before start refused; same day allowed', () => {
    eq(d('2026-12-22', '2026-12-21'), ['end_date']);
    eq(d('2026-12-22', '2026-12-22'), []);
  });
  it('30 days both ends counted allowed, 31 refused', () => {
    eq(d('2027-01-01', '2027-01-30'), []);
    eq(d('2027-01-01', '2027-01-31'), ['end_date']);
    eq(r.lengthInDays('2027-01-01', '2027-01-30'), 30);
    eq(r.latestEnd('2027-01-01', 30), '2027-01-30');
  });
  it('the limit follows the setting', () => {
    eq(
      r.checkDates({
        today: '2026-12-21',
        startDate: '2026-12-21',
        endDate: '2026-12-23',
        maxDays: 2,
      }).length,
      1,
    );
  });
});

describe('delegation rules: request checks (DL-01, DL-07, AMB-14)', () => {
  it('a Manager may delegate to a lower role', () =>
    eq(req(), { allowed: true, roleCode: 'manager' }));
  it('Officer, Admin, Store Head and Area Manager may not request', () => {
    for (const role of ['officer', 'admin', 'storehead', 'areamanager'])
      eq(reason(req({ requesterOwnRole: role, requesterRoles: own(role) })), 'REQUESTER_ROLE');
  });
  it('a role held only by delegation is never passed on (no re-delegation)', () => {
    eq(
      reason(
        req({
          requesterOwnRole: 'officer',
          requesterRoles: [
            { code: 'officer', delegated: false },
            { code: 'supervisor', delegated: true },
          ],
          requestedRole: 'supervisor',
        }),
      ),
      'RE_DELEGATION',
    );
    eq(
      reason(
        req({
          requesterOwnRole: 'supervisor',
          requesterRoles: [
            { code: 'supervisor', delegated: false },
            { code: 'manager', delegated: true },
          ],
          requestedRole: 'manager',
          delegateRole: 'officer',
        }),
      ),
      'RE_DELEGATION',
    );
  });
  it('a role other than the requester own role is refused', () => {
    eq(reason(req({ requestedRole: 'senior' })), 'ROLE_NOT_OWN');
  });
  it('the delegate is not the requester, is active and has a lower role', () => {
    eq(reason(req({ delegateId: 'USR-0001' })), 'DELEGATE_IS_SELF');
    eq(reason(req({ delegateActive: false })), 'DELEGATE_INACTIVE');
    eq(reason(req({ delegateRole: 'manager' })), 'DELEGATE_NOT_LOWER');
    eq(reason(req({ delegateRole: 'admin' })), 'DELEGATE_NOT_LOWER');
    eq(reason(req({ delegateRole: 'storehead' })), 'DELEGATE_NOT_LOWER');
  });
  it('overlap with a pending or approved delegation refused; adjacent dates and dead ones allowed', () => {
    const ex = (
      startDate: string,
      endDate: string,
      storedStatus: r.StoredStatus,
      decision: r.Decision,
    ): r.OtherDelegation => ({ startDate, endDate, storedStatus, decision });
    eq(
      reason(req({ existing: [ex('2026-12-25', '2027-01-05', 'requested', 'pending')] })),
      'OVERLAP',
    );
    eq(
      reason(req({ existing: [ex('2026-12-31', '2027-01-05', 'requested', 'approved')] })),
      'OVERLAP',
    );
    eq(reason(req({ existing: [ex('2027-01-01', '2027-01-05', 'requested', 'approved')] })), 'OK');
    eq(reason(req({ existing: [ex('2026-12-10', '2026-12-21', 'requested', 'approved')] })), 'OK');
    for (const [s, d] of [
      ['cancelled', 'approved'],
      ['requested', 'rejected'],
      ['requested', 'withdrawn'],
    ] as const)
      eq(reason(req({ existing: [ex('2026-12-25', '2026-12-30', s, d)] })), 'OK');
  });
});

describe('delegation rules: effective roles from dates (DL-03, DL-04, DL-08)', () => {
  const row = (over: Partial<r.DelegationFacts> = {}): r.DelegationFacts => ({
    roleCode: 'supervisor',
    startDate: '2026-12-22',
    endDate: '2026-12-24',
    storedStatus: 'requested',
    decision: 'approved',
    fromRoleNow: 'supervisor',
    fromActive: true,
    toActive: true,
    ...over,
  });
  it('day before start none, start and end days active, day after end none', () => {
    eq(r.delegatedRoles([row()], '2026-12-21'), []);
    eq(r.delegatedRoles([row()], '2026-12-22'), ['supervisor']);
    eq(r.delegatedRoles([row()], '2026-12-24'), ['supervisor']);
    eq(r.delegatedRoles([row()], '2026-12-25'), []);
  });
  it('derived states', () => {
    eq(r.derivedState(row(), '2026-12-21'), 'scheduled');
    eq(r.derivedState(row(), '2026-12-23'), 'active');
    eq(r.derivedState(row(), '2026-12-25'), 'ended');
    eq(r.derivedState(row({ decision: 'pending' }), '2026-12-23'), 'pending');
    eq(r.derivedState(row({ storedStatus: 'cancelled' }), '2026-12-23'), 'cancelled');
  });
  it('cancelled, rejected, withdrawn and pending give nothing', () => {
    eq(r.delegatedRoles([row({ storedStatus: 'cancelled' })], '2026-12-23'), []);
    for (const decision of ['rejected', 'withdrawn', 'pending'] as const)
      eq(r.delegatedRoles([row({ decision })], '2026-12-23'), []);
  });
  it('a deactivated party, a changed delegator role and FLAG-001 or admin give nothing', () => {
    eq(r.delegatedRoles([row({ fromActive: false })], '2026-12-23'), []);
    eq(r.delegatedRoles([row({ toActive: false })], '2026-12-23'), []);
    eq(r.delegatedRoles([row({ fromRoleNow: 'officer' })], '2026-12-23'), []);
    eq(
      r.delegatedRoles([row({ roleCode: 'FLAG-001', fromRoleNow: 'FLAG-001' })], '2026-12-23'),
      [],
    );
    eq(r.delegatedRoles([row({ roleCode: 'admin', fromRoleNow: 'admin' })], '2026-12-23'), []);
  });
  it('effective roles: own first, delegated marked, no duplicate of the own role', () => {
    eq(r.effectiveRoles('officer', ['supervisor']), [
      { code: 'officer', delegated: false },
      { code: 'supervisor', delegated: true },
    ]);
    eq(r.effectiveRoles('manager', ['manager']), [{ code: 'manager', delegated: false }]);
  });
});

describe('delegation rules: cancel, end, list', () => {
  it('only the requester cancels, and a cancelled one is final', () => {
    eq(r.mayCancel({ actorId: 'U', fromUserId: 'U', storedStatus: 'requested' }), true);
    eq(r.mayCancel({ actorId: 'V', fromUserId: 'U', storedStatus: 'requested' }), false);
    eq(r.mayCancel({ actorId: 'U', fromUserId: 'U', storedStatus: 'cancelled' }), false);
  });
  it('only an Admin ends', () => {
    eq(r.mayEnd({ actorRole: 'admin', storedStatus: 'requested' }), true);
    eq(r.mayEnd({ actorRole: 'manager', storedStatus: 'requested' }), false);
    eq(r.mayEnd({ actorRole: 'admin', storedStatus: 'cancelled' }), false);
  });
  it('the reason body needs row_version and reason', () => {
    assert.ok(r.checkReasonBody({ row_version: 1, reason: 'x' }).ok);
    assert.ok(!r.checkReasonBody({ row_version: 1 }).ok);
    assert.ok(!r.checkReasonBody({ reason: 'x' }).ok);
  });
  it('list query', () => {
    assert.ok(r.checkListQuery({ limit: '10' }).ok);
    assert.ok(!r.checkListQuery({ limit: '0' }).ok);
  });
});
