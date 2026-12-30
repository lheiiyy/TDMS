import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { FakeFileStore } from '../files/fake.file-store.js';
import { backupKit } from '../backup/backup-kit.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { SETTING_DEFINITIONS } from './setting-registry.js';
// @ts-expect-error plain ESM tool script without types
import { render, SEED_DATE } from '../../../../tools/gen-settings-seed.mjs';

const UP = new URL('../../../../db/migrations/0027_settings_default_seed.up.sql', import.meta.url);
const DOWN = new URL(
  '../../../../db/migrations/0027_settings_default_seed.down.sql',
  import.meta.url,
);

interface Row {
  id: string;
  setting_key: string;
  value: string;
  value_type: string;
  group: string;
  effective_from: string;
  supersedes_id: string | null;
}

const sql = readFileSync(UP, 'utf8');
const rowsOf = (db: TestDatabase) =>
  db.prisma.$queryRawUnsafe<Row[]>(
    `select id, setting_key, value, value_type, "group", to_char(effective_from, 'YYYY-MM-DD') as effective_from, supersedes_id
       from settings order by id`,
  );
const num = async (db: TestDatabase, text: string) =>
  Number((await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(text))[0]!.n);
const clearSettings = (db: TestDatabase) =>
  db.prisma.$transaction([
    db.prisma.$executeRawUnsafe(`alter table settings disable trigger settings_no_update_delete`),
    db.prisma.$executeRawUnsafe(`delete from settings`),
    db.prisma.$executeRawUnsafe(`alter table settings enable trigger settings_no_update_delete`),
  ]);

// FS-40-SETTINGSEED T4: migration 0027 loads the documented defaults, equals the registry, is idempotent and
// never overwrites an existing or later value.
describe('migration 0027 settings default seed (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it('the committed file is exactly what the generator renders from the registry', () => {
    expect(sql).toBe(render(SETTING_DEFINITIONS));
  });

  it('every registry key has one row equal to its documented default, dated at the seed date', async () => {
    const all = await rowsOf(db);
    expect(all).toHaveLength(SETTING_DEFINITIONS.length);
    for (const d of SETTING_DEFINITIONS) {
      const hit = all.filter((r) => r.setting_key === d.key);
      expect(hit).toHaveLength(1);
      expect(hit[0]).toMatchObject({
        value: d.defaultValue,
        value_type: d.valueType,
        group: d.group,
        effective_from: SEED_DATE,
        supersedes_id: null,
      });
    }
    expect(all.find((r) => r.setting_key === 'CFG-093')!.value).toBe('14');
  });

  it('writes one audit row and moves the SET counter past the seeded ids', async () => {
    expect(await num(db, `select count(*) n from audit_log where action = 'SETTINGS.SEEDED'`)).toBe(
      1,
    );
    expect(
      await num(db, `select last_value n from id_counters where prefix = 'SET' and year = 0`),
    ).toBe(SETTING_DEFINITIONS.length);
  });

  it('a second run changes nothing (rows, counters, audit)', async () => {
    const before = await rowsOf(db);
    await db.prisma.$executeRawUnsafe(sql);
    expect(await rowsOf(db)).toEqual(before);
    expect(await num(db, `select count(*) n from audit_log where action = 'SETTINGS.SEEDED'`)).toBe(
      1,
    );
    expect(
      await num(db, `select last_value n from id_counters where prefix = 'SET' and year = 0`),
    ).toBe(before.length);
  });

  it('a later Admin value stays in force after a re-run', async () => {
    const seeded = (await rowsOf(db)).find((r) => r.setting_key === 'CFG-093')!;
    await db.prisma.$executeRawUnsafe(
      `insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
       values ('SET-900001', 'CFG-093', '20', 'integer', 'backup', '2027-01-01', '${seeded.id}')`,
    );
    await db.prisma.$executeRawUnsafe(sql);
    const all = (await rowsOf(db)).filter((r) => r.setting_key === 'CFG-093');
    expect(all.map((r) => r.value)).toEqual(['14', '20']);
  });

  it('after the seed the backup reads CFG-093 = 14 and a backup can be taken', async () => {
    const store = new FakeFileStore();
    const kit = backupKit(db, store);
    expect((await kit.settings.getEffective('CFG-093', '2026-12-21')).value).toBe('14');
    const made = await kit.service.take('on_demand', null);
    expect(made.backup_id).toMatch(/^BKP-/);
  });
});

describe('migration 0027 skips a key that already has a row (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await clearSettings(db);
    await db.prisma.$executeRawUnsafe(
      `insert into settings (id, setting_key, value, value_type, "group", effective_from)
       values ('SET-900001', 'CFG-001', '99', 'integer', 'security', '2026-01-01')`,
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('keeps the existing CFG-001 value and loads only the other keys', async () => {
    await db.prisma.$executeRawUnsafe(sql);
    const all = await rowsOf(db);
    expect(all.filter((r) => r.setting_key === 'CFG-001')).toHaveLength(1);
    expect(all.find((r) => r.setting_key === 'CFG-001')!.value).toBe('99');
    expect(all).toHaveLength(SETTING_DEFINITIONS.length);
    const audit = await db.prisma.$queryRawUnsafe<{ new_value: { rows: number } }[]>(
      `select new_value from audit_log where action = 'SETTINGS.SEEDED' order by id desc limit 1`,
    );
    expect(audit[0]!.new_value.rows).toBe(SETTING_DEFINITIONS.length - 1);
  });
});

// The down runs on its own database, because it removes the seeded rows.
describe('migration 0027 down (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it('keeps a superseded seed row and the Admin edit, removes the other seed rows and turns the guard back on', async () => {
    const seeded = (await rowsOf(db)).find((r) => r.setting_key === 'CFG-093')!;
    await db.prisma.$executeRawUnsafe(
      `insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
       values ('SET-900001', 'CFG-093', '20', 'integer', 'backup', '2027-01-01', '${seeded.id}')`,
    );
    await db.prisma.$executeRawUnsafe(readFileSync(DOWN, 'utf8'));
    expect((await rowsOf(db)).map((r) => r.id)).toEqual([seeded.id, 'SET-900001']);
    await expect(db.prisma.$executeRawUnsafe(`delete from settings`)).rejects.toThrow(
      /insert-only/,
    );
  });
});
