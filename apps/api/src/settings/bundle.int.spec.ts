import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { BUNDLE_DEFINITIONS, BundleRegistry } from './bundle-registry.js';
import { BundleService } from './bundle.service.js';
import { BundlesRepository } from './bundles.repository.js';
import { FixedClock } from './clock.port.js';
import { SettingRegistry } from './setting-registry.js';
import { SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';

// FS-12 PR 2 (plan decisions 3, 4, 6, 7): BundleService against real PostgreSQL. Test-only keys.
describe('BundleService (integration, real PostgreSQL; FS-12)', () => {
  let db: TestDatabase;
  let svc: BundleService;
  let settings: SettingsService;
  const clock = new FixedClock('2026-11-14');

  const count = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await db.prisma.$executeRawUnsafe(
      `insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id) values
       ('SET-900001','t.a','10','integer','test','2026-01-01',null),
       ('SET-900002','t.b','20','integer','test','2026-01-01',null)`,
    );
    const uow = new UnitOfWork(db.prisma);
    const ids = new IdService(new IdCounterRepository());
    const audit = new AuditWriter();
    const bundles = new BundleRegistry([{ bundleKey: 't.bundle', memberKeys: ['t.a', 't.b'] }]);
    settings = new SettingsService(
      uow,
      new SettingsRepository(),
      new SettingRegistry([
        { key: 't.a', valueType: 'integer', group: 'test' },
        { key: 't.b', valueType: 'integer', group: 'test' },
        { key: 't.free', valueType: 'integer', group: 'test' },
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

  it('the real bundle registry is empty in this build', () => {
    expect(BUNDLE_DEFINITIONS).toEqual([]);
  });

  it('gives CONFIG_MISSING when no bundle version exists, and VALIDATION for an unknown bundle', async () => {
    await expect(svc.getEffective('t.bundle')).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
    await expect(svc.getEffective('nope')).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  let v1: string;

  it('makes version 1 with one member row per member key and one audit row', async () => {
    const audits = await count('audit_log');
    const saved = await svc.saveBundle({
      bundleKey: 't.bundle',
      items: [],
      effectiveFrom: '2026-11-14',
    });
    v1 = saved.id;
    expect(saved.version_no).toBe(1);
    expect(saved.members.map((m) => [m.setting_key, m.value])).toEqual([
      ['t.a', '10'],
      ['t.b', '20'],
    ]);
    expect(await count('audit_log')).toBe(audits + 1);
    expect(
      await count(`audit_log where action = 'SETTING_BUNDLE.CREATED' and record_id = '${v1}'`),
    ).toBe(1);
  });

  let v2: string;

  it('a member change makes version 2; version 1 and its rows are unchanged (acceptance 1)', async () => {
    const aHead = (await settings.getEffective('t.a')).id;
    const saved = await svc.saveBundle({
      bundleKey: 't.bundle',
      items: [{ key: 't.a', value: '11', supersedesId: aHead }],
      effectiveFrom: '2026-12-01',
      supersedesId: v1,
    });
    v2 = saved.id;
    expect(saved.version_no).toBe(2);
    expect(saved.supersedes_id).toBe(v1);
    expect(saved.members.find((m) => m.setting_key === 't.a')!.value).toBe('11');
    expect(saved.members.find((m) => m.setting_key === 't.b')!.setting_version_id).toBe(
      'SET-900002',
    );
    const old = await svc.getVersion(v1);
    expect(old.members.map((m) => m.value)).toEqual(['10', '20']);
  });

  it('getEffective by date: version 1 before the new date, version 2 from it (acceptance 3)', async () => {
    expect((await svc.getEffective('t.bundle', '2026-11-30')).id).toBe(v1);
    expect((await svc.getEffective('t.bundle', '2026-12-01')).id).toBe(v2);
    expect(await svc.getEffective('t.bundle', '2026-11-13').catch((e: unknown) => e)).toMatchObject(
      {
        code: 'CONFIG_MISSING',
      },
    );
  });

  it('refuses a stale supersedesId with CONFLICT carrying the head, and writes nothing', async () => {
    const rows = await count('settings_bundles');
    const members = await count('settings_bundle_members');
    await expect(
      svc.saveBundle({
        bundleKey: 't.bundle',
        items: [],
        effectiveFrom: '2027-01-01',
        supersedesId: v1,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { current: { id: v2 } } });
    expect(await count('settings_bundles')).toBe(rows);
    expect(await count('settings_bundle_members')).toBe(members);
  });

  it('refuses a backdated date, a date not after the head, and bad item keys', async () => {
    const base = { bundleKey: 't.bundle', items: [], supersedesId: v2 };
    await expect(svc.saveBundle({ ...base, effectiveFrom: '2026-11-13' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(svc.saveBundle({ ...base, effectiveFrom: '2026-12-01' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      svc.saveBundle({
        ...base,
        effectiveFrom: '2027-01-01',
        items: [{ key: 't.free', value: '1' }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('a forced failure rolls back settings rows, bundle rows and the audit row together', async () => {
    const s = await count('settings');
    const b = await count('settings_bundles');
    const m = await count('settings_bundle_members');
    const a = await count('audit_log');
    const aHead = (await settings.getEffective('t.a', '2999-01-01')).id;
    // t.b has a stale head: its member save fails after t.a was already saved in the transaction.
    await expect(
      svc.saveBundle({
        bundleKey: 't.bundle',
        items: [
          { key: 't.a', value: '12', supersedesId: aHead },
          { key: 't.b', value: '21', supersedesId: 'SET-000000' },
        ],
        effectiveFrom: '2027-01-01',
        supersedesId: v2,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await count('settings')).toBe(s);
    expect(await count('settings_bundles')).toBe(b);
    expect(await count('settings_bundle_members')).toBe(m);
    expect(await count('audit_log')).toBe(a);
  });

  it('a missing member version gives CONFIG_MISSING and rolls back', async () => {
    const reg = new BundleRegistry([{ bundleKey: 't.bundle2', memberKeys: ['t.free'] }]);
    const svc2 = new BundleService(
      new UnitOfWork(db.prisma),
      new BundlesRepository(),
      reg,
      settings,
      clock,
      new AuditWriter(),
      new IdService(new IdCounterRepository()),
    );
    const b = await count('settings_bundles');
    await expect(
      svc2.saveBundle({ bundleKey: 't.bundle2', items: [], effectiveFrom: '2026-11-14' }),
    ).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
    expect(await count('settings_bundles')).toBe(b);
  });

  it('save of a member key gives BUNDLE_ONLY; a non-member key still saves', async () => {
    await expect(
      settings.save({ key: 't.a', value: '99', effectiveFrom: '2027-06-01' }),
    ).rejects.toMatchObject({ code: 'VALIDATION', details: { fields: [{ code: 'BUNDLE_ONLY' }] } });
    await expect(
      settings.save({ key: 't.free', value: '1', effectiveFrom: '2027-06-01' }),
    ).resolves.toMatchObject({ value: '1' });
  });

  it('getVersion gives NOT_FOUND for an unknown id', async () => {
    await expect(svc.getVersion('SBV-999999')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
