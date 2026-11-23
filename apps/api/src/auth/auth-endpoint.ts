import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { AUTH_ENDPOINT_KEY, type AuthEndpointMeta } from './auth-endpoint-meta.js';
import { SessionGuard } from './session.guard.js';

/**
 * PERM placeholders (FS-14 PR 3). The four auth endpoints are the pre-authorization methods of
 * API-CONTRACT section 5 and have no PERM id in PERMISSIONS. FS-18 owns the PERM registry and the
 * authorization guards; until then these two decorators mark every auth route and build no
 * authorization. The FS-18 PERM test must list `@PublicAuthEndpoint` (sign-in, besides GET /health and
 * GET /ready) and `@SessionOnlyEndpoint` (any signed-in user, any role).
 */
/** PUBLIC placeholder: callable without a session. Only sign-in (Leo's OK, issue #103). */
export const PublicAuthEndpoint = (): MethodDecorator & ClassDecorator =>
  SetMetadata<string, AuthEndpointMeta>(AUTH_ENDPOINT_KEY, {
    kind: 'public',
    allowWhileMustChange: false,
  });

/**
 * SESSION placeholder: needs a live session, any role. While `must_change_password` is set the route
 * is refused with FORBIDDEN unless `allowWhileMustChange` is true (plan decision 5).
 */
export const SessionOnlyEndpoint = (
  options: { allowWhileMustChange?: boolean } = {},
): MethodDecorator & ClassDecorator =>
  applyDecorators(
    SetMetadata<string, AuthEndpointMeta>(AUTH_ENDPOINT_KEY, {
      kind: 'session',
      allowWhileMustChange: options.allowWhileMustChange === true,
    }),
    UseGuards(SessionGuard),
  );
