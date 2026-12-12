// Pure permission rule (FS-18, PERMISSIONS AR-01..AR-06): given the role_permissions rows of a role and a
// PERM id, which row is in force at a given instant? No I/O and no clock: the caller passes `now`.

export type StoredScopeKind = 'all' | 'brand' | 'stores' | 'own';

export interface PermissionRow {
  readonly roleCode: string;
  readonly permissionCode: string;
  readonly scopeKind: StoredScopeKind;
  readonly decision: 'allow' | 'deny';
  readonly effectiveFrom: Date;
}

export type PermissionVerdict =
  { readonly allowed: true; readonly scopeKind: StoredScopeKind } | { readonly allowed: false };

const DENY: PermissionVerdict = Object.freeze({ allowed: false as const });

/**
 * The row in force is the latest one for the role and PERM id whose `effectiveFrom` is not after `now`.
 * No row (an unknown role, an unseeded matrix, Store Head or Area Manager) denies: the rule fails closed.
 * A row that is not an explicit `allow` denies, and so does an unknown scope kind.
 */
export function decide(
  rows: readonly PermissionRow[],
  roleCode: string,
  permissionCode: string,
  now: Date,
): PermissionVerdict {
  let best: PermissionRow | undefined;
  for (const row of rows) {
    if (row.roleCode !== roleCode || row.permissionCode !== permissionCode) continue;
    if (row.effectiveFrom.getTime() > now.getTime()) continue;
    if (!best || row.effectiveFrom.getTime() > best.effectiveFrom.getTime()) best = row;
  }
  if (!best || best.decision !== 'allow') return DENY;
  if (!['all', 'brand', 'stores', 'own'].includes(best.scopeKind)) return DENY;
  return { allowed: true, scopeKind: best.scopeKind };
}
