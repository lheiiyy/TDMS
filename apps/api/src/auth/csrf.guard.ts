import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { CSRF_HEADER, configuredWebOrigin, type AuthRequest } from './auth-http.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF check for every write (plan decision 3, option A), sign-in included. A POST, PUT, PATCH or
 * DELETE must carry `X-TDMS-CSRF: 1`, and when an Origin header is present it must equal WEB_ORIGIN.
 * A custom header cannot be sent cross-origin without a CORS preflight, and CORS allows only WEB_ORIGIN.
 * Otherwise FORBIDDEN and nothing changes. Safe methods never change state and pass.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const method = (req.method ?? 'GET').toUpperCase();
    if (SAFE_METHODS.has(method)) return true;
    if (req.headers[CSRF_HEADER] !== '1') throw errors.forbidden('The request was refused.');
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== configuredWebOrigin())
      throw errors.forbidden('The request was refused.');
    return true;
  }
}
