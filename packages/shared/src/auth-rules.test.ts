// FS-14: pure authentication rules (PLAN section 4; CONFIGURATION CFG-001 to CFG-003, FX-002).
// "now" is always an argument; nothing here reads the clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPassword,
  failedAttempt,
  isIdleExpired,
  isPaused,
  retryAfterSeconds,
  shouldTouch,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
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
