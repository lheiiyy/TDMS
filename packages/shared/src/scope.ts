// Scope of a read (FS-09 PR 3, FS-18; DATA-MODEL §8, PERMISSIONS §2). The scope kind comes from the
// permission matrix (`role_permissions.scope_kind`) and the user's own data; a request never names it.
// Pure: no I/O, no clock.

/** Every record the caller's role may read, with no narrowing. Must be written out explicitly. */
export interface AllScope {
  readonly kind: 'all';
}

/** Only records that belong to this user (for example visits the user logged). */
export interface OwnScope {
  readonly kind: 'own';
  readonly userId: string;
}

/** Only records of these stores (location ids). An empty list means nothing is in scope. */
export interface StoresScope {
  readonly kind: 'stores';
  readonly locationIds: readonly string[];
}

export type Scope = AllScope | OwnScope | StoresScope;

export const SCOPE_ALL: AllScope = Object.freeze({ kind: 'all' as const });

const nonEmptyText = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** Runtime refusal for a missing, empty or unknown scope (a list without a scope cannot be written). */
export function assertScope(scope: unknown): asserts scope is Scope {
  if (typeof scope !== 'object' || scope === null)
    throw new Error('A list read needs a scope; none was given.');
  const s = scope as { kind?: unknown; userId?: unknown; locationIds?: unknown };
  if (s.kind === 'all') return;
  if (s.kind === 'own') {
    if (!nonEmptyText(s.userId)) throw new Error('An own scope needs a user id.');
    return;
  }
  if (s.kind === 'stores') {
    if (!Array.isArray(s.locationIds) || !s.locationIds.every(nonEmptyText))
      throw new Error('A stores scope needs a list of location ids.');
    return;
  }
  throw new Error('A list read needs a known scope; got an unknown kind.');
}

/**
 * Builds the scope of the signed-in user from the scope kind the matrix allowed. `brand` has no
 * implementation yet and is refused (fail closed); `stores` needs the user's location ids from the
 * assignment data (FS-21), so a caller without them is refused instead of widened.
 */
export function scopeFor(
  scopeKind: string,
  user: { userId: string; locationIds?: readonly string[] },
): Scope {
  if (scopeKind === 'all') return SCOPE_ALL;
  if (scopeKind === 'own') {
    const s: OwnScope = Object.freeze({ kind: 'own' as const, userId: user.userId });
    assertScope(s);
    return s;
  }
  if (scopeKind === 'stores') {
    if (!user.locationIds) throw new Error('A stores scope needs the user location ids.');
    const s: StoresScope = Object.freeze({
      kind: 'stores' as const,
      locationIds: Object.freeze([...user.locationIds]),
    });
    assertScope(s);
    return s;
  }
  throw new Error(`Scope kind "${scopeKind}" is not supported.`);
}

/** Is a record that belongs to `owner` and to `locationId` inside the scope? Same rule as the SQL filter. */
export function inScope(
  scope: Scope,
  record: { ownerId?: string | null; locationId?: string | null },
): boolean {
  assertScope(scope);
  if (scope.kind === 'all') return true;
  if (scope.kind === 'own') return record.ownerId === scope.userId;
  return record.locationId != null && scope.locationIds.includes(record.locationId);
}

/** Does a filter that names a user or stores stay inside the scope? An empty filter always does. */
export function filterInScope(
  scope: Scope,
  filter: { userId?: string | null; locationIds?: readonly string[] | null },
): boolean {
  assertScope(scope);
  if (scope.kind === 'all') return true;
  if (scope.kind === 'own') return filter.userId == null || filter.userId === scope.userId;
  return (filter.locationIds ?? []).every((id) => scope.locationIds.includes(id));
}
