import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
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
       ('SET-000001','test.key','1','integer','test','2026-01-01',null),
       ('SET-000002','test.key','2','integer','test','2026-06-01','SET-000001')`,
    );
    const registry = new SettingRegistry([
      { key: 'test.key', valueType: 'integer', group: 'test' },
      { key: 'test.pending', valueType: 'integer', group: 'test' },
    ]);
    svc = new SettingsService(
      new UnitOfWork(db.prisma),
      new SettingsRepository(),
      registry,
      new FixedClock('2026-11-14'),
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
});
