import { errors, scope as scopes } from '@tdms/shared';

/**
 * A record outside the caller's scope answers NOT_FOUND, the same as an unknown id, so its existence is
 * not revealed (API-CONTRACT section 4, AR-05). Repositories return `null` for a record that is missing or
 * outside the scope; the service calls this on the result.
 */
export function requireInScope<T>(record: T | null | undefined): T {
  if (record === null || record === undefined) throw errors.notFound();
  return record;
}

/**
 * A filter that names a user or stores outside the caller's scope answers NOT_IN_SCOPE (API-CONTRACT
 * section 4, AR-06). A filter that names nothing is fine: the repository narrows it to the scope.
 */
export function assertFilterInScope(
  scope: scopes.Scope,
  filter: { userId?: string | null; locationIds?: readonly string[] | null },
): void {
  if (!scopes.filterInScope(scope, filter)) throw errors.notInScope();
}
