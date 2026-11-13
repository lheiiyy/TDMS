// Date kernel (slice 1-001, TEST family PLAT). Pure civil-date arithmetic: yyyy-mm-dd strings in, strings out.
// The Handover vectors are the Juan Luna trainee. Node's own Date is used here only as an oracle, never inside src/rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Dates from './dates.js';

// The vectors deliberately pass wrong types to prove the kernel refuses them, so the module is used through a loose view.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const D = Dates as unknown as Record<string, (...args: any[]) => any>;

const MON_FRI = [1, 2, 3, 4, 5];

function throwsCode(fn: () => unknown, code: string) {
  assert.throws(fn, (e: { code?: string }) => e.code === code);
}

test('validation: accepts real calendar dates and refuses everything else', () => {
  for (const ok of ['2026-10-05', '2024-02-29', '2000-02-29', '1999-12-31', '2026-01-01'])
    assert.equal(D.isValidDate(ok), true, ok);
  for (const bad of [
    '2026-02-30',
    '2025-02-29',
    '1900-02-29',
    '2026-13-01',
    '2026-00-10',
    '2026-10-00',
    '2026-10-32',
    '2026-1-05',
    '26-10-05',
    '2026/10/05',
    ' 2026-10-05',
    '2026-10-05 ',
    '2026-10-05T00:00:00Z',
    '',
    'today',
    null,
    undefined,
    20261005,
    new Object(),
  ]) {
    assert.equal(D.isValidDate(bad), false, String(bad));
  }
});

test('weekday: ISO numbering, Monday 1 to Sunday 7', () => {
  assert.equal(D.weekday('2026-10-05'), 1);
  assert.equal(D.weekday('2026-10-08'), 4);
  assert.equal(D.weekday('2026-10-09'), 5);
  assert.equal(D.weekday('2026-10-10'), 6);
  assert.equal(D.weekday('2026-10-11'), 7);
  assert.equal(D.weekday('2000-01-01'), 6);
  assert.equal(D.weekday('1970-01-01'), 4);
});

test('addDays: crosses month, year and leap-day boundaries in both directions', () => {
  assert.equal(D.addDays('2026-10-05', 0), '2026-10-05');
  assert.equal(D.addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(D.addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(D.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(D.addDays('2024-02-29', 1), '2024-03-01');
  assert.equal(D.addDays('2025-02-28', 1), '2025-03-01');
  assert.equal(D.addDays('2026-10-05', 366), '2027-10-06');
  assert.equal(D.addDays('2026-10-05', -277), '2026-01-01');
});

test('addDays and daysBetween refuse bad input', () => {
  throwsCode(() => D.addDays('2026-02-30', 1), 'INVALID_DATE');
  throwsCode(() => D.addDays('2026-10-05', 1.5), 'INVALID_ARGUMENT');
  throwsCode(() => D.addDays('2026-10-05', '3'), 'INVALID_ARGUMENT');
  throwsCode(() => D.daysBetween('2026-10-05', 'x'), 'INVALID_DATE');
});

test('daysBetween: signed whole days', () => {
  assert.equal(D.daysBetween('2026-10-05', '2026-10-05'), 0);
  assert.equal(D.daysBetween('2026-10-05', '2026-11-16'), 42);
  assert.equal(D.daysBetween('2026-11-16', '2026-10-05'), -42);
  assert.equal(D.daysBetween('2026-10-05', '2026-12-10'), 66);
  assert.equal(D.daysBetween('2023-12-31', '2024-12-31'), 366);
});

test('month boundaries: first and last day, February in leap and common years', () => {
  assert.equal(D.startOfMonth('2026-10-17'), '2026-10-01');
  assert.equal(D.endOfMonth('2026-10-17'), '2026-10-31');
  assert.equal(D.endOfMonth('2026-11-01'), '2026-11-30');
  assert.equal(D.endOfMonth('2024-02-10'), '2024-02-29');
  assert.equal(D.endOfMonth('2025-02-10'), '2025-02-28');
  assert.equal(D.endOfMonth('1900-02-10'), '1900-02-28');
  assert.equal(D.endOfMonth('2000-02-10'), '2000-02-29');
  assert.equal(D.endOfMonth('2026-12-31'), '2026-12-31');
});

test('firstThursdayOnOrAfter: a Thursday returns itself, any other day moves forward', () => {
  assert.equal(D.firstThursdayOnOrAfter('2026-11-19'), '2026-11-19');
  assert.equal(D.firstThursdayOnOrAfter('2026-11-16'), '2026-11-19');
  assert.equal(D.firstThursdayOnOrAfter('2026-11-20'), '2026-11-26');
  assert.equal(D.firstThursdayOnOrAfter('2026-11-22'), '2026-11-26');
  assert.equal(D.firstThursdayOnOrAfter('2026-12-31'), '2026-12-31');
  assert.equal(D.firstThursdayOnOrAfter('2027-01-01'), '2027-01-07');
});

test('firstWeekdayOnOrAfter: any ISO weekday, bad weekday refused', () => {
  assert.equal(D.firstWeekdayOnOrAfter('2026-10-05', 1), '2026-10-05');
  assert.equal(D.firstWeekdayOnOrAfter('2026-10-05', 5), '2026-10-09');
  assert.equal(D.firstWeekdayOnOrAfter('2026-10-06', 1), '2026-10-12');
  throwsCode(() => D.firstWeekdayOnOrAfter('2026-10-05', 0), 'INVALID_ARGUMENT');
  throwsCode(() => D.firstWeekdayOnOrAfter('2026-10-05', 8), 'INVALID_ARGUMENT');
});

test('Handover vector, Juan Luna (Corporate): Training Start Mon 05 Oct 2026 -> tech val 19 Nov, exam 20 Nov, end 10 Dec (RULE-082)', () => {
  const start = '2026-10-05';
  assert.equal(D.weekday(start), 1);
  const techVal = D.firstThursdayOnOrAfter(D.addDays(start, 42));
  const exam = D.addDays(techVal, 1);
  const end = D.addDays(start, 66);
  assert.equal(techVal, '2026-11-19');
  assert.equal(exam, '2026-11-20');
  assert.equal(D.weekday(exam), 5);
  assert.equal(end, '2026-12-10');
});

test('working days: the weekday list is an input and holidays are excluded', () => {
  const none = () => false;
  assert.equal(D.isWorkingDay('2026-10-05', { workingWeekdays: MON_FRI, isHoliday: none }), true);
  assert.equal(D.isWorkingDay('2026-10-10', { workingWeekdays: MON_FRI, isHoliday: none }), false);
  assert.equal(D.isWorkingDay('2026-10-11', { workingWeekdays: MON_FRI, isHoliday: none }), false);
  assert.equal(
    D.isWorkingDay('2026-10-10', { workingWeekdays: [1, 2, 3, 4, 5, 6], isHoliday: none }),
    true,
  );
  assert.equal(
    D.isWorkingDay('2026-10-05', {
      workingWeekdays: MON_FRI,
      isHoliday: (d: string) => d === '2026-10-05',
    }),
    false,
  );
  assert.equal(
    D.isWorkingDay('2026-10-05', { workingWeekdays: MON_FRI }),
    true,
    'no holiday provider means no holidays',
  );
});

test('addWorkingDays: zero returns the date, Friday + 1 is Monday, weekends skipped', () => {
  const opts = { workingWeekdays: MON_FRI, isHoliday: () => false };
  assert.equal(D.addWorkingDays('2026-10-05', 0, opts), '2026-10-05');
  assert.equal(D.addWorkingDays('2026-10-05', 1, opts), '2026-10-06');
  assert.equal(D.addWorkingDays('2026-10-09', 1, opts), '2026-10-12');
  assert.equal(D.addWorkingDays('2026-10-10', 1, opts), '2026-10-12');
  assert.equal(D.addWorkingDays('2026-10-05', 5, opts), '2026-10-12');
  assert.equal(D.addWorkingDays('2026-10-05', 7, opts), '2026-10-14');
  assert.equal(D.addWorkingDays('2026-10-05', 10, opts), '2026-10-19');
});

test('addWorkingDays: holidays are skipped, including back-to-back and on a weekend', () => {
  const holidays = new Set(['2026-10-07', '2026-10-08', '2026-10-10']);
  const opts = { workingWeekdays: MON_FRI, isHoliday: (d: string) => holidays.has(d) };
  assert.equal(D.addWorkingDays('2026-10-05', 1, opts), '2026-10-06');
  assert.equal(D.addWorkingDays('2026-10-05', 2, opts), '2026-10-09');
  assert.equal(D.addWorkingDays('2026-10-05', 3, opts), '2026-10-12');
});

test('addWorkingDays: a six-day week and a single-day week follow the list', () => {
  assert.equal(
    D.addWorkingDays('2026-10-09', 1, { workingWeekdays: [1, 2, 3, 4, 5, 6] }),
    '2026-10-10',
  );
  assert.equal(
    D.addWorkingDays('2026-10-09', 2, { workingWeekdays: [1, 2, 3, 4, 5, 6] }),
    '2026-10-12',
  );
  assert.equal(D.addWorkingDays('2026-10-05', 2, { workingWeekdays: [1] }), '2026-10-19');
});

test('working days refuse a bad weekday list, a bad count and a calendar with no working day', () => {
  throwsCode(() => D.addWorkingDays('2026-10-05', 1, {}), 'INVALID_ARGUMENT');
  throwsCode(() => D.addWorkingDays('2026-10-05', 1), 'INVALID_ARGUMENT');
  for (const bad of [[], [0], [8], [1, 1], ['1'], [1.5], 'MTWTF', null]) {
    throwsCode(
      () => D.addWorkingDays('2026-10-05', 1, { workingWeekdays: bad }),
      'INVALID_ARGUMENT',
    );
    throwsCode(() => D.isWorkingDay('2026-10-05', { workingWeekdays: bad }), 'INVALID_ARGUMENT');
  }
  throwsCode(
    () => D.addWorkingDays('2026-10-05', -1, { workingWeekdays: MON_FRI }),
    'INVALID_ARGUMENT',
  );
  throwsCode(
    () => D.addWorkingDays('2026-10-05', 1.5, { workingWeekdays: MON_FRI }),
    'INVALID_ARGUMENT',
  );
  throwsCode(
    () => D.addWorkingDays('2026-10-05', 1, { workingWeekdays: MON_FRI, isHoliday: 'x' }),
    'INVALID_ARGUMENT',
  );
  throwsCode(
    () => D.addWorkingDays('2026-10-05', 1, { workingWeekdays: MON_FRI, isHoliday: () => true }),
    'NO_WORKING_DAY',
  );
});

test('businessDate: reads today from the Clock port and refuses an invalid answer', () => {
  assert.equal(D.businessDate({ today: () => '2026-10-17' }), '2026-10-17');
  throwsCode(() => D.businessDate({ today: () => '17/10/2026' }), 'INVALID_DATE');
  throwsCode(() => D.businessDate({}), 'INVALID_ARGUMENT');
  throwsCode(() => D.businessDate(null), 'INVALID_ARGUMENT');
});

test('timestamps: strict ISO-8601 UTC, parsed and formatted without Date', () => {
  assert.equal(D.isValidTimestamp('2026-10-17T03:25:10.964Z'), true);
  assert.equal(D.isValidTimestamp('2024-02-29T23:59:59.999Z'), true);
  for (const bad of [
    '2026-10-17T03:25:10Z',
    '2026-10-17T03:25:10.964+08:00',
    '2026-10-17 03:25:10.964Z',
    '2026-10-17T24:00:00.000Z',
    '2026-10-17T03:60:00.000Z',
    '2026-10-17T03:00:60.000Z',
    '2026-02-30T03:00:00.000Z',
    '2026-10-17',
    '',
    null,
    5,
  ]) {
    assert.equal(D.isValidTimestamp(bad), false, String(bad));
  }
  assert.equal(D.timestampToMs('1970-01-01T00:00:00.000Z'), 0);
  assert.equal(D.timestampToMs('2026-10-17T03:25:10.964Z'), 1792207510964);
  assert.equal(D.msToTimestamp(0), '1970-01-01T00:00:00.000Z');
  assert.equal(D.msToTimestamp(1792207510964), '2026-10-17T03:25:10.964Z');
  assert.equal(D.msToTimestamp(-1), '1969-12-31T23:59:59.999Z');
  throwsCode(() => D.timestampToMs('2026-10-17'), 'INVALID_TIMESTAMP');
  throwsCode(() => D.msToTimestamp(1.5), 'INVALID_ARGUMENT');
  throwsCode(() => D.msToTimestamp('0'), 'INVALID_ARGUMENT');
});

test('oracle: every day from 1900 to 2100 agrees with the platform Date (weekday, add days, month end, round trip)', () => {
  const ms = Date.UTC(1900, 0, 1);
  const days = Math.round((Date.UTC(2100, 11, 31) - ms) / 86400000);
  for (let i = 0; i <= days; i++) {
    const at = new Date(ms + i * 86400000);
    const iso = at.toISOString().slice(0, 10);
    assert.equal(D.isValidDate(iso), true, iso);
    const expectedWeekday = at.getUTCDay() === 0 ? 7 : at.getUTCDay();
    assert.equal(D.weekday(iso), expectedWeekday, iso);
    const plus = new Date(ms + (i + 45) * 86400000).toISOString().slice(0, 10);
    assert.equal(D.addDays(iso, 45), plus, iso);
    const eom = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0))
      .toISOString()
      .slice(0, 10);
    assert.equal(D.endOfMonth(iso), eom, iso);
    assert.equal(
      D.msToTimestamp(D.timestampToMs(iso + 'T12:34:56.789Z')),
      iso + 'T12:34:56.789Z',
      iso,
    );
    assert.equal(D.timestampToMs(iso + 'T12:34:56.789Z'), at.getTime() + 45296789, iso);
  }
});
