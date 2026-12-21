import { Injectable } from '@nestjs/common';
import type { capabilitiesRules, permissionRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

interface RawRow {
  role_code: string;
  permission_code: string;
  scope_kind: permissionRules.StoredScopeKind;
  decision: 'allow' | 'deny';
  effective_from: Date;
}

interface RawDelegation {
  id: string;
  role_code: string;
  from_user_id: string;
  from_name: string;
  start_date: string;
  end_date: string;
  stored_status: 'requested' | 'cancelled';
  decision: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  from_role_now: string;
  from_status: string;
  to_status: string;
}

/**
 * The reads behind the capability block of `auth.me` (FS-27a). Read only, on every call, never cached (AR-08, DL-05).
 * The delegation read is a banner read of the rows FS-20 owns; the rule that decides which role counts stays in
 * `delegationRules` (through `DelegatedRolesRegistry`) and the banner rule in `capabilitiesRules`.
 */
@Injectable()
export class CapabilitiesRepository {
  /** Every role_permissions row of the given roles, in one query (the pure rule picks the row in force). */
  async rowsForRoles(
    tx: Transaction,
    roles: readonly string[],
  ): Promise<permissionRules.PermissionRow[]> {
    assertTransaction(tx, 'CapabilitiesRepository.rowsForRoles');
    const rows = await tx.$queryRaw<RawRow[]>`
      select role_code, permission_code, scope_kind, decision, effective_from
      from role_permissions where role_code = any(${[...roles]}::text[])`;
    return rows.map((r) => ({
      roleCode: r.role_code,
      permissionCode: r.permission_code,
      scopeKind: r.scope_kind,
      decision: r.decision,
      effectiveFrom: r.effective_from,
    }));
  }

  /** The caller's own FLAG-001 value (a column of the user, never a role; AMB-14). */
  async execomFlag(tx: Transaction, userId: string): Promise<boolean> {
    assertTransaction(tx, 'CapabilitiesRepository.execomFlag');
    const r = await tx.$queryRaw<{ execom_officer: boolean }[]>`
      select execom_officer from users where id = ${userId}`;
    return r[0]?.execom_officer === true;
  }

  /** The delegations that name the user as delegate and cover `today` (the pure rule decides which one is shown). */
  async heldDelegations(
    tx: Transaction,
    userId: string,
    today: string,
  ): Promise<capabilitiesRules.HeldDelegation[]> {
    assertTransaction(tx, 'CapabilitiesRepository.heldDelegations');
    const r = await tx.$queryRaw<RawDelegation[]>`
      select d.id, d.role_code, d.from_user_id, f.short_name as from_name,
             to_char(d.start_date, 'YYYY-MM-DD') as start_date, to_char(d.end_date, 'YYYY-MM-DD') as end_date,
             d.status as stored_status, a.status as decision,
             f.role_code as from_role_now, f.status as from_status, t.status as to_status
      from delegations d
      join approval_requests a on a.kind = 'DELEGATION' and a.subject_type = 'delegation' and a.subject_id = d.id
      join users f on f.id = d.from_user_id
      join users t on t.id = d.to_user_id
      where d.to_user_id = ${userId} and d.start_date <= ${today}::date and d.end_date >= ${today}::date`;
    return r.map((x) => ({
      delegationId: x.id,
      roleCode: x.role_code,
      delegatorUserId: x.from_user_id,
      delegatorName: x.from_name,
      startDate: x.start_date,
      endDate: x.end_date,
      storedStatus: x.stored_status,
      decision: x.decision,
      fromRoleNow: x.from_role_now,
      fromActive: x.from_status === 'active',
      toActive: x.to_status === 'active',
    }));
  }
}
