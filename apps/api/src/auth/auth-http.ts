import { envelope, errors } from '@tdms/shared';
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

/** The body must be an object whose named fields are text; a problem names the field, never a value. */
export function textFields(body: unknown, names: readonly string[]): Record<string, string> {
  const fields: { path: string; code: string; message: string }[] = [];
  const source =
    body !== null && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  if (source === null)
    throw errors.validation(
      [{ path: '$', code: 'TYPE', message: 'Must be an object.' }],
      'The request is not valid.',
    );
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = source[name];
    if (value === undefined) fields.push({ path: name, code: 'REQUIRED', message: 'Required.' });
    else if (typeof value !== 'string')
      fields.push({ path: name, code: 'TYPE', message: 'Must be text.' });
    else out[name] = value;
  }
  // The offending key is named (the caller's own text, capped; never a value).
  for (const key of Object.keys(source))
    if (!names.includes(key))
      fields.push({ path: key.slice(0, 100), code: 'UNKNOWN_FIELD', message: 'Unknown field.' });
  if (fields.length > 0) throw errors.validation(fields, 'The request is not valid.');
  return out;
}
