import { describe, expect, it } from 'vitest';
import {
  authApi,
  ME_TIMEOUT_MS,
  request,
  REQUEST_TIMEOUT_MS,
  RETRY_DELAY_MS,
  STARTING_MESSAGE_DELAY_MS,
  unwrapEnvelope,
  type FetchLike,
  type Timers,
} from './client';
import {
  isSignedOutError,
  isUnreachableError,
  messageForError,
  retryMinutes,
  UNREACHABLE_MESSAGE,
  validationMessages,
} from './errors';
import { passwordHints } from './passwordHint';
import { createRefreshGate } from './refreshGate';
import { accessFromReply, INITIAL_SESSION, sessionReducer, type SessionState } from './session';
import { actionForMe, checkSessionAtStart, signOutOutcome, type MeCall } from './startup';
import type { ApiResult, RequestOptions, SignInData } from './client';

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

/** Fake timers: nothing fires until the test calls `fire`. No real waiting. */
function fakeTimers() {
  let next = 1;
  const pending = new Map<number, { handler: () => void; ms: number }>();
  const cleared: unknown[] = [];
  const timers: Timers = {
    setTimeout: (handler, ms) => {
      const id = next++;
      pending.set(id, { handler, ms });
      return id;
    },
    clearTimeout: (id) => {
      cleared.push(id);
      pending.delete(id as number);
    },
  };
  return {
    timers,
    cleared,
    pending,
    /** Runs every pending timer, as if its time had passed. */
    fire() {
      const due = [...pending.values()];
      pending.clear();
      for (const timer of due) timer.handler();
    },
  };
}

/** A fetch that never answers, but rejects like the browser when its signal aborts. */
function hangingFetch() {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl: FetchLike = (url, init) => {
    calls.push({ url, init });
    return new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      });
    });
  };
  return { calls, fetchImpl };
}

describe('request time limit', () => {
  it('names the time limits: 90 s start-up me, 30 s other calls, 5 s starting text, 3 s retry', () => {
    expect(ME_TIMEOUT_MS).toBe(90_000);
    expect(REQUEST_TIMEOUT_MS).toBe(30_000);
    expect(STARTING_MESSAGE_DELAY_MS).toBe(5_000);
    expect(RETRY_DELAY_MS).toBe(3_000);
  });

  it('returns TIMEOUT (status 0) without throwing when the time limit passes', async () => {
    const clock = fakeTimers();
    const { calls, fetchImpl } = hangingFetch();
    const pending = request('GET', '/auth/me', {
      fetchImpl,
      baseUrl: BASE,
      timers: clock.timers,
      timeoutMs: 1234,
    });
    expect([...clock.pending.values()].map((t) => t.ms)).toEqual([1234]);
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    clock.fire();
    expect(await pending).toEqual({ ok: false, error: { code: 'TIMEOUT', status: 0 } });
    expect(calls[0].init.signal?.aborted).toBe(true);
  });

  it('uses 90 s for me and 30 s for every other call', async () => {
    const seen: number[] = [];
    const timers: Timers = {
      setTimeout: (_handler, ms) => {
        seen.push(ms);
        return seen.length;
      },
      clearTimeout: () => undefined,
    };
    const { fetchImpl } = recorder(200, { ok: true, data: { user, must_change_password: false } });
    const options = { fetchImpl, baseUrl: BASE, timers };
    await authApi.me(options);
    await authApi.signIn('1001', 'x', options);
    await authApi.signOut(options);
    await authApi.changePassword('a', 'b', options);
    expect(seen).toEqual([
      ME_TIMEOUT_MS,
      REQUEST_TIMEOUT_MS,
      REQUEST_TIMEOUT_MS,
      REQUEST_TIMEOUT_MS,
    ]);
  });

  it('lets a caller set a shorter limit on me (the automatic retry)', async () => {
    const clock = fakeTimers();
    const { fetchImpl } = hangingFetch();
    const pending = authApi.me({
      fetchImpl,
      baseUrl: BASE,
      timers: clock.timers,
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
    expect([...clock.pending.values()].map((t) => t.ms)).toEqual([REQUEST_TIMEOUT_MS]);
    clock.fire();
    expect((await pending).ok).toBe(false);
  });

  it('clears the timer after a reply, a network failure and a timeout', async () => {
    const clock = fakeTimers();
    const { fetchImpl } = recorder(200, { ok: true, data: { user, must_change_password: false } });
    await authApi.me({ fetchImpl, baseUrl: BASE, timers: clock.timers });
    const failing: FetchLike = () => Promise.reject(new TypeError('failed'));
    await authApi.me({ fetchImpl: failing, baseUrl: BASE, timers: clock.timers });
    expect(clock.cleared).toHaveLength(2);
    expect(clock.pending.size).toBe(0);
    const hanging = hangingFetch();
    const pending = authApi.me({
      fetchImpl: hanging.fetchImpl,
      baseUrl: BASE,
      timers: clock.timers,
    });
    clock.fire();
    await pending;
    expect(clock.cleared).toHaveLength(3);
  });

  it('keeps a network failure as NETWORK, not TIMEOUT', async () => {
    const clock = fakeTimers();
    const fetchImpl: FetchLike = () => Promise.reject(new TypeError('failed'));
    const result = await request('POST', '/auth/sign-in', {
      fetchImpl,
      baseUrl: BASE,
      timers: clock.timers,
    });
    expect(result).toEqual({ ok: false, error: { code: 'NETWORK', status: 0 } });
  });

  it('returns TIMEOUT when the limit passes while the body is read', async () => {
    const clock = fakeTimers();
    const fetchImpl: FetchLike = (_url, init) =>
      Promise.resolve({
        status: 200,
        json: () =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => {
              reject(new DOMException('aborted', 'AbortError'));
            });
          }),
      } as unknown as Response);
    const pending = request('GET', '/auth/me', { fetchImpl, baseUrl: BASE, timers: clock.timers });
    await Promise.resolve();
    clock.fire();
    expect(await pending).toEqual({ ok: false, error: { code: 'TIMEOUT', status: 0 } });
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
    ['TIMEOUT', 0, 'The request took too long. Check your connection and try again.'],
    ['BAD_RESPONSE', 502, 'The server could not be reached. Try again in a moment.'],
    ['BAD_RESPONSE', 503, 'The server could not be reached. Try again in a moment.'],
    ['BAD_RESPONSE', 200, 'The server could not be reached. Try again in a moment.'],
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

  it('treats a timeout, a network failure and a non-envelope reply as unreachable', () => {
    expect(isUnreachableError({ code: 'TIMEOUT', status: 0 })).toBe(true);
    expect(isUnreachableError({ code: 'NETWORK', status: 0 })).toBe(true);
    expect(isUnreachableError({ code: 'BAD_RESPONSE', status: 502 })).toBe(true);
    expect(isUnreachableError({ code: 'BAD_RESPONSE', status: 504 })).toBe(true);
    // A 503 with the TDMS envelope is a real answer from the API, not a gateway page.
    expect(isUnreachableError({ code: 'CONFIG_MISSING', status: 503 })).toBe(false);
    expect(isUnreachableError({ code: 'AUTH_REQUIRED', status: 401 })).toBe(false);
    expect(isUnreachableError({ code: 'SERVER', status: 500 })).toBe(false);
    expect(UNREACHABLE_MESSAGE).toBe('The server could not be reached. Try again in a moment.');
  });

  it('treats any 401 as signed out', () => {
    expect(isSignedOutError({ code: 'AUTH_REQUIRED', status: 401 })).toBe(true);
    expect(isSignedOutError({ code: 'WHATEVER', status: 401 })).toBe(true);
    expect(isSignedOutError({ code: 'FORBIDDEN', status: 403 })).toBe(false);
  });

  it('never treats a reply that is not an envelope as signed out, even with status 401', () => {
    expect(isSignedOutError({ code: 'BAD_RESPONSE', status: 401 })).toBe(false);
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

describe('sessionReducer: unreachable and retry (FS-16-FIX)', () => {
  const signedIn = sessionReducer(INITIAL_SESSION, { type: 'session', user, mustChange: false });
  const mustChange = sessionReducer(INITIAL_SESSION, { type: 'session', user, mustChange: true });

  it('goes from loading to unreachable, and back to loading on retry', () => {
    const down = sessionReducer(INITIAL_SESSION, { type: 'unreachable' });
    expect(down).toEqual({ status: 'unreachable' });
    expect(sessionReducer(down, { type: 'retry' })).toEqual({ status: 'loading' });
  });

  it('never drops a signed-in user on unreachable, and ignores retry outside unreachable', () => {
    expect(sessionReducer(signedIn, { type: 'unreachable' })).toBe(signedIn);
    expect(sessionReducer(mustChange, { type: 'unreachable' })).toBe(mustChange);
    const signedOut: SessionState = { status: 'signed-out' };
    expect(sessionReducer(signedOut, { type: 'unreachable' })).toBe(signedOut);
    expect(sessionReducer(signedIn, { type: 'retry' })).toBe(signedIn);
    expect(sessionReducer(INITIAL_SESSION, { type: 'retry' })).toBe(INITIAL_SESSION);
  });

  it('keeps no user and no password in the unreachable state', () => {
    const down = sessionReducer(INITIAL_SESSION, { type: 'unreachable' });
    expect(Object.keys(down)).toEqual(['status']);
  });
});

const meOk: ApiResult<SignInData> = { ok: true, data: { user, must_change_password: false } };
const meFail = (code: string, status: number): ApiResult<SignInData> => ({
  ok: false,
  error: { code, status },
});

/** A scripted `me`: returns the replies in order and records the options of each call. */
function scriptedMe(...replies: ApiResult<SignInData>[]) {
  const calls: RequestOptions[] = [];
  const me: MeCall = (options) => {
    calls.push(options ?? {});
    const reply = replies[calls.length - 1];
    return Promise.resolve(reply);
  };
  return { calls, me };
}

function recordedWait() {
  const waits: number[] = [];
  return { waits, wait: (ms: number) => (waits.push(ms), Promise.resolve()) };
}

describe('actionForMe', () => {
  it('maps a session, no session, an ended session and a service error as in FS-16', () => {
    expect(actionForMe(meOk)).toEqual({ type: 'session', user, mustChange: false });
    expect(actionForMe(meFail('AUTH_REQUIRED', 401))).toEqual({ type: 'signed-out' });
    expect(actionForMe(meFail('SESSION_EXPIRED', 401))).toEqual({
      type: 'signed-out',
      notice: 'Your session has ended. Sign in again.',
    });
    // A 503 with the TDMS envelope keeps the FS-16 message.
    expect(actionForMe(meFail('CONFIG_MISSING', 503))).toEqual({
      type: 'signed-out',
      notice: 'The service is not ready. Try again later.',
    });
  });

  it('never maps a timeout, a network failure or a gateway page to signed in or signed out', () => {
    for (const result of [
      meFail('TIMEOUT', 0),
      meFail('NETWORK', 0),
      meFail('BAD_RESPONSE', 502),
      meFail('BAD_RESPONSE', 503),
      meFail('BAD_RESPONSE', 504),
      meFail('BAD_RESPONSE', 200),
      meFail('BAD_RESPONSE', 401),
    ]) {
      expect(actionForMe(result)).toEqual({ type: 'unreachable' });
    }
  });
});

describe('checkSessionAtStart', () => {
  it('asks me once with the 90 s limit when the server answers', async () => {
    const { calls, me } = scriptedMe(meOk);
    const { waits, wait } = recordedWait();
    expect(await checkSessionAtStart({ me, wait })).toEqual({
      type: 'session',
      user,
      mustChange: false,
    });
    expect(calls).toEqual([{ timeoutMs: ME_TIMEOUT_MS }]);
    expect(waits).toEqual([]);
  });

  it('does not retry a real answer (401 or the CONFIG_MISSING 503)', async () => {
    for (const reply of [meFail('AUTH_REQUIRED', 401), meFail('CONFIG_MISSING', 503)]) {
      const { calls, me } = scriptedMe(reply);
      const { wait } = recordedWait();
      expect((await checkSessionAtStart({ me, wait }))?.type).toBe('signed-out');
      expect(calls).toHaveLength(1);
    }
  });

  it.each([
    ['TIMEOUT', 0],
    ['NETWORK', 0],
    ['BAD_RESPONSE', 502],
  ])(
    'after %s waits 3 s and retries once with the 30 s limit, then signs in',
    async (code, status) => {
      const { calls, me } = scriptedMe(meFail(code, status), meOk);
      const { waits, wait } = recordedWait();
      expect((await checkSessionAtStart({ me, wait }))?.type).toBe('session');
      expect(calls).toEqual([{ timeoutMs: ME_TIMEOUT_MS }, { timeoutMs: REQUEST_TIMEOUT_MS }]);
      expect(waits).toEqual([RETRY_DELAY_MS]);
    },
  );

  it('after a second timeout gives unreachable, never signed in or signed out', async () => {
    const { calls, me } = scriptedMe(meFail('TIMEOUT', 0), meFail('TIMEOUT', 0), meOk);
    const { wait } = recordedWait();
    const action = await checkSessionAtStart({ me, wait });
    expect(action).toEqual({ type: 'unreachable' });
    expect(calls).toHaveLength(2);
    const state = sessionReducer(INITIAL_SESSION, action ?? { type: 'retry' });
    expect(state.status).toBe('unreachable');
  });

  it('a 502 gateway page then a network failure gives unreachable', async () => {
    const { me } = scriptedMe(meFail('BAD_RESPONSE', 502), meFail('NETWORK', 0));
    const { wait } = recordedWait();
    expect(await checkSessionAtStart({ me, wait })).toEqual({ type: 'unreachable' });
  });

  it('a gateway page on the retry is unreachable too, and a 401 on the retry signs out', async () => {
    const { wait } = recordedWait();
    const gateway = scriptedMe(meFail('NETWORK', 0), meFail('BAD_RESPONSE', 504));
    expect(await checkSessionAtStart({ me: gateway.me, wait })).toEqual({ type: 'unreachable' });
    const ended = scriptedMe(meFail('TIMEOUT', 0), meFail('AUTH_REQUIRED', 401));
    expect(await checkSessionAtStart({ me: ended.me, wait })).toEqual({ type: 'signed-out' });
  });

  it('stops without a retry when the screen is gone (isLive false)', async () => {
    const { calls, me } = scriptedMe(meFail('TIMEOUT', 0), meOk);
    const { waits, wait } = recordedWait();
    expect(await checkSessionAtStart({ me, wait, isLive: () => false })).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });
});

describe('signOutOutcome', () => {
  it('signs out on success and on a 401 (API-CONTRACT section 12, unchanged)', () => {
    expect(signOutOutcome({ ok: true, data: { signed_out: true } })).toEqual({
      action: { type: 'signed-out' },
    });
    expect(signOutOutcome({ ok: false, error: { code: 'SESSION_EXPIRED', status: 401 } })).toEqual({
      action: { type: 'signed-out' },
    });
  });

  it('keeps the person signed in and returns a message on a timeout, no reply or gateway page', () => {
    expect(signOutOutcome({ ok: false, error: { code: 'TIMEOUT', status: 0 } })).toEqual({
      message: 'The request took too long. Check your connection and try again.',
    });
    expect(signOutOutcome({ ok: false, error: { code: 'NETWORK', status: 0 } })).toEqual({
      message: 'The server could not be reached.',
    });
    expect(signOutOutcome({ ok: false, error: { code: 'BAD_RESPONSE', status: 502 } })).toEqual({
      message: 'The server could not be reached. Try again in a moment.',
    });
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

describe('session access (FS-27b)', () => {
  const user = { user_id: 'USR-0001', hr_employee_no: '1', short_name: 'A', role_code: 'admin' };
  const access = { capabilities: [{ perm: 'PERM-110', scope: 'all' as const }] };

  it('keeps the access block through sign-in and a password change', () => {
    const must = sessionReducer(INITIAL_SESSION, {
      type: 'session',
      user,
      mustChange: true,
      access,
    });
    expect(must.status === 'must-change' && must.access).toEqual(access);
    const done = sessionReducer(must, { type: 'password-changed' });
    expect(done.status === 'signed-in' && done.access).toEqual(access);
  });

  it('adds the access block to the action only when the reply has a capability list', () => {
    const base = { user, must_change_password: false };
    expect(actionForMe({ ok: true, data: base })).toEqual({
      type: 'session',
      user,
      mustChange: false,
    });
    expect(actionForMe({ ok: true, data: { ...base, capabilities: access.capabilities } })).toEqual(
      { type: 'session', user, mustChange: false, access },
    );
  });

  it('maps acting_as from the reply into the access block, field by field', () => {
    const actingAs = {
      delegation_id: 'DEL-1',
      role: 'senior',
      delegator: { user_id: 'USR-9', short_name: 'Ben' },
      until: '2026-12-30',
    };
    expect(accessFromReply({ capabilities: [], acting_as: actingAs })).toEqual({
      capabilities: [],
      actingAs,
    });
  });

  it('treats acting_as null, missing or malformed as no banner, never as an error', () => {
    for (const bad of [null, undefined, 'x', 7, [], {}, { role: 'senior' }, { delegator: null }]) {
      expect(accessFromReply({ capabilities: [], acting_as: bad })).toEqual({ capabilities: [] });
    }
  });

  it('gives no access block when capabilities is not an array, and drops malformed entries', () => {
    for (const bad of [undefined, null, 'PERM-110', 3, {}]) {
      expect(accessFromReply({ capabilities: bad })).toBeUndefined();
    }
    expect(
      accessFromReply({
        capabilities: [
          { perm: 'PERM-110', scope: 'all' },
          null,
          'x',
          { perm: 5, scope: 'all' },
          {},
        ],
      }),
    ).toEqual({ capabilities: [{ perm: 'PERM-110', scope: 'all' }] });
  });

  it('clears the access block on sign-out', () => {
    const signedIn = sessionReducer(INITIAL_SESSION, {
      type: 'session',
      user,
      mustChange: false,
      access,
    });
    expect(signedIn.status === 'signed-in' && signedIn.access).toEqual(access);
    const out = sessionReducer(signedIn, { type: 'signed-out' });
    expect(out).toEqual({ status: 'signed-out' });
    expect('access' in out).toBe(false);
    // A later sign-in of another person never inherits the old list.
    const again = sessionReducer(out, { type: 'session', user, mustChange: false });
    expect(again.status === 'signed-in' && again.access).toBeUndefined();
  });

  it('replaces the access block on a refresh while signed in, and ignores it in any other state', () => {
    const signedIn = sessionReducer(INITIAL_SESSION, {
      type: 'session',
      user,
      mustChange: false,
      access,
    });
    const next = { capabilities: [{ perm: 'PERM-061', scope: 'all' as const }] };
    const refresh = { type: 'refresh' as const, user, mustChange: false };
    expect(sessionReducer(signedIn, { ...refresh, access: next })).toEqual({
      status: 'signed-in',
      user,
      access: next,
    });
    const dropped = sessionReducer(signedIn, refresh);
    expect(dropped.status === 'signed-in' && dropped.access).toBeUndefined();
    expect(sessionReducer(INITIAL_SESSION, { ...refresh, access: next })).toBe(INITIAL_SESSION);
    const out: SessionState = { status: 'signed-out' };
    expect(sessionReducer(out, { ...refresh, access: next })).toBe(out);
  });

  it('replaces the whole session when the refresh names another person', () => {
    const signedIn = sessionReducer(INITIAL_SESSION, {
      type: 'session',
      user,
      mustChange: false,
      access,
    });
    const other = {
      user_id: 'USR-0002',
      hr_employee_no: '2',
      short_name: 'B',
      role_code: 'senior',
    };
    const next = { capabilities: [{ perm: 'PERM-061', scope: 'all' as const }] };
    expect(
      sessionReducer(signedIn, { type: 'refresh', user: other, mustChange: false, access: next }),
    ).toEqual({ status: 'signed-in', user: other, access: next });
    // Without a capability list the new person never inherits the old one.
    expect(sessionReducer(signedIn, { type: 'refresh', user: other, mustChange: false })).toEqual({
      status: 'signed-in',
      user: other,
    });
  });

  it('goes to the forced password change when the refresh asks for it', () => {
    const signedIn = sessionReducer(INITIAL_SESSION, { type: 'session', user, mustChange: false });
    expect(sessionReducer(signedIn, { type: 'refresh', user, mustChange: true, access })).toEqual({
      status: 'must-change',
      user,
      access,
    });
  });
});

describe('refresh gate (FS-27b)', () => {
  it('uses the reply of a refresh sent in the current session', () => {
    const gate = createRefreshGate();
    expect(gate.accept(gate.begin())).toBe(true);
  });

  it('drops a reply that was sent before a session change, then works again', () => {
    const gate = createRefreshGate();
    const old = gate.begin();
    gate.sessionChanged();
    expect(gate.accept(old)).toBe(false);
    expect(gate.accept(gate.begin())).toBe(true);
  });

  it('drops an older reply that lands after a newer one, and keeps replies that land in order', () => {
    const gate = createRefreshGate();
    const [first, second, third] = [gate.begin(), gate.begin(), gate.begin()];
    expect(gate.accept(second)).toBe(true);
    expect(gate.accept(first)).toBe(false);
    expect(gate.accept(third)).toBe(true);
  });
});
