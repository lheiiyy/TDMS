// FS-13: job queue rules (docs/plan-fs-13.md, decisions 1 and 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKOFF_CAP_SECONDS,
  CadenceError,
  backoffSeconds,
  nextRunAt,
  parseCadence,
} from './jobs.js';

test('backoffSeconds: 60 s x 2^(attempts - 1), capped at 1 hour', () => {
  const table: [number, number][] = [
    [1, 60],
    [2, 120],
    [3, 240],
    [4, 480],
    [5, 960],
    [6, 1920],
    [7, 3600],
    [8, 3600],
    [1000, 3600],
  ];
  for (const [attempts, seconds] of table)
    assert.equal(backoffSeconds(attempts), seconds, `attempts ${attempts}`);
  assert.equal(BACKOFF_CAP_SECONDS, 3600);
});

test('backoffSeconds refuses a count that is not a whole number of 1 or more', () => {
  for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
    assert.throws(() => backoffSeconds(bad), RangeError, String(bad));
});

test('parseCadence accepts only every:<minutes> and daily:<HH:MM>', () => {
  assert.deepEqual(parseCadence('every:1'), { kind: 'every', minutes: 1 });
  assert.deepEqual(parseCadence('every:1440'), { kind: 'every', minutes: 1440 });
  assert.deepEqual(parseCadence('daily:00:00'), { kind: 'daily', hour: 0, minute: 0 });
  assert.deepEqual(parseCadence('daily:23:59'), { kind: 'daily', hour: 23, minute: 59 });
});

test('parseCadence refuses every other value with a typed error (never guessed)', () => {
  const bad = [
    '',
    'every:0',
    'every:01',
    'every:1441',
    'every:-5',
    'every: 5',
    'every:5 ',
    'EVERY:5',
    'daily:24:00',
    'daily:7:00',
    'daily:07:60',
    'daily:07:00:00',
    'weekly:mon',
    '0 2 * * *',
    null,
    5,
  ];
  for (const value of bad) {
    assert.throws(
      () => parseCadence(value),
      (e: unknown) => e instanceof CadenceError && e.code === 'CADENCE_INVALID',
      String(value),
    );
  }
});

test('nextRunAt every:<n> is now + n minutes', () => {
  const now = new Date('2026-11-18T03:00:30.000Z');
  assert.equal(nextRunAt('every:15', now).toISOString(), '2026-11-18T03:15:30.000Z');
  assert.equal(nextRunAt('every:1440', now).toISOString(), '2026-11-19T03:00:30.000Z');
});

test('nextRunAt daily:<HH:MM> is the next HH:MM in Asia/Manila (UTC+08:00), strictly after now', () => {
  const cases: [string, string, string][] = [
    // 02:00 Manila = 18:00 UTC the day before.
    ['daily:02:00', '2026-11-18T10:00:00.000Z', '2026-11-18T18:00:00.000Z'],
    // Exactly at the slot: the next one is tomorrow (strictly after now).
    ['daily:02:00', '2026-11-18T18:00:00.000Z', '2026-11-19T18:00:00.000Z'],
    ['daily:02:00', '2026-11-18T17:59:59.999Z', '2026-11-18T18:00:00.000Z'],
    // Manila 07:30 = 23:30 UTC; now is Manila 07:00 on 19 Nov (23:00 UTC on 18 Nov).
    ['daily:07:30', '2026-11-18T23:00:00.000Z', '2026-11-18T23:30:00.000Z'],
    // Manila 23:59, now Manila 00:00 on 1 Jan (16:00 UTC on 31 Dec).
    ['daily:23:59', '2026-12-31T16:00:00.000Z', '2027-01-01T15:59:00.000Z'],
    ['daily:00:00', '2026-12-31T16:00:00.000Z', '2027-01-01T16:00:00.000Z'],
  ];
  for (const [cadence, now, expected] of cases)
    assert.equal(nextRunAt(cadence, new Date(now)).toISOString(), expected, `${cadence} @ ${now}`);
});

test('nextRunAt never replays missed slots: the result is always after now', () => {
  const now = new Date('2026-11-18T10:00:00.000Z');
  for (const cadence of ['every:1', 'every:60', 'daily:00:00', 'daily:18:00', 'daily:23:59'])
    assert.ok(nextRunAt(cadence, now).getTime() > now.getTime(), cadence);
});

test('nextRunAt refuses an unknown cadence and an invalid date', () => {
  assert.throws(() => nextRunAt('hourly', new Date()), CadenceError);
  assert.throws(() => nextRunAt('every:5', new Date(Number.NaN)), RangeError);
});
