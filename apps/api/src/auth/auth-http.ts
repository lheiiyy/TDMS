import { envelope } from '@tdms/shared';
import { currentRequestId } from '../observability/request-context.js';
import type { Clock } from '../settings/clock.port.js';
import type { CurrentSession } from './auth.service.js';

/** The parts of the HTTP request and response the auth layer uses (no framework types needed). */
export interface AuthRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  authSession?: CurrentSession;
  /** Set by the AuthzGuard on a PERM route: the scope kind the matrix allows (FS-18). */
  authScopeKind?: 'all' | 'brand' | 'stores' | 'own';
}

export interface AuthResponse {
  setHeader(name: string, value: string): unknown;
}

export const CSRF_HEADER = 'x-tdms-csrf';

/**
 * WEB_ORIGIN and APP_ENV as the startup check read them: trimmed (FS-04 `validateConfig` trims). The
 * guards, the cookie and CORS must all see the same value, so a stray space cannot split them.
 */
export const configuredWebOrigin = (): string => (process.env.WEB_ORIGIN ?? '').trim();
export const configuredAppEnv = (): string => (process.env.APP_ENV ?? '').trim();

/** The success envelope (API-CONTRACT section 2) for a controller result. */
export function successEnvelope(data: unknown, clock: Clock): envelope.SuccessEnvelope {
  const now = clock.now();
  return envelope.success(data, {
    requestId: currentRequestId() ?? 'unknown',
    serverTime: now.toISOString(),
    serverDate: clock.today(),
    build: process.env.BUILD_ID ?? 'dev',
  });
}
