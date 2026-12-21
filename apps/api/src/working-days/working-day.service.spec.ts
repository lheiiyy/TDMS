import 'reflect-metadata';
import { dates } from '@tdms/shared';
import type { Transaction } from '../database/transaction.js';
import type { UnitOfWork } from '../database/unit-of-work.js';
import type { HolidayRow, HolidaysRepository } from '../holidays/holidays.repository.js';
import {
  SETTING_DEFINITIONS,
  SettingRegistry,
  TOTAL_100_GROUPS,
} from '../settings/setting-registry.js';
import type { SettingsService } from '../settings/settings.service.js';
import { WorkingDayService } from './working-day.service.js';

interface Version {
  from: string;
  value: string;
}
type Holiday = Pick<HolidayRow, 'date' | 'scope'> & { is_active?: boolean };

const TODAY = '2026-11-16';
const MON_TO_FRI = [{ from: '2026-01-01', value: '[1,2,3,4,5]' }];
const FRIDAY = '2026-11-20';

/** The service over fakes: the setting versions and the holiday rows are the only inputs. */
function build(versions: Version[], holidays: Holiday[] = []): WorkingDayService {
  const settings = {
    getEffective: (key: string, date?: string) => {
      const on = date ?? TODAY;
      const hit = versions
        .filter((v) => key === 'CFG-108' && v.from <= on)
        .sort((a, b) => b.from.localeCompare(a.from))[0];
      if (!hit)
        return Promise.reject(Object.assign(new Error('missing'), { code: 'CONFIG_MISSING' }));
      return Promise.resolve({ value: hit.value });
    },
  } as unknown as SettingsService;
  const repo = {
    listHolidays: (
      _tx: Transaction,
      f: { from?: string; to?: string; activeOnly: boolean },
    ): Promise<Holiday[]> =>
      Promise.resolve(
        holidays.filter(
          (h) =>
            (!f.activeOnly || h.is_active !== false) &&
            (f.from === undefined || h.date >= f.from) &&
            (f.to === undefined || h.date <= f.to),
        ),
      ),
  } as unknown as HolidaysRepository;
  const uow = { run: (fn: (tx: Transaction) => unknown) => fn({} as Transaction) } as UnitOfWork;
  return new WorkingDayService(uow, settings, repo);
}

describe('CFG-108 registration (FS-11 acceptance 5)', () => {
  it('CFG-108 is registered with its documented default and its rule (FS-14 adds CFG-001 to CFG-003, FS-25 the two CFG-062 values, FS-20 CFG-105, FS-26 CFG-093)', () => {
    expect(SETTING_DEFINITIONS.map((d) => d.key)).toEqual([
      'CFG-108',
      'CFG-001',
      'CFG-002',
      'CFG-003',
      'CFG-062.photos_per_finding',
      'CFG-062.max_file_size_mb',
      'CFG-105',
      'CFG-093',
    ]);
    const def = new SettingRegistry(SETTING_DEFINITIONS, TOTAL_100_GROUPS).get('CFG-108')!;
    expect(def.valueType).toBe('json');
    expect(def.defaultValue).toBe('[1,2,3,4,5]');
    expect(def.rule!(def.defaultValue)).toEqual([]);
    for (const bad of ['[]', '[1,2,3,4,5,6,7,1]', '[0]', '[8]', '[1,1]'])
      expect(def.rule!(bad).length).toBeGreaterThan(0);
  });

  it('the weights groups and the stage targets stay unregistered', () => {
    const registry = new SettingRegistry(SETTING_DEFINITIONS, TOTAL_100_GROUPS);
    for (const key of ['CFG-035', 'CFG-044', 'CFG-045', 'CFG-080', 'CFG-060', 'CFG-020'])
      expect(registry.get(key)).toBeUndefined();
    expect(TOTAL_100_GROUPS).toEqual([]);
  });
});

describe('WorkingDayService stage-target vectors (FS-11 acceptance 4, RULE-065)', () => {
  it('Failed to Scheduled, 7 working days across a weekend and a holiday', async () => {
    // Fri 20 Nov; Mon 23 to Fri 27 = 5; Sat, Sun; Mon 30 holiday; Tue 1 Dec = 6; Wed 2 Dec = 7.
    const svc = build(MON_TO_FRI, [{ date: '2026-11-30', scope: null }]);
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-12-02');
    // the same answer as the FS-06 kernel given the same inputs
    expect(await svc.dueDate(FRIDAY, 7)).toBe(
      dates.addWorkingDays(FRIDAY, 7, {
        workingWeekdays: [1, 2, 3, 4, 5],
        isHoliday: (d) => d === '2026-11-30',
      }),
    );
    // without the holiday the target is one working day earlier
    expect(await build(MON_TO_FRI).dueDate(FRIDAY, 7)).toBe('2026-12-01');
  });

  it('changed weekdays (Monday to Saturday) move the target', async () => {
    // Sat 21 = 1; Mon 23 to Fri 27 = 6; Sat 28 = 7.
    const svc = build([{ from: '2026-01-01', value: '[1,2,3,4,5,6]' }]);
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-11-28');
  });

  it('a holiday on a non-working weekday changes nothing', async () => {
    const svc = build(MON_TO_FRI, [{ date: '2026-11-28', scope: null }]); // a Saturday
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-12-01');
    expect(await svc.isWorkingDay('2026-11-28')).toBe(false);
  });

  it('other stage targets are plain parameters; none has a value here', async () => {
    const svc = build(MON_TO_FRI);
    expect(await svc.dueDate(FRIDAY, 3)).toBe('2026-11-25');
    expect(await svc.dueDate(FRIDAY, 10)).toBe('2026-12-04');
    expect(await svc.dueDate(FRIDAY, 0)).toBe(FRIDAY);
    // no default target: the parameter is required
    await expect(svc.dueDate(FRIDAY, undefined as unknown as number)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });
});

describe('WorkingDayService counting rule (FS-11 decision 1)', () => {
  it('day 0 is the start, working or not; addWorkingDays gives the nth working day after it', async () => {
    const svc = build(MON_TO_FRI);
    expect(await svc.addWorkingDays('2026-11-21', 1)).toBe('2026-11-23'); // Saturday start
    expect(await svc.addWorkingDays('2026-11-20', 1)).toBe('2026-11-23'); // Friday start
    expect(await svc.addWorkingDays('2026-11-21', 0)).toBe('2026-11-21');
  });

  it('isWorkingDay: weekday in CFG-108 and not an active holiday', async () => {
    const svc = build(MON_TO_FRI, [
      { date: '2026-11-30', scope: null },
      { date: '2026-12-01', scope: null, is_active: false },
    ]);
    expect(await svc.isWorkingDay('2026-11-27')).toBe(true);
    expect(await svc.isWorkingDay('2026-11-29')).toBe(false); // Sunday
    expect(await svc.isWorkingDay('2026-11-30')).toBe(false); // holiday
    expect(await svc.isWorkingDay('2026-12-01')).toBe(true); // deactivated holiday
  });

  it('countWorkingDays is the inverse of addWorkingDays (the start day is not counted)', async () => {
    const svc = build(MON_TO_FRI, [{ date: '2026-11-30', scope: null }]);
    expect(await svc.countWorkingDays(FRIDAY, '2026-12-02')).toBe(7);
    expect(await svc.countWorkingDays(FRIDAY, FRIDAY)).toBe(0);
    expect(await svc.countWorkingDays(FRIDAY, '2026-11-22')).toBe(0); // only a weekend after it
    expect(await svc.countWorkingDays('2026-11-22', '2026-11-23')).toBe(1);
    for (const n of [1, 5, 12, 30])
      expect(await svc.countWorkingDays(FRIDAY, await svc.addWorkingDays(FRIDAY, n))).toBe(n);
  });

  it('a scoped holiday applies only to its scope; a nationwide one applies to every scope', async () => {
    const svc = build(MON_TO_FRI, [
      { date: '2026-11-25', scope: 'Scope A' },
      { date: '2026-11-30', scope: null },
    ]);
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-12-02');
    expect(await svc.dueDate(FRIDAY, 7, 'Scope A')).toBe('2026-12-03');
    expect(await svc.dueDate(FRIDAY, 7, 'Scope B')).toBe('2026-12-02');
    expect(await svc.isWorkingDay('2026-11-25', { scope: 'Scope A' })).toBe(false);
    expect(await svc.isWorkingDay('2026-11-25')).toBe(true);
  });

  it('uses the CFG-108 version in force today, or on asOf when given', async () => {
    const svc = build([...MON_TO_FRI, { from: '2026-12-01', value: '[1,2,3,4,5,6]' }]);
    expect(await svc.isWorkingDay('2026-12-05')).toBe(false); // Saturday, today's version
    expect(await svc.isWorkingDay('2026-12-05', { asOf: '2026-12-01' })).toBe(true);
  });
});

describe('WorkingDayService refusals', () => {
  it('no CFG-108 row gives CONFIG_MISSING, never a guessed default', async () => {
    await expect(build([]).dueDate(FRIDAY, 7)).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
    await expect(build([]).isWorkingDay(FRIDAY)).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
  });

  it('a stored value that breaks the rule gives CONFIG_MISSING', async () => {
    for (const value of ['[]', '[1,1]', '[8]', '1,2,3,4,5'])
      await expect(
        build([{ from: '2026-01-01', value }]).addWorkingDays(FRIDAY, 1),
      ).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
  });

  it('bad dates, counts, scope and asOf give VALIDATION', async () => {
    const svc = build(MON_TO_FRI);
    const v = { code: 'VALIDATION' };
    await expect(svc.isWorkingDay('2026-02-30')).rejects.toMatchObject(v);
    await expect(svc.addWorkingDays('20/11/2026', 1)).rejects.toMatchObject(v);
    await expect(svc.addWorkingDays(FRIDAY, -1)).rejects.toMatchObject(v);
    await expect(svc.addWorkingDays(FRIDAY, 1.5)).rejects.toMatchObject(v);
    await expect(svc.countWorkingDays(FRIDAY, '2026-11-19')).rejects.toMatchObject(v);
    await expect(svc.dueDate(FRIDAY, 7, ' ')).rejects.toMatchObject(v);
    await expect(svc.isWorkingDay(FRIDAY, { asOf: 'today' })).rejects.toMatchObject(v);
  });
});
