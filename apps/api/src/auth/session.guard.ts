import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { errors } from '@tdms/shared';
import { AUTH_ENDPOINT_KEY, type AuthEndpointMeta } from './auth-endpoint-meta.js';
import { configuredAppEnv, type AuthRequest } from './auth-http.js';
import { AuthService } from './auth.service.js';
import { cookieSettings, readCookie } from './session-cookie.js';

/**
 * The session check used by the global AuthzGuard for every session and PERM route (FS-18; before FS-18 it
 * was a per-route guard). It finds the live session from the cookie (idle
 * and deactivated users are refused by the service), puts it on the request, and applies the forced
 * password change gate. It builds no authorization (FS-18).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const meta = this.reflector.getAllAndOverride<AuthEndpointMeta | undefined>(AUTH_ENDPOINT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const token = readCookie(req.headers.cookie, cookieSettings(configuredAppEnv()).name);
    const session = await this.auth.getSession(token);
    if (session.user.mustChangePassword && meta?.allowWhileMustChange !== true)
      throw errors.forbidden('The password must be changed first.');
    req.authSession = session;
    return true;
  }
}
