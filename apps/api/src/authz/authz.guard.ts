import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { errors } from '@tdms/shared';
import { AUTH_ENDPOINT_KEY, type AuthEndpointMeta } from '../auth/auth-endpoint-meta.js';
import type { AuthRequest } from '../auth/auth-http.js';
import { SessionGuard } from '../auth/session.guard.js';
import { PermissionService } from './permission.service.js';

/**
 * The global authorization gate (FS-18, API-CONTRACT section 12), after the CSRF guard. Fail closed:
 * - no marker on the route: refused, so an endpoint without a PERM id cannot ship;
 * - `@Public()`: let through (only /health, /ready, sign-in and the two FS-17 password reset routes);
 * - `@SessionOnly()`: the FS-14 session check and the forced-password-change gate;
 * - `@Perm('PERM-nnn')`: the session check, then the seeded matrix for the session user's role. The role is
 *   read from the session only, never from the body, a query value or a header (AR-02).
 */
@Injectable()
export class AuthzGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly session: SessionGuard,
    private readonly permissions: PermissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.getAllAndOverride<AuthEndpointMeta | undefined>(AUTH_ENDPOINT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!meta) throw errors.forbidden('The request was refused.');
    if (meta.kind === 'public') return true;
    await this.session.canActivate(context);
    if (meta.kind === 'session') return true;
    if (meta.kind !== 'perm' || !meta.perm) throw errors.forbidden('The request was refused.');
    const req = context.switchToHttp().getRequest<AuthRequest>();
    req.authScopeKind = await this.permissions.authorize(req.authSession!, meta.perm);
    return true;
  }
}
