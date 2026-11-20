/**
 * The session cookie (FS-14 PR 3, plan decision 3). Name `__Host-tdms_session` outside development and
 * test (the prefix forces Secure, Path=/ and no Domain); `tdms_session` without Secure in development
 * and test so http://localhost works. Flags: HttpOnly; SameSite=Lax; Path=/. No Max-Age: the real limit
 * is the server-side idle rule (CFG-001). The value is the opaque token and goes nowhere else.
 */
const LOCAL_ENVS = new Set(['development', 'test']);

export interface CookieSettings {
  name: string;
  secure: boolean;
}

export function cookieSettings(appEnv: string | undefined): CookieSettings {
  const local = appEnv !== undefined && LOCAL_ENVS.has(appEnv);
  return local
    ? { name: 'tdms_session', secure: false }
    : { name: '__Host-tdms_session', secure: true };
}

function flags(settings: CookieSettings): string {
  return `Path=/; HttpOnly; SameSite=Lax${settings.secure ? '; Secure' : ''}`;
}

/** The Set-Cookie value that starts a session. */
export function sessionCookie(settings: CookieSettings, token: string): string {
  return `${settings.name}=${token}; ${flags(settings)}`;
}

/** The Set-Cookie value that removes the cookie (same name and flags, expired). */
export function clearedCookie(settings: CookieSettings): string {
  return `${settings.name}=; ${flags(settings)}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

/** The value of one cookie from a Cookie header, or undefined. Never throws. */
export function readCookie(header: unknown, name: string): string | undefined {
  if (typeof header !== 'string' || header.length > 4096) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}
