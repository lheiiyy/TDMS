import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FixedClock } from './clock.port.js';
import { SettingRegistry } from './setting-registry.js';
import { SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';

describe('SettingsService read side (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let svc: SettingsService;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await db.prisma.$executeRawUnsafe(
      `insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id) values
       ('SET-900001','test.key','1','integer','test','2026-01-01',null),
       ('SET-900002','test.key','2','integer','test','2026-06-01','SET-900001')`,
    );
    const registry = new SettingRegistry(
      [
        { key: 'test.key', valueType: 'integer', group: 'test' },
        { key: 'test.pending', valueType: 'integer', group: 'test' },
        { key: 'w.a', valueType: 'integer', group: 'weights' },
        { key: 'w.b', valueType: 'integer', group: 'weights' },
      ],
      ['weights'],
    );
    svc = new SettingsService(
      new UnitOfWork(db.prisma),
      new SettingsRepository(),
      registry,
      new FixedClock('2026-11-14'),
      new AuditWriter(),
      new IdService(new IdCounterRepository()),
    );
  });

  afterAll(async () => {
    await db.drop();
  });

  it('gives the version in force on a date', async () => {
    expect((await svc.getEffective('test.key', '2026-03-01')).value).toBe('1');
    expect((await svc.getEffective('test.key')).value).toBe('2');
  });

  it('gives CONFIG_MISSING for a registered key with no row', async () => {
    await expect(svc.getEffective('test.pending')).rejects.toMatchObject({
      code: 'CONFIG_MISSING',
    });
  });

  const count = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;

  it('saves a version with one audit row, and the old row is unchanged (acceptance 1, 6)', async () => {
    const before = await count('audit_log');
    const old = (await svc.getEffective('test.key')).id;
    const saved = await svc.save({
      key: 'test.key',
      value: '3',
      effectiveFrom: '2026-12-01',
      supersedesId: old,
    });
    expect(saved.supersedes_id).toBe(old);
    expect((await svc.getEffective('test.key', '2026-06-01')).value).toBe('2');
    expect(await count('audit_log')).toBe(before + 1);
  });

  it('two simultaneous savers give one winner and one 409 (acceptance 4)', async () => {
    const head = (
      await db.prisma.$queryRawUnsafe<{ id: string }[]>(
        `select id from settings where setting_key = 'test.key' order by effective_from desc limit 1`,
      )
    )[0]!.id;
    const attempt = (value: string, from: string) =>
      svc.save({ key: 'test.key', value, effectiveFrom: from, supersedesId: head });
    const results = await Promise.allSettled([
      attempt('4', '2027-01-01'),
      attempt('5', '2027-02-01'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({
      code: 'CONFLICT',
      details: { current: expect.anything() },
    });
  });

  it('refuses a backdated version and writes nothing (acceptance 2)', async () => {
    const rows = await count('settings');
    await expect(
      svc.save({ key: 'test.pending', value: '1', effectiveFrom: '2026-11-13' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await count('settings')).toBe(rows);
  });

  it('refuses a date on or before the head and writes nothing (NOT_AFTER_CURRENT)', async () => {
    const head = await svc.getEffective('test.key', '2999-01-01');
    const rows = await count('settings');
    const audits = await count('audit_log');
    for (const d of ['2026-11-20', head.effective_from])
      await expect(
        svc.save({ key: 'test.key', value: '9', effectiveFrom: d, supersedesId: head.id }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await count('settings')).toBe(rows);
    expect(await count('audit_log')).toBe(audits);
  });

  it('saves a total-100 group atomically and refuses 99 or 101 as a whole (acceptance 3)', async () => {
    const rows = await count('settings');
    const audits = await count('audit_log');
    const g = (a: string, b: string) => ({
      group: 'weights',
      effectiveFrom: '2026-11-14',
      items: [
        { key: 'w.a', value: a },
        { key: 'w.b', value: b },
      ],
    });
    for (const bad of [g('60', '39'), g('60', '41')])
      await expect(svc.saveGroup(bad)).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await count('settings')).toBe(rows);
    const saved = await svc.saveGroup(g('60', '40'));
    expect(saved).toHaveLength(2);
    expect(await count('settings')).toBe(rows + 2);
    expect(await count('audit_log')).toBe(audits + 2);
    // A second group save with a stale head on one key rolls back the whole group.
    await expect(
      svc.saveGroup({
        ...g('50', '50'),
        effectiveFrom: '2026-12-01',
        items: [
          { key: 'w.a', value: '50', supersedesId: saved[0]!.id },
          { key: 'w.b', value: '50' },
        ],
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await count('settings')).toBe(rows + 2);
    expect(await count('audit_log')).toBe(audits + 2);
  });
});
