import { Injectable } from '@nestjs/common';
import type { delegationRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** One delegation with its request's decision (API-CONTRACT 8.2 fields only), before the state is derived. */
export interface DelegationRow {
  id: string;
  from_user_id: string;
  to_user_id: string;
  role_code: string;
  start_date: string;
  end_date: string;
  reason: string;
  stored_status: delegationRules.StoredStatus;
  approval_id: string;
  decision: delegationRules.Decision;
  row_version: number;
  created_at: string;
  /** The delegator's role now (users.role_code); used by the rules, not shown. */
  from_role_now: string;
}

/** The user columns the delegation rules need. */
export interface UserFacts {
  id: string;
  hr_employee_no: string;
  role_code: string;
  status: string;
}

const TS = (c: string): string =>
  `to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const COLUMNS = `d.id, d.from_user_id, d.to_user_id, d.role_code,
  to_char(d.start_date, 'YYYY-MM-DD') as start_date, to_char(d.end_date, 'YYYY-MM-DD') as end_date,
  d.reason, d.status as stored_status, a.id as approval_id, a.status as decision, d.row_version,
  ${TS('d.created_at')} as created_at, f.role_code as from_role_now`;
const FROM = `delegations d
  join approval_requests a on a.kind = 'DELEGATION' and a.subject_type = 'delegation' and a.subject_id = d.id
  join users f on f.id = d.from_user_id`;

/** Who may see which rows (the service passes the caller; Admin sees all). */
export interface Visibility {
  userId: string;
  all: boolean;
  /** Requester roles whose pending requests this caller approves (DL-02). */
  approverOf: readonly string[];
}

/** The only SQL of delegations (FS-20). There is no delete method: a delegation is never removed (DATA-MODEL: Delete X). */
@Injectable()
export class DelegationsRepository {
  async getUser(tx: Transaction, id: string): Promise<UserFacts | null> {
    assertTransaction(tx, 'DelegationsRepository.getUser');
    const r = await tx.$queryRaw<UserFacts[]>`
      select id, hr_employee_no, role_code, status from users where id = ${id}`;
    return r[0] ?? null;
  }

  /** Locks the requester's user row, so two requests of one person never check their overlap at once. */
  async lockUser(tx: Transaction, id: string): Promise<void> {
    assertTransaction(tx, 'DelegationsRepository.lockUser');
    await tx.$queryRaw`select id from users where id = ${id} for update`;
  }

  async insert(
    tx: Transaction,
    row: {
      id: string;
      fromUserId: string;
      toUserId: string;
      roleCode: string;
      startDate: string;
      endDate: string;
      reason: string;
    },
  ): Promise<void> {
    assertTransaction(tx, 'DelegationsRepository.insert');
    await tx.$executeRaw`
      insert into delegations (id, from_user_id, to_user_id, role_code, start_date, end_date, reason, created_by, updated_by)
      values (${row.id}, ${row.fromUserId}, ${row.toUserId}, ${row.roleCode}, ${row.startDate}::date, ${row.endDate}::date, ${row.reason}, ${row.fromUserId}, ${row.fromUserId})`;
  }

  /** The requester's other delegations, for the overlap rule (DL-01). */
  async othersOf(tx: Transaction, fromUserId: string): Promise<delegationRules.OtherDelegation[]> {
    assertTransaction(tx, 'DelegationsRepository.othersOf');
    const r = await tx.$queryRaw<
      {
        start_date: string;
        end_date: string;
        stored_status: delegationRules.StoredStatus;
        decision: delegationRules.Decision;
      }[]
    >`
      select to_char(d.start_date, 'YYYY-MM-DD') as start_date, to_char(d.end_date, 'YYYY-MM-DD') as end_date,
             d.status as stored_status, a.status as decision
      from delegations d
      join approval_requests a on a.kind = 'DELEGATION' and a.subject_type = 'delegation' and a.subject_id = d.id
      where d.from_user_id = ${fromUserId}`;
    return r.map((x) => ({
      startDate: x.start_date,
      endDate: x.end_date,
      storedStatus: x.stored_status,
      decision: x.decision,
    }));
  }

  /** The row and its lock (on the delegation only). */
  async getForUpdate(tx: Transaction, id: string): Promise<DelegationRow | null> {
    assertTransaction(tx, 'DelegationsRepository.getForUpdate');
    const r = await tx.$queryRawUnsafe<DelegationRow[]>(
      `select ${COLUMNS} from ${FROM} where d.id = $1 for update of d`,
      id,
    );
    return r[0] ?? null;
  }

  async get(tx: Transaction, id: string): Promise<DelegationRow | null> {
    assertTransaction(tx, 'DelegationsRepository.get');
    const r = await tx.$queryRawUnsafe<DelegationRow[]>(
      `select ${COLUMNS} from ${FROM} where d.id = $1`,
      id,
    );
    return r[0] ?? null;
  }

  async getVisible(tx: Transaction, id: string, v: Visibility): Promise<DelegationRow | null> {
    assertTransaction(tx, 'DelegationsRepository.getVisible');
    const params: unknown[] = [id];
    const r = await tx.$queryRawUnsafe<DelegationRow[]>(
      `select ${COLUMNS} from ${FROM} where d.id = $1 and ${visible(v, params)}`,
      ...params,
    );
    return r[0] ?? null;
  }

  /**
   * Every delegation of a user (as delegator or delegate) that is not cancelled and has not run out on `today`,
   * locked for update (FS-36; DL-08). The service derives which of them are pending, scheduled or active.
   */
  async openForUser(tx: Transaction, userId: string, today: string): Promise<DelegationRow[]> {
    assertTransaction(tx, 'DelegationsRepository.openForUser');
    return tx.$queryRawUnsafe<DelegationRow[]>(
      `select ${COLUMNS} from ${FROM}
       where (d.from_user_id = $1 or d.to_user_id = $1) and d.status = 'requested' and d.end_date >= $2::date
       order by d.id for update of d`,
      userId,
      today,
    );
  }

  /** Marks a delegation cancelled with `row_version` plus 1; the new version, or null when stale or already cancelled. */
  async cancel(
    tx: Transaction,
    r: { id: string; rowVersion: number; by: string },
  ): Promise<number | null> {
    assertTransaction(tx, 'DelegationsRepository.cancel');
    const rows = await tx.$queryRaw<{ row_version: number }[]>`
      update delegations
      set status = 'cancelled', updated_at = now(), updated_by = ${r.by}, row_version = row_version + 1
      where id = ${r.id} and row_version = ${r.rowVersion} and status = 'requested'
      returning row_version`;
    return rows[0]?.row_version ?? null;
  }

  /** Newest first by (created_at desc, id desc). */
  async page(
    tx: Transaction,
    q: delegationRules.DelegationListQuery,
    v: Visibility,
  ): Promise<DelegationRow[]> {
    assertTransaction(tx, 'DelegationsRepository.page');
    const params: unknown[] = [];
    const where: string[] = [visible(v, params)];
    if (q.after) {
      params.push(q.after.at, q.after.id);
      where.push(`(d.created_at, d.id) < ($${params.length - 1}::timestamptz, $${params.length})`);
    }
    params.push(q.limit + 1);
    return tx.$queryRawUnsafe<DelegationRow[]>(
      `select ${COLUMNS} from ${FROM} where ${where.join(' and ')}
       order by d.created_at desc, d.id desc limit $${params.length}`,
      ...params,
    );
  }

  /**
   * The facts of the delegations that give `toUserId` a role on `today` (the dates are the filter; the rule in
   * `delegationRules.delegatedRoles` decides). Read on every request, never cached (DL-05).
   */
  async factsFor(
    tx: Transaction,
    toUserId: string,
    today: string,
  ): Promise<delegationRules.DelegationFacts[]> {
    assertTransaction(tx, 'DelegationsRepository.factsFor');
    const r = await tx.$queryRaw<
      {
        role_code: string;
        start_date: string;
        end_date: string;
        stored_status: delegationRules.StoredStatus;
        decision: delegationRules.Decision;
        from_role_now: string;
        from_status: string;
        to_status: string;
      }[]
    >`
      select d.role_code, to_char(d.start_date, 'YYYY-MM-DD') as start_date, to_char(d.end_date, 'YYYY-MM-DD') as end_date,
             d.status as stored_status, a.status as decision,
             f.role_code as from_role_now, f.status as from_status, t.status as to_status
      from delegations d
      join approval_requests a on a.kind = 'DELEGATION' and a.subject_type = 'delegation' and a.subject_id = d.id
      join users f on f.id = d.from_user_id
      join users t on t.id = d.to_user_id
      where d.to_user_id = ${toUserId} and d.start_date <= ${today}::date and d.end_date >= ${today}::date`;
    return r.map((x) => ({
      roleCode: x.role_code,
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

/** The SQL condition of a visibility rule; adds its values to `params`. */
function visible(v: Visibility, params: unknown[]): string {
  if (v.all) return 'true';
  params.push(v.userId);
  const me = `$${params.length}`;
  const parts = [`d.from_user_id = ${me}`, `d.to_user_id = ${me}`];
  if (v.approverOf.length > 0) {
    params.push([...v.approverOf]);
    parts.push(`(d.from_user_id <> ${me} and f.role_code = any($${params.length}::text[]))`);
  }
  return `(${parts.join(' or ')})`;
}
