import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { BundleRegistry } from './bundle-registry.js';
import { BundleService } from './bundle.service.js';
import { BundlesRepository } from './bundles.repository.js';
import { FixedClock } from './clock.port.js';
import { SettingRegistry } from './setting-registry.js';
import { SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';

// FS-12 PR 3 (plan decision 8, DM-A0): the result stamp contract. The result table below is a test
// double created inside this spec only; no migration and no real result table (those stay in their modules).
describe('Bundle-version stamp on a result (integration, real PostgreSQL; FS-12 PR 3)', () => {
  let db: TestDatabase;
  let svc: BundleService;
  let settings: SettingsService;
  const clock = new FixedClock('2026-11-14');

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await db.prisma.$executeRawUnsafe(
      `insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id) values
       ('SET-910001','t.pass','75','integer','test','2026-01-01',null),
       ('SET-910002','t.days','30','integer','test','2026-01-01',null)`,
    );
    // The stamp contract: one text not null column with a foreign key to settings_bundles (id).
    await db.prisma.$executeRawUnsafe(
      `create table test_results (
         id text primary key,
         bundle_version_id text not null references settings_bundles (id),
         score integer not null
       )`,
    );
    const uow = new UnitOfWork(db.prisma);
    const ids = new IdService(new IdCounterRepository());
    const audit = new AuditWriter();
    const bundles = new BundleRegistry([
      { bundleKey: 't.stamp', memberKeys: ['t.pass', 't.days'] },
    ]);
    settings = new SettingsService(
      uow,
      new SettingsRepository(),
      new SettingRegistry([
        { key: 't.pass', valueType: 'integer', group: 'test' },
        { key: 't.days', valueType: 'integer', group: 'test' },
      ]),
      clock,
      audit,
      ids,
      bundles,
    );
    svc = new BundleService(uow, new BundlesRepository(), bundles, settings, clock, audit, ids);
  });

  afterAll(async () => {
    await db.drop();
  });

  const valuesOf = (v: { members: { setting_key: string; value: string }[] }) =>
    Object.fromEntries(v.members.map((m) => [m.setting_key, m.value]));

  const readResult = async (id: string) => {
    const rows = await db.prisma.$queryRawUnsafe<{ bundle_version_id: string; score: number }[]>(
      `select bundle_version_id, score from test_results where id = $1`,
      id,
    );
    return rows[0]!;
  };

  it('a result saved with bundle version N still reads N and its old values after a member change (PLAN acceptance)', async () => {
    const v1 = await svc.saveBundle({
      bundleKey: 't.stamp',
      items: [],
      effectiveFrom: '2026-11-14',
    });
    expect(v1.version_no).toBe(1);
    // The module stores the version in force on the date it chose (CD-34), here today.
    const inForce = await svc.getEffective('t.stamp', '2026-11-14');
    await db.prisma.$executeRawUnsafe(
      `insert into test_results (id, bundle_version_id, score) values ('R-1', $1, 80)`,
      inForce.id,
    );

    const head = (await settings.getEffective('t.pass')).id;
    const v2 = await svc.saveBundle({
      bundleKey: 't.stamp',
      items: [{ key: 't.pass', value: '80', supersedesId: head }],
      effectiveFrom: '2026-12-01',
      supersedesId: v1.id,
    });
    expect(v2.version_no).toBe(2);

    const stamp = (await readResult('R-1')).bundle_version_id;
    expect(stamp).toBe(v1.id);
    const read = await svc.getVersion(stamp);
    expect(read.version_no).toBe(1);
    expect(valuesOf(read)).toEqual({ 't.pass': '75', 't.days': '30' });
    expect(valuesOf(await svc.getVersion(v2.id))).toEqual({ 't.pass': '80', 't.days': '30' });
  });

  it('getEffective by date returns N before the new date and N+1 from it', async () => {
    const before = await svc.getEffective('t.stamp', '2026-11-30');
    const from = await svc.getEffective('t.stamp', '2026-12-01');
    expect([before.version_no, from.version_no]).toEqual([1, 2]);
  });

  it('a result cannot point at a bundle version that does not exist', async () => {
    await expect(
      db.prisma.$executeRawUnsafe(
        `insert into test_results (id, bundle_version_id, score) values ('R-2', 'SBV-999999', 1)`,
      ),
    ).rejects.toThrow();
  });

  it('a bundle version that a result points at cannot be deleted or edited', async () => {
    const id = (await readResult('R-1')).bundle_version_id;
    await expect(
      db.prisma.$executeRawUnsafe(`delete from settings_bundles where id = $1`, id),
    ).rejects.toThrow();
    await expect(
      db.prisma.$executeRawUnsafe(`update settings_bundles set reason = 'x' where id = $1`, id),
    ).rejects.toThrow();
  });
});
