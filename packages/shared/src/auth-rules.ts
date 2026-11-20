// Authentication rules (FS-14; PLAN section 4; CONFIGURATION CFG-001 to CFG-003 and FX-002). Pure: the
// caller passes `now` and the CFG values; nothing here does I/O or reads the clock.
import type { FieldProblem } from './settings-rules.js';

/** FX-002 (CFG-006): at least 8 characters. */
export const PASSWORD_MIN_LENGTH = 8;
/** Input guard against slow-hash abuse (Leo, issue #103, decision 5); not a password policy. */
export const PASSWORD_MAX_LENGTH = 128;
/** `last_activity` is written at most once a minute per session (API-CONTRACT, auth.me). */
export const TOUCH_INTERVAL_SECONDS = 60;

const problem = (code: string, message: string): FieldProblem => ({
  path: 'password',
  code,
  message,
});

/**
 * FX-002: 8 to 128 characters (code points), at least one letter and one number, and not equal to the
 * current password. `sameAsCurrent` is decided by the caller (it verifies the new password against the
 * current hash). A message never contains the submitted value.
 */
export function checkPassword(value: unknown, sameAsCurrent: boolean): FieldProblem[] {
  if (typeof value !== 'string') return [problem('FORMAT', 'Must be text.')];
  const length = [...value].length;
  const problems: FieldProblem[] = [];
  if (length < PASSWORD_MIN_LENGTH)
    problems.push(
      problem('TOO_SHORT', `Must have at least ${String(PASSWORD_MIN_LENGTH)} characters.`),
    );
  if (length > PASSWORD_MAX_LENGTH)
    problems.push(
      problem('TOO_LONG', `Must have at most ${String(PASSWORD_MAX_LENGTH)} characters.`),
    );
  if (length >= PASSWORD_MIN_LENGTH && length <= PASSWORD_MAX_LENGTH) {
    if (!/\p{L}/u.test(value)) problems.push(problem('NEEDS_LETTER', 'Must contain a letter.'));
    if (!/\p{N}/u.test(value)) problems.push(problem('NEEDS_DIGIT', 'Must contain a number.'));
    if (sameAsCurrent)
      problems.push(problem('SAME_AS_CURRENT', 'Must be different from the current password.'));
  }
  return problems;
}

export interface FailedAttemptResult {
  failedAttempts: number;
  cooldownUntil: Date | null;
  locked: boolean;
}

/**
 * One more wrong password. Below `maxFailures` (CFG-002) the count goes up by one; at `maxFailures` the
 * account is paused until now + `pauseMinutes` (CFG-003) and the counter resets to 0.
 */
export function failedAttempt(
  currentFailures: number,
  maxFailures: number,
  pauseMinutes: number,
  now: Date,
): FailedAttemptResult {
  const next = currentFailures + 1;
  if (next >= maxFailures)
    return {
      failedAttempts: 0,
      cooldownUntil: new Date(now.getTime() + pauseMinutes * 60_000),
      locked: true,
    };
  return { failedAttempts: next, cooldownUntil: null, locked: false };
}

/** Paused while `cooldownUntil` is later than `now`; free at exactly the end. */
export function isPaused(cooldownUntil: Date | null, now: Date): boolean {
  return cooldownUntil !== null && cooldownUntil.getTime() > now.getTime();
}

/** Whole seconds left in the pause, rounded up; 0 when not paused. */
export function retryAfterSeconds(cooldownUntil: Date | null, now: Date): number {
  if (cooldownUntil === null || !isPaused(cooldownUntil, now)) return 0;
  return Math.ceil((cooldownUntil.getTime() - now.getTime()) / 1000);
}

/** CFG-001: a session is valid while now - last activity <= idleMinutes; checked at the next request. */
export function isIdleExpired(lastActivity: Date, now: Date, idleMinutes: number): boolean {
  return now.getTime() - lastActivity.getTime() > idleMinutes * 60_000;
}

/** True when last_activity is at least a minute old, so the session row should be touched. */
export function shouldTouch(lastActivity: Date, now: Date): boolean {
  return now.getTime() - lastActivity.getTime() >= TOUCH_INTERVAL_SECONDS * 1000;
}
