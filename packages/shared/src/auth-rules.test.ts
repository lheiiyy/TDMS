// FS-14: pure authentication rules (PLAN section 4; CONFIGURATION CFG-001 to CFG-003, FX-002).
// "now" is always an argument; nothing here reads the clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPassword,
  classifyIdentifier,
  failedAttempt,
  isIdleExpired,
  isPaused,
  retryAfterSeconds,
  resetExpiry,
  resetTokenState,
  shouldTouch,
  slidingWindow,
  userResetAllowed,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  RESET_ADDRESS_LIMIT,
  RESET_ADDRESS_WINDOW_SECONDS,
  RESET_TOKEN_MINUTES,
  RESET_USER_LIMIT,
  RESET_USER_WINDOW_MINUTES,
  TOUCH_INTERVAL_SECONDS,
} from './auth-rules.js';
import { positiveIntegerRule } from './settings-rules.js';

const codes = (p: { code: string }[]) => p.map((x) => x.code);

test('password: 7 characters is too short, 8 is accepted', () => {
  assert.deepEqual(codes(checkPassword('abcde12', false)), ['TOO_SHORT']);
  assert.deepEqual(checkPassword('abcdef12', false), []);
  assert.equal(PASSWORD_MIN_LENGTH, 8);
});

test('password: 128 characters is accepted, 129 is refused (input bound)', () => {
  const at = 'a1' + 'x'.repeat(PASSWORD_MAX_LENGTH - 2);
  assert.equal(at.length, 128);
  assert.deepEqual(checkPassword(at, false), []);
  assert.deepEqual(codes(checkPassword(at + 'x', false)), ['TOO_LONG']);
});

test('password: letters only and digits only are refused', () => {
  assert.deepEqual(codes(checkPassword('abcdefgh', false)), ['NEEDS_DIGIT']);
  assert.deepEqual(codes(checkPassword('12345678', false)), ['NEEDS_LETTER']);
});

test('password: equal to the current password is refused', () => {
  assert.deepEqual(codes(checkPassword('abcdef12', true)), ['SAME_AS_CURRENT']);
});

test('password: a non-string is refused, and a message never echoes the value', () => {
  assert.deepEqual(codes(checkPassword(undefined, false)), ['FORMAT']);
  assert.deepEqual(codes(checkPassword(12345678, false)), ['FORMAT']);
  for (const p of checkPassword('abc', false)) assert.ok(!p.message.includes('abc'));
});

test('password: length counts characters, not UTF-16 units', () => {
  assert.deepEqual(checkPassword('ab12😀😀😀😀', false), []);
  assert.deepEqual(codes(checkPassword('ab12😀😀😀', false)), ['TOO_SHORT']);
});

const T0 = new Date('2026-11-20T10:00:00.000Z');
const plus = (d: Date, ms: number) => new Date(d.getTime() + ms);

test('throttle: failures below CFG-002 only count', () => {
  let count = 0;
  for (let i = 1; i <= 4; i++) {
    const r = failedAttempt(count, 5, 15, T0);
    assert.deepEqual(r, { failedAttempts: i, cooldownUntil: null, locked: false });
    count = r.failedAttempts;
  }
});

test('throttle: failure number CFG-002 pauses for CFG-003 minutes and resets the counter', () => {
  const r = failedAttempt(4, 5, 15, T0);
  assert.equal(r.locked, true);
  assert.equal(r.failedAttempts, 0);
  assert.equal(r.cooldownUntil?.toISOString(), plus(T0, 15 * 60_000).toISOString());
});

test('throttle: the numbers come from the arguments', () => {
  assert.equal(failedAttempt(0, 1, 1, T0).locked, true);
  assert.equal(failedAttempt(1, 3, 2, T0).locked, false);
  assert.equal(failedAttempt(2, 3, 2, T0).cooldownUntil?.getTime(), T0.getTime() + 120_000);
});

test('pause: paused strictly before the end, free at exactly the end', () => {
  const until = plus(T0, 60_000);
  assert.equal(isPaused(until, plus(until, -1)), true);
  assert.equal(isPaused(until, until), false);
  assert.equal(isPaused(null, T0), false);
});

test('retry_after: whole seconds rounded up, at least 1 while paused, 0 when free', () => {
  const until = plus(T0, 1500);
  assert.equal(retryAfterSeconds(until, T0), 2);
  assert.equal(retryAfterSeconds(until, plus(T0, 1499)), 1);
  assert.equal(retryAfterSeconds(until, until), 0);
  assert.equal(retryAfterSeconds(null, T0), 0);
});

test('idle: valid at exactly CFG-001 minutes, expired one second later', () => {
  const limit = 30 * 60_000;
  assert.equal(isIdleExpired(T0, plus(T0, limit), 30), false);
  assert.equal(isIdleExpired(T0, plus(T0, limit + 1000), 30), true);
});

test('touch: at most once a minute', () => {
  assert.equal(TOUCH_INTERVAL_SECONDS, 60);
  assert.equal(shouldTouch(T0, plus(T0, 59_999)), false);
  assert.equal(shouldTouch(T0, plus(T0, 60_000)), true);
});

test('CFG-001 to CFG-003 rule: a whole number of 1 or more', () => {
  assert.deepEqual(positiveIntegerRule('1'), []);
  assert.deepEqual(positiveIntegerRule('30'), []);
  for (const bad of ['0', '-5', '1.5', 'abc', '', ' 5', '1e2', 7, undefined])
    assert.equal(positiveIntegerRule(bad).length, 1, String(bad));
});

// FS-17: password reset rules (FX-001, RULE-005; plan docs/plan-fs-17.md, task 2).

test('reset: the link is valid for 30 minutes (FX-001), a code constant', () => {
  assert.equal(RESET_TOKEN_MINUTES, 30);
  const created = new Date('2026-12-14T01:00:00Z');
  assert.equal(resetExpiry(created).toISOString(), '2026-12-14T01:30:00.000Z');
});

test('reset token state: valid at 29:59, expired at 30:00 and 30:01', () => {
  const created = new Date('2026-12-14T01:00:00Z');
  const row = { expiresAt: resetExpiry(created), usedAt: null };
  const after = (s: number) => new Date(created.getTime() + s * 1000);
  assert.equal(resetTokenState(row, after(29 * 60 + 59)), 'valid');
  assert.equal(resetTokenState(row, after(30 * 60)), 'expired');
  assert.equal(resetTokenState(row, after(30 * 60 + 1)), 'expired');
});

test('reset token state: used wins over valid and expired; no row is unknown', () => {
  const created = new Date('2026-12-14T01:00:00Z');
  const usedAt = new Date('2026-12-14T01:05:00Z');
  const row = { expiresAt: resetExpiry(created), usedAt };
  assert.equal(resetTokenState(row, new Date('2026-12-14T01:06:00Z')), 'used');
  assert.equal(resetTokenState(row, new Date('2026-12-14T02:00:00Z')), 'used');
  assert.equal(resetTokenState(null, new Date('2026-12-14T01:06:00Z')), 'unknown');
});

test('identifier: digits are an employee number; surrounding spaces are ignored', () => {
  assert.deepEqual(classifyIdentifier('900001'), { kind: 'employee_no', value: '900001' });
  assert.deepEqual(classifyIdentifier('  900001 '), { kind: 'employee_no', value: '900001' });
});

test('identifier: digits with spaces inside, letters, or nothing are invalid', () => {
  for (const bad of ['9000 01', '90a001', '', '   ', '-1', '1'.repeat(33), 12, null, undefined])
    assert.deepEqual(classifyIdentifier(bad), { kind: 'invalid' });
});

test('identifier: text with @ is an email, compared without regard to case', () => {
  assert.deepEqual(classifyIdentifier('Some.One@Example.TEST'), {
    kind: 'email',
    value: 'some.one@example.test',
  });
  assert.deepEqual(classifyIdentifier(' a@b.test '), { kind: 'email', value: 'a@b.test' });
});

test('identifier: a malformed or too long email is invalid', () => {
  const long = 'a'.repeat(250) + '@b.test';
  for (const bad of ['@b.test', 'a@', 'a@@b.test', 'a b@c.test', 'a@b', long])
    assert.deepEqual(classifyIdentifier(bad), { kind: 'invalid' });
});

test('per-user limit: 3 requests in 60 minutes; the 4th is refused', () => {
  assert.equal(RESET_USER_LIMIT, 3);
  assert.equal(RESET_USER_WINDOW_MINUTES, 60);
  assert.equal(userResetAllowed(0), true);
  assert.equal(userResetAllowed(2), true);
  assert.equal(userResetAllowed(3), false);
  assert.equal(userResetAllowed(4), false);
});

test('sliding window: 10 per minute per address; the 11th waits until the oldest leaves', () => {
  assert.equal(RESET_ADDRESS_LIMIT, 10);
  assert.equal(RESET_ADDRESS_WINDOW_SECONDS, 60);
  const t0 = Date.parse('2026-12-14T01:00:00Z');
  let hits: number[] = [];
  for (let i = 0; i < 10; i += 1) {
    const r = slidingWindow(hits, t0 + i * 1000, 60_000, 10);
    assert.equal(r.allowed, true);
    hits = r.hits;
  }
  const refused = slidingWindow(hits, t0 + 10_000, 60_000, 10);
  assert.equal(refused.allowed, false);
  assert.equal(refused.retryAfterSeconds, 50);
  assert.equal(refused.hits.length, 10);
  // at t0 + 60 s the first hit has left the window
  const later = slidingWindow(refused.hits, t0 + 60_000, 60_000, 10);
  assert.equal(later.allowed, true);
  assert.equal(later.hits.length, 10);
});

test('sliding window: a refused hit is not counted; the input array is not changed', () => {
  const t0 = 1_000_000;
  const hits = [t0, t0 + 1];
  const r = slidingWindow(hits, t0 + 2, 60_000, 2);
  assert.equal(r.allowed, false);
  assert.equal(r.retryAfterSeconds, 60);
  assert.deepEqual(hits, [t0, t0 + 1]);
});
