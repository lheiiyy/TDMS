// Pure rules for the capability block of `auth.me` and sign-in (FS-27a; API-CONTRACT section 12). No I/O and no clock:
// the caller passes verdicts and delegation data already read.

import { DELEGABLE_ROLES, derivedState } from './delegation-rules.js';
import type { PermissionVerdict, StoredScopeKind } from './permission-rules.js';

/** One allowed PERM id with the widest scope kind the user holds for it (L3 option A: denied ids are absent). */
export interface Capability {
  readonly perm: string;
  readonly scope: StoredScopeKind;
}

const WIDTH: Record<StoredScopeKind, number> = { own: 1, stores: 2, brand: 3, all: 4 };

/** The verdicts of one PERM id, one per held role (own role plus active delegated roles). */
export interface PermVerdicts {
  readonly perm: string;
  readonly verdicts: readonly PermissionVerdict[];
}

/** The widest allowed verdict of one PERM id, or null when none of the held roles allows it. */
export function widest(verdicts: readonly PermissionVerdict[]): StoredScopeKind | null {
  let best: StoredScopeKind | null = null;
  for (const v of verdicts) {
    if (!v.allowed) continue;
    if (best === null || WIDTH[v.scopeKind] > WIDTH[best]) best = v.scopeKind;
  }
  return best;
}

/** The allowed capabilities, in the order given (the PERM id order of the matrix). Empty when nothing is allowed. */
export function capabilityList(rows: readonly PermVerdicts[]): Capability[] {
  const out: Capability[] = [];
  for (const row of rows) {
    const scope = widest(row.verdicts);
    if (scope !== null) out.push({ perm: row.perm, scope });
  }
  return out;
}

/** The widest scope kind over a capability list; `null` when the list is empty. */
export function widestScope(list: readonly Capability[]): StoredScopeKind | null {
  return widest(list.map((c) => ({ allowed: true as const, scopeKind: c.scope })));
}

/** A delegation held by the user, with the facts the banner shows. */
export interface HeldDelegation {
  readonly delegationId: string;
  readonly roleCode: string;
  readonly delegatorUserId: string;
  readonly delegatorName: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly storedStatus: 'requested' | 'cancelled';
  readonly decision: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  /** The delegator's role now and whether both users are active (DL-08, fail closed). */
  readonly fromRoleNow: string;
  readonly fromActive: boolean;
  readonly toActive: boolean;
}

export interface ActingAs {
  readonly delegation_id: string;
  readonly role: string;
  readonly delegator: { readonly user_id: string; readonly short_name: string };
  readonly until: string;
}

/**
 * In force today: the one delegation rule (`derivedState` is `active`) plus the DL-08 fail-closed checks of
 * `delegationRules.delegatedRoles`, so the banner and the effective roles can never disagree.
 */
function inForce(d: HeldDelegation, today: string): boolean {
  return (
    derivedState(d, today) === 'active' &&
    d.fromActive &&
    d.toActive &&
    (DELEGABLE_ROLES as readonly string[]).includes(d.roleCode) &&
    d.fromRoleNow === d.roleCode
  );
}

/**
 * The delegation shown in the banner, or null when none is in force today. When several are in force the one with the
 * latest end date wins, then the lowest id, so the answer is stable. Ended, future, cancelled, rejected, withdrawn,
 * pending and inactive-user delegations are ignored (the same conditions as `delegationRules.delegatedRoles`).
 */
export function actingAs(rows: readonly HeldDelegation[], today: string): ActingAs | null {
  let best: HeldDelegation | null = null;
  for (const d of rows) {
    if (!inForce(d, today)) continue;
    if (
      best === null ||
      d.endDate > best.endDate ||
      (d.endDate === best.endDate && d.delegationId < best.delegationId)
    )
      best = d;
  }
  if (best === null) return null;
  return {
    delegation_id: best.delegationId,
    role: best.roleCode,
    delegator: { user_id: best.delegatorUserId, short_name: best.delegatorName },
    until: best.endDate,
  };
}
