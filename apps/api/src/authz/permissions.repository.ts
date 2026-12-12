import { Injectable } from '@nestjs/common';
import type { permissionRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

interface Raw {
  role_code: string;
  permission_code: string;
  scope_kind: permissionRules.StoredScopeKind;
  decision: 'allow' | 'deny';
  effective_from: Date;
}

/** The only code that reads role_permissions (ENT-026). Read on every request, never cached (AR-08). */
@Injectable()
export class PermissionsRepository {
  /** Every row for one role and PERM id; the pure rule picks the one in force. */
  async rowsFor(
    tx: Transaction,
    roleCode: string,
    permissionCode: string,
  ): Promise<permissionRules.PermissionRow[]> {
    assertTransaction(tx, 'PermissionsRepository.rowsFor');
    const rows = await tx.$queryRaw<Raw[]>`
      select role_code, permission_code, scope_kind, decision, effective_from
      from role_permissions
      where role_code = ${roleCode} and permission_code = ${permissionCode}`;
    return rows.map((r) => ({
      roleCode: r.role_code,
      permissionCode: r.permission_code,
      scopeKind: r.scope_kind,
      decision: r.decision,
      effectiveFrom: r.effective_from,
    }));
  }
}
