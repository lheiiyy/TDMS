// Date kernel (FS-06, port of archive/apps-script/src/rules/dates.js, slice 1-001; RULE-082). Pure civil-date arithmetic on yyyy-mm-dd strings and ISO-8601 UTC timestamps.
// No Date, no clock, no settings: "today" comes from a Clock port passed in, and the working weekdays and the holiday check are inputs
// (CFG-108 and CFG-020 are read by a service, never here). Dates are the proleptic Gregorian calendar; weekdays are ISO (Monday 1 to Sunday 7).

const MS_PER_DAY = 86400000;
const MAX_SEARCH_DAYS = 3660;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z$/;
const MIN_MS = -62135596800000; // 0001-01-01T00:00:00.000Z
const MAX_MS = 253402300799999; // 9999-12-31T23:59:59.999Z

interface Civil {
  y: number;
  m: number;
  d: number;
}

/** Working-day options: the working weekdays (ISO 1 to 7) and an optional holiday check. */
export interface WorkingDayOptions {
  workingWeekdays: number[];
  isHoliday?: (date: string) => boolean;
}

/** The Clock port as the date kernel needs it. */
export interface DateClock {
  today(): string;
}

interface Calendar {
  days: Record<number, boolean>;
  isHoliday: (date: string) => boolean;
}

function fail(code: string, message: string): Error & { code: string } {
  const e = new Error(message) as Error & { code: string };
  e.code = code;
  return e;
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
}

function validParts(y: number, m: number, d: number): boolean {
  return y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

// Days since 1970-01-01 for a civil date (Howard Hinnant's days_from_civil).
function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z0: number): Civil {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return { y, m, d };
}

function pad(n: number, w: number): string {
  let s = String(n);
  while (s.length < w) s = '0' + s;
  return s;
}

function format(p: Civil): string {
  return pad(p.y, 4) + '-' + pad(p.m, 2) + '-' + pad(p.d, 2);
}

function parse(s: unknown): Civil {
  const m = typeof s === 'string' ? DATE_RE.exec(s) : null;
  if (!m) throw fail('INVALID_DATE', 'Expected a date as yyyy-mm-dd.');
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!validParts(y, mo, d)) throw fail('INVALID_DATE', 'Not a real calendar date.');
  return { y, m: mo, d };
}

function toDays(s: unknown): number {
  const p = parse(s);
  return daysFromCivil(p.y, p.m, p.d);
}

function fromDays(n: number): string {
  const p = civilFromDays(n);
  if (p.y < 1 || p.y > 9999)
    throw fail('INVALID_DATE', 'The date is outside the years 0001 to 9999.');
  return format(p);
}

function requireInteger(n: unknown, what: string): asserts n is number {
  if (typeof n !== 'number' || !Number.isInteger(n))
    throw fail('INVALID_ARGUMENT', what + ' must be a whole number.');
}

export function isValidDate(s: unknown): boolean {
  const m = typeof s === 'string' ? DATE_RE.exec(s) : null;
  return !!m && validParts(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function weekday(s: string): number {
  const n = toDays(s); // 1970-01-01 was a Thursday (4)
  return ((((n + 3) % 7) + 7) % 7) + 1;
}

export function addDays(s: string, n: number): string {
  requireInteger(n, 'The number of days');
  return fromDays(toDays(s) + n);
}

export function daysBetween(a: string, b: string): number {
  return toDays(b) - toDays(a);
}

export function startOfMonth(s: string): string {
  const p = parse(s);
  return format({ y: p.y, m: p.m, d: 1 });
}

export function endOfMonth(s: string): string {
  const p = parse(s);
  return format({ y: p.y, m: p.m, d: daysInMonth(p.y, p.m) });
}

function requireIsoWeekday(w: unknown): asserts w is number {
  if (typeof w !== 'number' || !Number.isInteger(w) || w < 1 || w > 7)
    throw fail(
      'INVALID_ARGUMENT',
      'A weekday must be a whole number from 1 (Monday) to 7 (Sunday).',
    );
}

export function firstWeekdayOnOrAfter(s: string, w: number): string {
  requireIsoWeekday(w);
  return addDays(s, (w - weekday(s) + 7) % 7);
}

export function firstThursdayOnOrAfter(s: string): string {
  return firstWeekdayOnOrAfter(s, 4);
}

function checkCalendar(opts: unknown): Calendar {
  if (!opts || typeof opts !== 'object')
    throw fail('INVALID_ARGUMENT', 'The working-day options are required.');
  const o = opts as { workingWeekdays?: unknown; isHoliday?: unknown };
  const list = o.workingWeekdays;
  if (!Array.isArray(list) || list.length === 0)
    throw fail('INVALID_ARGUMENT', 'workingWeekdays must be a non-empty list of weekdays 1 to 7.');
  const seen: Record<number, boolean> = {};
  for (let i = 0; i < list.length; i++) {
    const w: unknown = list[i];
    requireIsoWeekday(w);
    if (seen[w]) throw fail('INVALID_ARGUMENT', 'workingWeekdays must not repeat a weekday.');
    seen[w] = true;
  }
  if (o.isHoliday !== undefined && typeof o.isHoliday !== 'function')
    throw fail('INVALID_ARGUMENT', 'isHoliday must be a function.');
  return {
    days: seen,
    isHoliday: (o.isHoliday as ((date: string) => boolean) | undefined) ?? (() => false),
  };
}

function working(s: string, cal: Calendar): boolean {
  return cal.days[weekday(s)] === true && (cal.isHoliday(s) as unknown) !== true;
}

export function isWorkingDay(s: string, opts: WorkingDayOptions): boolean {
  const cal = checkCalendar(opts);
  return working(s, cal);
}

// The nth working day after s (day 0 is s itself, whether or not it is a working day). n is a count of working days, 0 or more.
export function addWorkingDays(s: string, n: number, opts: WorkingDayOptions): string {
  const cal = checkCalendar(opts);
  requireInteger(n, 'The number of working days');
  if (n < 0) throw fail('INVALID_ARGUMENT', 'The number of working days must not be negative.');
  let cur = s;
  parse(cur);
  let left = n;
  let searched = 0;
  while (left > 0) {
    cur = addDays(cur, 1);
    searched += 1;
    if (working(cur, cal)) {
      left -= 1;
      searched = 0;
    } else if (searched > MAX_SEARCH_DAYS) {
      throw fail('NO_WORKING_DAY', 'No working day was found.');
    }
  }
  return cur;
}

// Today in the organisation time zone, from the Clock port (the adapter owns the zone, CFG-104).
export function businessDate(clock: DateClock): string {
  if (!clock || typeof clock.today !== 'function')
    throw fail('INVALID_ARGUMENT', 'A Clock port with today() is required.');
  const s = clock.today();
  parse(s);
  return s;
}

/** Parses a strict UTC timestamp to milliseconds since the epoch. Exported as `timestampToMs`. */
export function timestampToMs(s: unknown): number {
  const m = typeof s === 'string' ? TS_RE.exec(s) : null;
  if (!m) throw fail('INVALID_TIMESTAMP', 'Expected a UTC timestamp as yyyy-mm-ddThh:mm:ss.sssZ.');
  const p = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const se = Number(m[6]);
  const ms = Number(m[7]);
  if (!validParts(p.y, p.m, p.d) || h > 23 || mi > 59 || se > 59)
    throw fail('INVALID_TIMESTAMP', 'Not a real timestamp.');
  return daysFromCivil(p.y, p.m, p.d) * MS_PER_DAY + ((h * 60 + mi) * 60 + se) * 1000 + ms;
}

export function isValidTimestamp(s: unknown): boolean {
  try {
    timestampToMs(s);
    return true;
  } catch {
    return false;
  }
}

export function msToTimestamp(ms: number): string {
  if (typeof ms !== 'number' || !Number.isInteger(ms))
    throw fail('INVALID_ARGUMENT', 'Milliseconds must be a whole number.');
  if (ms < MIN_MS || ms > MAX_MS)
    throw fail('INVALID_ARGUMENT', 'Milliseconds are outside the years 0001 to 9999.');
  const day = Math.floor(ms / MS_PER_DAY);
  const rest = ms - day * MS_PER_DAY;
  const h = Math.floor(rest / 3600000);
  const mi = Math.floor((rest % 3600000) / 60000);
  const se = Math.floor((rest % 60000) / 1000);
  return (
    fromDays(day) +
    'T' +
    pad(h, 2) +
    ':' +
    pad(mi, 2) +
    ':' +
    pad(se, 2) +
    '.' +
    pad(rest % 1000, 3) +
    'Z'
  );
}
