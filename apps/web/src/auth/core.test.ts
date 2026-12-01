import { describe, expect, it } from 'vitest';
import { authApi, request, unwrapEnvelope, type FetchLike } from './client';
import { isSignedOutError, messageForError, retryMinutes, validationMessages } from './errors';
import { passwordHints } from './passwordHint';
import { INITIAL_SESSION, sessionReducer } from './session';

const BASE = 'https://web.example.test';
const user = { user_id: 'USR-1', hr_employee_no: '1001', short_name: 'Ana', role_code: 'ADMIN' };

function recorder(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl: FetchLike = (url, init) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { calls, fetchImpl };
}

describe('request', () => {
  it('sends cookies and no CSRF header on a read', async () => {
    const { calls, fetchImpl } = recorder(200, {
      ok: true,
      data: { user, must_change_password: false },
    });
    const result = await authApi.me({ fetchImpl, baseUrl: BASE });
    expect(result.ok).toBe(true);
    expect(calls[0].url).toBe(`${BASE}/api/v1/auth/me`);
    expect(calls[0].init.credentials).toBe('include');
    expect((calls[0].init.headers as Record<string, string>)['X-TDMS-CSRF']).toBeUndefined();
  });

  it('sends the CSRF header and a JSON body on every write, with nothing in the URL', async () => {
    const { calls, fetchImpl } = recorder(200, {
      ok: true,
      data: { user, must_change_password: true },
    });
    await authApi.signIn('1001', 'S3cret-pass', { fetchImpl, baseUrl: BASE });
    await authApi.signOut({ fetchImpl, baseUrl: BASE });
    await authApi.changePassword('old-pass1', 'new-pass1', { fetchImpl, baseUrl: BASE });
    for (const call of calls) {
      const headers = call.init.headers as Record<string, string>;
      expect(headers['X-TDMS-CSRF']).toBe('1');
      expect(call.init.credentials).toBe('include');
      expect(call.url).not.toMatch(/S3cret|old-pass1|new-pass1|1001|\?/);
    }
    expect((calls[0].init.headers as Record<string, string>)['Content-Type']).toBe(
      'application/json',
    );
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      hr_employee_no: '1001',
      password: 'S3cret-pass',
    });
  });

  it('returns the envelope error without throwing', async () => {
    const { fetchImpl } = recorder(429, {
      ok: false,
      error: { code: 'AUTH_LOCKED', message: 'dev text', retry_after: 61 },
    });
    const result = await authApi.signIn('1001', 'x', { fetchImpl, baseUrl: BASE });
    expect(result).toEqual({
      ok: false,
      error: { code: 'AUTH_LOCKED', status: 429, retryAfter: 61 },
    });
  });

  it('maps a network failure to NETWORK', async () => {
    const fetchImpl: FetchLike = () => Promise.reject(new TypeError('failed'));
    const result = await authApi.me({ fetchImpl, baseUrl: BASE });
    expect(result).toEqual({ ok: false, error: { code: 'NETWORK', status: 0 } });
  });

  it('maps a non-JSON body or an unknown shape to a safe generic error', async () => {
    const html: FetchLike = () =>
      Promise.resolve(new Response('<html>bad gateway</html>', { status: 502 }));
    expect(await request('GET', '/auth/me', { fetchImpl: html, baseUrl: BASE })).toEqual({
      ok: false,
      error: { code: 'BAD_RESPONSE', status: 502 },
    });
    expect(unwrapEnvelope(200, { hello: 'x' })).toEqual({
      ok: false,
      error: { code: 'BAD_RESPONSE', status: 200 },
    });
    expect(unwrapEnvelope(500, { ok: false, error: { code: 7 } })).toEqual({
      ok: false,
      error: { code: 'BAD_RESPONSE', status: 500 },
    });
  });

  it('keeps VALIDATION field problems', () => {
    const result = unwrapEnvelope(400, {
      ok: false,
      error: {
        code: 'VALIDATION',
        message: 'x',
        fields: [
          { path: 'password', code: 'TOO_SHORT', message: 'Must have at least 8 characters.' },
          { bad: 1 },
        ],
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.fields).toHaveLength(1);
  });
});

describe('error messages', () => {
  const codes: [string, number, string][] = [
    ['AUTH_FAILED', 401, 'The Employee ID or password is not correct.'],
    ['AUTH_REQUIRED', 401, 'Your session has ended. Sign in again.'],
    ['SESSION_EXPIRED', 401, 'Your session has ended. Sign in again.'],
    ['FORBIDDEN', 403, 'You are not allowed to do this.'],
    ['CONFLICT', 409, 'This record was changed by someone else. Reload and try again.'],
    ['CONFIG_MISSING', 503, 'The service is not ready. Try again later.'],
    ['NETWORK', 0, 'The server could not be reached.'],
    ['SERVER', 500, 'Something went wrong. Try again.'],
  ];
  it.each(codes)('%s gives plain text', (code, status, text) => {
    expect(messageForError({ code, status })).toBe(text);
  });

  it('gives the same message for any failed sign-in cause', () => {
    expect(messageForError({ code: 'AUTH_FAILED', status: 401 })).toBe(
      messageForError({ code: 'AUTH_FAILED', status: 401, retryAfter: undefined }),
    );
  });

  it('shows the lock wait in whole minutes, rounded up', () => {
    expect(retryMinutes(1)).toBe(1);
    expect(retryMinutes(60)).toBe(1);
    expect(retryMinutes(61)).toBe(2);
    expect(retryMinutes(undefined)).toBe(1);
    expect(messageForError({ code: 'AUTH_LOCKED', status: 429, retryAfter: 900 })).toBe(
      'Too many attempts. Try again in 15 minutes.',
    );
    expect(messageForError({ code: 'AUTH_LOCKED', status: 429, retryAfter: 30 })).toBe(
      'Too many attempts. Try again in 1 minute.',
    );
  });

  it('never shows server text or a submitted value', () => {
    const text = [
      messageForError({
        code: 'VALIDATION',
        status: 400,
        fields: [{ path: 'p', code: 'X', message: 'hunter2' }],
      }),
      ...validationMessages({
        code: 'VALIDATION',
        status: 400,
        fields: [{ path: 'p', code: 'ODD', message: 'hunter2' }],
      }),
    ].join(' ');
    expect(text).not.toContain('hunter2');
  });

  it('lists fixed password problems once each', () => {
    const fields = [
      { path: 'password', code: 'TOO_SHORT', message: '' },
      { path: 'password', code: 'TOO_SHORT', message: '' },
      { path: 'password', code: 'NEEDS_DIGIT', message: '' },
    ];
    expect(validationMessages({ code: 'VALIDATION', status: 400, fields })).toEqual([
      'The new password is too short.',
      'The new password must contain a number.',
    ]);
    expect(validationMessages({ code: 'FORBIDDEN', status: 403 })).toEqual([]);
  });

  it('treats any 401 as signed out', () => {
    expect(isSignedOutError({ code: 'AUTH_REQUIRED', status: 401 })).toBe(true);
    expect(isSignedOutError({ code: 'WHATEVER', status: 401 })).toBe(true);
    expect(isSignedOutError({ code: 'FORBIDDEN', status: 403 })).toBe(false);
  });
});

describe('sessionReducer', () => {
  it('goes to signed-in or must-change', () => {
    expect(
      sessionReducer(INITIAL_SESSION, { type: 'session', user, mustChange: false }).status,
    ).toBe('signed-in');
    expect(
      sessionReducer(INITIAL_SESSION, { type: 'session', user, mustChange: true }).status,
    ).toBe('must-change');
  });
  it('returns to signed-in after a password change', () => {
    const state = sessionReducer(INITIAL_SESSION, { type: 'session', user, mustChange: true });
    expect(sessionReducer(state, { type: 'password-changed' })).toEqual({
      status: 'signed-in',
      user,
    });
    expect(sessionReducer(INITIAL_SESSION, { type: 'password-changed' })).toBe(INITIAL_SESSION);
  });
  it('drops the user on sign-out and keeps the notice', () => {
    const state = sessionReducer(INITIAL_SESSION, { type: 'session', user, mustChange: false });
    expect(sessionReducer(state, { type: 'signed-out', notice: 'ended' })).toEqual({
      status: 'signed-out',
      notice: 'ended',
    });
    expect(sessionReducer(state, { type: 'signed-out' })).toEqual({ status: 'signed-out' });
  });
});

describe('passwordHints', () => {
  it('flags short, no letter, no number and same as current', () => {
    expect(passwordHints('abc1', '')).toEqual([
      'The new password must have at least 8 characters.',
    ]);
    expect(passwordHints('12345678', '')).toEqual(['The new password must contain a letter.']);
    expect(passwordHints('abcdefgh', '')).toEqual(['The new password must contain a number.']);
    expect(passwordHints('abcdefg1', 'abcdefg1')).toEqual([
      'The new password must be different from the current password.',
    ]);
    expect(passwordHints('abcdefg1', 'other-one1')).toEqual([]);
  });
});
