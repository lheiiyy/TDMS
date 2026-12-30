import 'reflect-metadata';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { HolidaysRepository } from '../holidays/holidays.repository.js';
import { HolidayService } from '../holidays/holidays.service.js';
import { FixedClock } from '../settings/clock.port.js';
import {
  SETTING_DEFINITIONS,
  SettingRegistry,
  TOTAL_100_GROUPS,
} from '../settings/setting-registry.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import { SettingsService } from '../settings/settings.service.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { WorkingDayService } from './working-day.service.js';

describe('WorkingDayService (integration, real PostgreSQL; FS-11 PR 3)', () => {
  let db: TestDatabase;
  let settings: SettingsService;
  let holidays: HolidayService;
  let svc: WorkingDayService;
  const clock = new FixedClock('2026-11-16');
  const FRIDAY = '2026-11-20';

  beforeAll(async () => {
    db = await setUpTestDatabase();
    // FS-40-SETTINGSEED: migration 0027 loads the documented defaults; this spec starts from an empty settings table (guard lifted for this delete only).
    await db.prisma.$transaction([
      db.prisma.$executeRawUnsafe(`alter table settings disable trigger settings_no_update_delete`),
      db.prisma.$executeRawUnsafe(`delete from settings`),
      db.prisma.$executeRawUnsafe(`alter table settings enable trigger settings_no_update_delete`),
    ]);
    const uow = new UnitOfWork(db.prisma);
    const ids = new IdService(new IdCounterRepository());
    // The real registry of this build: CFG-108 only.
    settings = new SettingsService(
      uow,
      new SettingsRepository(),
      new SettingRegistry(SETTING_DEFINITIONS, TOTAL_100_GROUPS),
      clock,
      new AuditWriter(),
      ids,
    );
    const repo = new HolidaysRepository();
    holidays = new HolidayService(uow, repo, new AuditWriter(), new HistoryWriter(), ids);
    svc = new WorkingDayService(uow, settings, repo);
  });
  afterAll(async () => {
    await db.drop();
  });

  it('without a CFG-108 row every count gives CONFIG_MISSING (no fallback to the default)', async () => {
    await expect(svc.dueDate(FRIDAY, 7)).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
    await expect(svc.isWorkingDay(FRIDAY)).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
  });

  it('the documented default is entered through save, as at go-live (decision 5)', async () => {
    const def = SETTING_DEFINITIONS.find((d) => d.key === 'CFG-108')!;
    const saved = await settings.save({
      key: 'CFG-108',
      value: def.defaultValue!,
      effectiveFrom: '2026-11-16',
    });
    expect(saved).toMatchObject({ setting_key: 'CFG-108', value: '[1,2,3,4,5]' });
    expect(await svc.isWorkingDay(FRIDAY)).toBe(true);
    expect(await svc.isWorkingDay('2026-11-21')).toBe(false);
  });

  it('the registry refuses any other key', async () => {
    for (const key of ['CFG-060', 'CFG-035', 'CFG-044', 'CFG-045', 'CFG-080'])
      await expect(
        settings.save({ key, value: '7', effectiveFrom: '2026-11-16' }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('Failed to Scheduled, 7 working days across a weekend and a holiday (RULE-065)', async () => {
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-12-01');
    const h = await holidays.add({ date: '2026-11-30', name: 'Test holiday' });
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-12-02');
    expect(await svc.countWorkingDays(FRIDAY, '2026-12-02')).toBe(7);
    // a deactivated holiday no longer counts
    await holidays.deactivate({ id: h.id, rowVersion: h.row_version });
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-12-01');
  });

  it('a scoped holiday applies only when that scope is asked for', async () => {
    await holidays.add({ date: '2026-11-25', name: 'Scoped test holiday', scope: 'Scope A' });
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-12-01');
    expect(await svc.dueDate(FRIDAY, 7, 'Scope A')).toBe('2026-12-02');
    expect(await svc.dueDate(FRIDAY, 7, 'Scope B')).toBe('2026-12-01');
  });

  it('a new CFG-108 version applies from its effective date', async () => {
    const head = await settings.getEffective('CFG-108');
    await settings.save({
      key: 'CFG-108',
      value: '[1,2,3,4,5,6]',
      effectiveFrom: '2026-12-01',
      supersedesId: head.id,
    });
    expect(await svc.isWorkingDay('2026-12-05')).toBe(false); // Saturday; today's version
    expect(await svc.isWorkingDay('2026-12-05', { asOf: '2026-12-01' })).toBe(true);
    clock.set('2026-12-01');
    expect(await svc.isWorkingDay('2026-12-05')).toBe(true);
    expect(await svc.dueDate(FRIDAY, 7)).toBe('2026-11-28');
  });
});
