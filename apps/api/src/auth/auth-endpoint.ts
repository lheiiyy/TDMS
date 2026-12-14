import { Public, SessionOnly } from '../authz/perm.decorator.js';

/**
 * FS-14 names for the two markers of the auth routes. FS-18 moved the markers to `authz/perm.decorator.ts`
 * (`@Public`, `@SessionOnly`, `@Perm`) and made the session check global (AuthzGuard). The public auth
 * routes are sign-in (Leo's OK, issue #103) and the two FS-17 password reset routes (issue #164); sign-out,
 * me and change-password need a session and no PERM id (plan L3). The registry test lists them.
 */
export const PublicAuthEndpoint = Public;
export const SessionOnlyEndpoint = SessionOnly;
