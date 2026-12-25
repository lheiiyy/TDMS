import { Injectable } from '@nestjs/common';
import type { matrixAdminRules, permissionRules } from '@tdms/shared';
import { lockGuardedUsers } from '../auth/guarded-users.repository.js';
import { assertTransaction, type Transaction } from '../database/transaction.js';

interface RawRow {
  id: string;
  role_code: string;
  permission_code: string;
  scope_kind: permissionRules.StoredScopeKind;
  decision: 'allow' | 'deny';
  effective_from: Date;
}

export interface NewCell {
  id: string;
  roleCode: string;
  permissionCode: string;
  decision: 'allow' | 'deny';
  scopeKind: permissionRules.StoredScopeKind;
  effectiveFrom: Date;
  supersedesId: string | null;
  createdBy: string;
}

export interface FlagRow {
  id: string;
  status: 'active' | 'deactivated';
  execomOfficer: boolean;
  rowVersion: number;
}

/** The SQLSTATE of a failed raw query, wherever the client put it; undefined if none. */
function sqlStateOf(e: unknown): string | undefined {
  const seen = new Set<unknown>();
  const walk = (x: unknown, depth: number): string | undefined => {
    if (x === null || typeof x !== 'object' || depth > 6 || seen.has(x)) return undefined;
    seen.add(x);
    const o = x as Record<string, unknown>;
    for (const k of ['originalCode', 'sqlState', 'code']) {
      const v = o[k];
      if (typeof v === 'string' && /^[0-9]{2}[0-9A-Z]{3}$/.test(v)) return v;
    }
    for (const k of ['meta', 'driverAdapterError', 'cause', 'error', 'kind']) {
      const r = walk(o[k], depth + 1);
      if (r) return r;
    }
    return undefined;
  };
  return walk(e, 0);
}

/**
 * The only SQL of the matrix editor and the EXECom flag (FS-22; ENT-026, ENT-024). `role_permissions` stays
 * insert-only: an edit is a new row that supersedes the row in force (migration 0008).
 */
@Injectable()
export class MatrixAdminRepository {
  /** Every role_permissions row of the five matrix roles; the pure rule picks the cells in force. */
  async matrixRows(tx: Transaction): Promise<matrixAdminRules.StoredRow[]> {
    assertTransaction(tx, 'MatrixAdminRepository.matrixRows');
    const rows = await tx.$queryRaw<RawRow[]>`
      select id, role_code, permission_code, scope_kind, decision, effective_from
      from role_permissions
      where role_code in ('officer', 'supervisor', 'manager', 'senior', 'admin')`;
    return rows.map((r) => ({
      id: r.id,
      roleCode: r.role_code,
      permissionCode: r.permission_code,
      decision: r.decision,
      scopeKind: r.scope_kind,
      effectiveFrom: r.effective_from,
    }));
  }

  /**
   * Inserts one superseding row. 'duplicate' when the unique keys refuse it (the same cell at the same instant,
   * or a row already superseded); the caller then rolls the whole transaction back.
   */
  async insertCell(tx: Transaction, c: NewCell): Promise<'ok' | 'duplicate'> {
    assertTransaction(tx, 'MatrixAdminRepository.insertCell');
    try {
      await tx.$executeRaw`
        insert into role_permissions
          (id, role_code, permission_code, scope_kind, decision, effective_from, supersedes_id, created_by)
        values (${c.id}, ${c.roleCode}, ${c.permissionCode}, ${c.scopeKind}, ${c.decision},
          ${c.effectiveFrom}, ${c.supersedesId}, ${c.createdBy})`;
      return 'ok';
    } catch (e) {
      if (sqlStateOf(e) === '23505') return 'duplicate';
      throw e;
    }
  }

  async countActiveAdmins(tx: Transaction): Promise<number> {
    assertTransaction(tx, 'MatrixAdminRepository.countActiveAdmins');
    const r = await tx.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from users where role_code = 'admin' and status = 'active'`;
    return r[0]?.n ?? 0;
  }

  /** The user row of a flag change, locked until the transaction ends. */
  async lockUser(tx: Transaction, id: string): Promise<FlagRow | null> {
    assertTransaction(tx, 'MatrixAdminRepository.lockUser');
    const r = await tx.$queryRaw<
      {
        id: string;
        status: 'active' | 'deactivated';
        execom_officer: boolean;
        row_version: number;
      }[]
    >`select id, status, execom_officer, row_version from users where id = ${id} for update`;
    const u = r[0];
    return u
      ? { id: u.id, status: u.status, execomOfficer: u.execom_officer, rowVersion: u.row_version }
      : null;
  }

  /**
   * The ids of the active FLAG-001 holders, locked so two clears cannot both pass the last-holder rule. It uses
   * the one lock order shared with user administration (the active Admins and holders together, in id order).
   */
  async lockActiveHolders(tx: Transaction): Promise<string[]> {
    assertTransaction(tx, 'MatrixAdminRepository.lockActiveHolders');
    return (await lockGuardedUsers(tx)).execomHolders;
  }

  /** Sets the flag when the row version still matches; returns the new version, or null when it is stale. */
  async setFlag(
    tx: Transaction,
    id: string,
    value: boolean,
    rowVersion: number,
    actorId: string,
  ): Promise<number | null> {
    assertTransaction(tx, 'MatrixAdminRepository.setFlag');
    const r = await tx.$queryRaw<{ row_version: number }[]>`
      update users
      set execom_officer = ${value}, row_version = row_version + 1, updated_at = now(), updated_by = ${actorId}
      where id = ${id} and row_version = ${rowVersion}
      returning row_version`;
    return r[0]?.row_version ?? null;
  }
}
