// Scope of a list read (FS-09, DATA-MODEL §8). Neutral on purpose: only the explicit `all` value
// exists now. The real scopes (own, team, area) belong to the permission slices (FS-18). Pure: no I/O.

/** Every record the caller's role may read, with no narrowing. Must be written out explicitly. */
export interface AllScope {
  readonly kind: 'all';
}

export type Scope = AllScope;

export const SCOPE_ALL: AllScope = Object.freeze({ kind: 'all' as const });

/** Runtime refusal for a missing, empty or unknown scope (a list without a scope cannot be written). */
export function assertScope(scope: unknown): asserts scope is Scope {
  if (typeof scope !== 'object' || scope === null)
    throw new Error('A list read needs a scope; none was given.');
  const kind = (scope as { kind?: unknown }).kind;
  if (kind !== 'all') throw new Error('A list read needs a known scope; got an unknown kind.');
}
