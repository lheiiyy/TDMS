import { applyDecorators, SetMetadata } from '@nestjs/common';
import { permissionMatrix } from '@tdms/shared';
import { AUTH_ENDPOINT_KEY, type AuthEndpointMeta } from '../auth/auth-endpoint-meta.js';

/**
 * The three route markers (FS-18, request item 3). Every controller route carries exactly one; a route
 * with no marker is refused by the global AuthzGuard. They share the FS-14 metadata key.
 */

/**
 * PUBLIC: callable without a session. Only GET /health, GET /ready, POST /api/v1/auth/sign-in and the two
 * FS-17 password reset routes (POST /api/v1/auth/password-reset/request and .../complete; issue #164).
 */
export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata<string, AuthEndpointMeta>(AUTH_ENDPOINT_KEY, {
    kind: 'public',
    allowWhileMustChange: false,
  });

/**
 * SESSION ONLY: needs a live session, any role, no PERM id (the pre-authorization methods of
 * API-CONTRACT section 5: sign-out, me, change-password). While `must_change_password` is set the route
 * is refused with FORBIDDEN unless `allowWhileMustChange` is true.
 */
export const SessionOnly = (
  options: { allowWhileMustChange?: boolean } = {},
): MethodDecorator & ClassDecorator =>
  SetMetadata<string, AuthEndpointMeta>(AUTH_ENDPOINT_KEY, {
    kind: 'session',
    allowWhileMustChange: options.allowWhileMustChange === true,
  });

/**
 * PERM: the route needs this capability for the session user's role (PERMISSIONS Appendix A). The id must
 * be one the matrix data knows; an unknown id fails when the class loads, so it cannot ship.
 */
export const Perm = (perm: permissionMatrix.PermId): MethodDecorator & ClassDecorator => {
  if (!permissionMatrix.isPermId(perm)) throw new Error(`Unknown PERM id: ${String(perm)}`);
  return applyDecorators(
    SetMetadata<string, AuthEndpointMeta>(AUTH_ENDPOINT_KEY, {
      kind: 'perm',
      perm,
      allowWhileMustChange: false,
    }),
  );
};
