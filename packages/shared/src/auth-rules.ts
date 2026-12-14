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

// FS-17: password reset (CONFIGURATION FX-001, RULE-005; plan docs/plan-fs-17.md). The limits and the
// validity are code constants, not settings (Leo, issue #164, decisions 2 and 3).

/** FX-001 (CFG-005): a reset link is valid for 30 minutes. */
export const RESET_TOKEN_MINUTES = 30;
/** At most 3 reset requests per user in 60 minutes; the 4th is answered the same way and does nothing. */
export const RESET_USER_LIMIT = 3;
export const RESET_USER_WINDOW_MINUTES = 60;
/** At most 10 calls of the reset routes per client address in 60 seconds (held in memory only). */
export const RESET_ADDRESS_LIMIT = 10;
export const RESET_ADDRESS_WINDOW_SECONDS = 60;
/** Longest identifier that is looked up: an employee number (as sign-in) or an email (RFC 5321 path). */
const MAX_EMPLOYEE_NO_LENGTH = 32;
const MAX_EMAIL_LENGTH = 254;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ResetIdentifier =
  { kind: 'employee_no'; value: string } | { kind: 'email'; value: string } | { kind: 'invalid' };

/**
 * The one `identifier` field of a reset request: digits are an employee number, text with `@` is an email
 * (lower case, so the lookup ignores case). Surrounding spaces are ignored; anything else is invalid. The
 * caller answers an invalid identifier exactly like an unknown one.
 */
export function classifyIdentifier(text: unknown): ResetIdentifier {
  if (typeof text !== 'string') return { kind: 'invalid' };
  const value = text.trim();
  if (/^[0-9]+$/.test(value) && value.length <= MAX_EMPLOYEE_NO_LENGTH)
    return { kind: 'employee_no', value };
  if (value.length <= MAX_EMAIL_LENGTH && EMAIL_RE.test(value))
    return { kind: 'email', value: value.toLowerCase() };
  return { kind: 'invalid' };
}

/** The end of a reset link's validity: created + 30 minutes (FX-001). */
export function resetExpiry(createdAt: Date): Date {
  return new Date(createdAt.getTime() + RESET_TOKEN_MINUTES * 60_000);
}

export type ResetTokenState = 'unknown' | 'used' | 'expired' | 'valid';

/**
 * A stored reset row against `now`: no row is unknown; a used row stays used; a row is valid while now is
 * before `expiresAt` and expired from that instant on (the same edge as the database `expires_at > now()`).
 */
export function resetTokenState(
  row: { expiresAt: Date; usedAt: Date | null } | null,
  now: Date,
): ResetTokenState {
  if (row === null) return 'unknown';
  if (row.usedAt !== null) return 'used';
  return now.getTime() < row.expiresAt.getTime() ? 'valid' : 'expired';
}

/** True while the user has fewer than RESET_USER_LIMIT requests in the window (the caller counts them). */
export function userResetAllowed(recentRequests: number): boolean {
  return recentRequests < RESET_USER_LIMIT;
}

export interface WindowResult {
  allowed: boolean;
  /** The hits still in the window, with this one added when it was allowed (a new array). */
  hits: number[];
  /** Whole seconds until the oldest hit leaves the window; 0 when allowed. */
  retryAfterSeconds: number;
}

/**
 * A sliding window: `hits` are earlier allowed hits (epoch milliseconds, oldest first). Hits older than
 * `windowMs` are dropped; the new hit is allowed while fewer than `limit` remain. A refused hit is not
 * counted, so a client that keeps calling is let in again once the window has room.
 */
export function slidingWindow(
  hits: readonly number[],
  nowMs: number,
  windowMs: number,
  limit: number,
): WindowResult {
  const kept = hits.filter((t) => nowMs - t < windowMs);
  if (kept.length < limit) return { allowed: true, hits: [...kept, nowMs], retryAfterSeconds: 0 };
  const oldest = kept[0]!;
  return {
    allowed: false,
    hits: kept,
    retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000)),
  };
}
