import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { AUTH_ENDPOINT_KEY, type AuthEndpointMeta } from './auth-endpoint-meta.js';
import { textFields } from './auth-http.js';
import { AuthController } from './auth.controller.js';
import { CsrfGuard } from './csrf.guard.js';
import { clearedCookie, cookieSettings, readCookie, sessionCookie } from './session-cookie.js';

const TOKEN = 'abc_DEF-123';

describe('session cookie (plan decision 3)', () => {
  it('staging and production: __Host- name, Secure, HttpOnly, SameSite=Lax, Path=/, no Domain, no Max-Age', () => {
    for (const env of ['staging', 'production', undefined]) {
      const set = sessionCookie(cookieSettings(env), TOKEN);
      expect(set).toBe(`__Host-tdms_session=${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Secure`);
      expect(set).not.toMatch(/Domain|Max-Age/i);
    }
  });
  it('development and test: plain name and no Secure, so http://localhost works', () => {
    for (const env of ['development', 'test'])
      expect(sessionCookie(cookieSettings(env), TOKEN)).toBe(
        `tdms_session=${TOKEN}; Path=/; HttpOnly; SameSite=Lax`,
      );
  });
  it('clearing keeps the same name and flags and expires at once', () => {
    expect(clearedCookie(cookieSettings('staging'))).toBe(
      '__Host-tdms_session=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    );
  });
  it('reads one cookie from a Cookie header and never throws', () => {
    expect(readCookie(`a=1; tdms_session=${TOKEN}; b=2`, 'tdms_session')).toBe(TOKEN);
    expect(readCookie('a=1', 'tdms_session')).toBeUndefined();
    expect(readCookie(undefined, 'tdms_session')).toBeUndefined();
    expect(readCookie(['x'], 'tdms_session')).toBeUndefined();
    expect(readCookie('x'.repeat(5000), 'tdms_session')).toBeUndefined();
  });
});

describe('CsrfGuard (plan decision 3, option A)', () => {
  const guard = new CsrfGuard();
  const ctx = (method: string, headers: Record<string, string>): ExecutionContext =>
    ({ switchToHttp: () => ({ getRequest: () => ({ method, headers }) }) }) as ExecutionContext;
  const saved = process.env.WEB_ORIGIN;
  beforeAll(() => {
    process.env.WEB_ORIGIN = 'https://web.example.test';
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = saved;
  });

  it('lets safe methods through without the header', () => {
    for (const m of ['GET', 'HEAD', 'OPTIONS']) expect(guard.canActivate(ctx(m, {}))).toBe(true);
  });
  it('refuses every write without X-TDMS-CSRF: 1', () => {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(() => guard.canActivate(ctx(m, {}))).toThrow(
        expect.objectContaining({ code: 'FORBIDDEN' }),
      );
      expect(() => guard.canActivate(ctx(m, { 'x-tdms-csrf': '0' }))).toThrow();
    }
  });
  it('refuses a foreign Origin and accepts WEB_ORIGIN or no Origin', () => {
    expect(() =>
      guard.canActivate(ctx('POST', { 'x-tdms-csrf': '1', origin: 'https://evil.example.test' })),
    ).toThrow();
    expect(
      guard.canActivate(ctx('POST', { 'x-tdms-csrf': '1', origin: 'https://web.example.test' })),
    ).toBe(true);
    expect(guard.canActivate(ctx('POST', { 'x-tdms-csrf': '1' }))).toBe(true);
  });
  it('reads WEB_ORIGIN trimmed, like CORS: a stray space does not refuse the real origin', () => {
    process.env.WEB_ORIGIN = ' https://web.example.test ';
    expect(
      guard.canActivate(ctx('POST', { 'x-tdms-csrf': '1', origin: 'https://web.example.test' })),
    ).toBe(true);
    expect(() =>
      guard.canActivate(ctx('POST', { 'x-tdms-csrf': '1', origin: 'https://evil.example.test' })),
    ).toThrow();
    process.env.WEB_ORIGIN = 'https://web.example.test';
  });
});

describe('PERM placeholders on the four auth routes', () => {
  const proto = AuthController.prototype as unknown as Record<string, object>;
  const meta = (name: string): AuthEndpointMeta =>
    Reflect.getMetadata(AUTH_ENDPOINT_KEY, proto[name]!) as AuthEndpointMeta;

  it('sign-in is the one public route; the other three need a session and pass the forced-change gate', () => {
    expect(meta('signIn')).toEqual({ kind: 'public', allowWhileMustChange: false });
    for (const name of ['signOut', 'me', 'changePassword'])
      expect(meta(name)).toEqual({ kind: 'session', allowWhileMustChange: true });
  });
  it('no other method of the controller is left without a placeholder', () => {
    const methods = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
    expect(methods.sort()).toEqual(['changePassword', 'me', 'signIn', 'signOut']);
  });
});

describe('textFields (AUTH-HARDENING, request item 3)', () => {
  const fieldsOf = (body: unknown, names: string[] = ['a']): unknown => {
    try {
      textFields(body, names);
    } catch (e) {
      return (e as { details?: { fields?: unknown } }).details?.fields;
    }
    return undefined;
  };
  it('a body that is not an object gives exactly one error', () => {
    for (const body of [[], null, 'text', 42, undefined])
      expect(fieldsOf(body, ['a', 'b'])).toEqual([
        { path: '$', code: 'TYPE', message: 'Must be an object.' },
      ]);
  });
  it('an unknown key is named in the error path, never its value', () => {
    expect(fieldsOf({ a: 'x', extra: 'secret-value' })).toEqual([
      { path: 'extra', code: 'UNKNOWN_FIELD', message: 'Unknown field.' },
    ]);
  });
  it('a long unknown key is capped at 100 characters', () => {
    const fields = fieldsOf({ a: 'x', ['k'.repeat(300)]: 1 }) as { path: string }[];
    expect(fields[0]!.path).toHaveLength(100);
  });
  it('a missing or non-text field still gives REQUIRED or TYPE', () => {
    expect(fieldsOf({}, ['a'])).toEqual([{ path: 'a', code: 'REQUIRED', message: 'Required.' }]);
    expect(fieldsOf({ a: 1 })).toEqual([{ path: 'a', code: 'TYPE', message: 'Must be text.' }]);
  });
  it('a valid body is returned as text fields', () => {
    expect(textFields({ a: 'x' }, ['a'])).toEqual({ a: 'x' });
  });
});
