// Job queue rules (FS-13, docs/plan-fs-13.md, decisions 1 and 2). Pure: no I/O, no clock read; the
// caller passes the time in.

/** First retry delay in seconds (decision 1). */
export const BACKOFF_BASE_SECONDS = 60;
/** The longest retry delay in seconds: 1 hour (decision 1). */
export const BACKOFF_CAP_SECONDS = 3600;

/**
 * Delay before the next try after a failed attempt (decision 1): 60 s x 2^(attempts - 1), capped at
 * 1 hour. `attempts` is the number of claims so far (1 after the first try). Any other value is refused.
 */
export function backoffSeconds(attempts: number): number {
  if (!Number.isInteger(attempts) || attempts < 1)
    throw new RangeError('attempts must be a whole number of 1 or more.');
  // 2^6 x 60 s already passes the cap; stop early so a large count never overflows.
  if (attempts > 7) return BACKOFF_CAP_SECONDS;
  return Math.min(BACKOFF_BASE_SECONDS * 2 ** (attempts - 1), BACKOFF_CAP_SECONDS);
}

/** Largest `every:<minutes>` value: one day. A longer cycle is a `daily:` schedule. */
export const EVERY_MAX_MINUTES = 1440;

/**
 * The organisation's offset from UTC (Asia/Manila, CONFIGURATION SY-011): UTC+08:00 all year (the
 * Philippines has no daylight saving time), so a fixed offset is exact.
 */
export const ORG_UTC_OFFSET_MINUTES = 8 * 60;

/** A parsed `job_schedule.cadence` (decision 2): only these two forms exist. */
export type Cadence =
  { kind: 'every'; minutes: number } | { kind: 'daily'; hour: number; minute: number };

/** An unknown or malformed cadence. The scheduler skips the row and logs it; nothing is guessed. */
export class CadenceError extends Error {
  readonly code = 'CADENCE_INVALID';
  constructor() {
    super('Cadence must be every:<minutes> (1 to 1440) or daily:<HH:MM> (Asia/Manila).');
    this.name = 'CadenceError';
  }
}

const EVERY_RE = /^every:([1-9][0-9]{0,3})$/;
const DAILY_RE = /^daily:([01][0-9]|2[0-3]):([0-5][0-9])$/;

/** Parses a cadence text exactly (no spaces, no other forms); throws CadenceError otherwise. */
export function parseCadence(text: unknown): Cadence {
  if (typeof text !== 'string') throw new CadenceError();
  const every = EVERY_RE.exec(text);
  if (every) {
    const minutes = Number(every[1]);
    if (minutes > EVERY_MAX_MINUTES) throw new CadenceError();
    return { kind: 'every', minutes };
  }
  const daily = DAILY_RE.exec(text);
  if (daily) return { kind: 'daily', hour: Number(daily[1]), minute: Number(daily[2]) };
  throw new CadenceError();
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * The next run time strictly after `now` (decision 2). `every:<n>`: now + n minutes. `daily:<HH:MM>`:
 * the next HH:MM in Asia/Manila after now (today's if it is still ahead, else tomorrow's). Missed
 * slots are never replayed: the result is always after `now`.
 */
export function nextRunAt(cadence: string, now: Date): Date {
  const t = now.getTime();
  if (!Number.isFinite(t)) throw new RangeError('now must be a valid date.');
  const c = parseCadence(cadence);
  if (c.kind === 'every') return new Date(t + c.minutes * MINUTE_MS);
  const offsetMs = ORG_UTC_OFFSET_MINUTES * MINUTE_MS;
  // Midnight of the organisation's calendar day that contains `now`, as a UTC instant.
  const localMidnight = Math.floor((t + offsetMs) / DAY_MS) * DAY_MS - offsetMs;
  let next = localMidnight + (c.hour * 60 + c.minute) * MINUTE_MS;
  if (next <= t) next += DAY_MS;
  return new Date(next);
}
