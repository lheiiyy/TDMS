import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

// FS-08 PR 3 against the real migrations (db/migrations): settings (VER, insert-only), lookups
// and holidays (MUT) match DATA-MODEL ENT-001, ENT-003 and ENT-004.
describe('settings, lookups and holidays (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  const columns = async (table: string): Promise<Record<string, string>> => {
    const rows = await db.prisma.$queryRawUnsafe<
      { column_name: string; data_type: string; is_nullable: string }[]
    >(
      `select column_name, data_type, is_nullable from information_schema.columns
       where table_schema = 'public' and table_name = '${table}'`,
    );
    return Object.fromEntries(
      rows.map((r) => [
        r.column_name,
        `${r.data_type}${r.is_nullable === 'NO' ? ' not null' : ''}`,
      ]),
    );
  };

  const mutColumns = {
    created_at: 'timestamp with time zone not null',
    created_by: 'text',
    updated_at: 'timestamp with time zone not null',
    updated_by: 'text',
    is_active: 'boolean not null',
    row_version: 'integer not null',
    legacy_ref: 'text',
  };

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });

  afterAll(async () => {
    await db.drop();
  });

  it('settings has the ENT-001 columns (VER profile)', async () => {
    expect(await columns('settings')).toEqual({
      id: 'text not null',
      setting_key: 'text not null',
      value: 'text not null',
      value_type: 'text not null',
      group: 'text not null',
      effective_from: 'date not null',
      set_by: 'text',
      reason: 'text',
      supersedes_id: 'text',
      created_at: 'timestamp with time zone not null',
    });
  });

  it('lookups has the ENT-003 columns (MUT profile)', async () => {
    expect(await columns('lookups')).toEqual({
      id: 'text not null',
      category: 'text not null',
      value: 'text not null',
      label: 'text not null',
      sort_order: 'integer not null',
      is_system: 'boolean not null',
      ...mutColumns,
    });
  });

  it('holidays has the ENT-004 columns (MUT profile)', async () => {
    expect(await columns('holidays')).toEqual({
      id: 'text not null',
      date: 'date not null',
      name: 'text not null',
      scope: 'text',
      ...mutColumns,
    });
  });

  describe('settings is insert-only', () => {
    beforeAll(async () => {
      await db.prisma
        .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from, set_by)
        values ('SET-000001', 'CFG-001', '10', 'number', 'Scoring', '2026-01-01', 'USR-0001')`;
      await db.prisma
        .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from, set_by, reason, supersedes_id)
        values ('SET-000002', 'CFG-001', '12', 'number', 'Scoring', '2026-06-01', 'USR-0001', 'Review', 'SET-000001')`;
    });

    it('keeps the supersedes chain', async () => {
      const rows = await db.prisma.$queryRaw<{ id: string; supersedes_id: string | null }[]>`
        select id, supersedes_id from settings order by id`;
      expect(rows).toEqual([
        { id: 'SET-000001', supersedes_id: null },
        { id: 'SET-000002', supersedes_id: 'SET-000001' },
      ]);
    });

    it('rejects UPDATE, DELETE and TRUNCATE', async () => {
      await expect(db.prisma.$executeRawUnsafe(`update settings set value = '1'`)).rejects.toThrow(
        /insert-only/,
      );
      await expect(db.prisma.$executeRawUnsafe('delete from settings')).rejects.toThrow(
        /insert-only/,
      );
      await expect(db.prisma.$executeRawUnsafe('truncate settings')).rejects.toThrow(/insert-only/);
    });

    it('rejects a second version for the same key and date', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from)
          values ('SET-000003', 'CFG-001', '9', 'number', 'Scoring', '2026-06-01')`,
      ).rejects.toThrow(/settings_key_effective_from_unique/);
    });

    it('rejects an unknown superseded row and a bad id', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
          values ('SET-000004', 'CFG-001', '9', 'number', 'Scoring', '2026-07-01', 'SET-999999')`,
      ).rejects.toThrow(/foreign key/);
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from)
          values ('SET-1', 'CFG-002', '9', 'number', 'Scoring', '2026-07-01')`,
      ).rejects.toThrow(/settings_id_format/);
    });
  });

  describe('lookups', () => {
    beforeAll(async () => {
      await db.prisma.$executeRaw`insert into lookups (id, category, value, label, is_system)
        values ('LKP-0001', 'location_type', 'Store', 'Store', true)`;
    });

    it('has row_version 1, active and sort order 0 by default', async () => {
      const rows = await db.prisma.$queryRaw<
        { row_version: number; is_active: boolean; sort_order: number }[]
      >`select row_version, is_active, sort_order from lookups where id = 'LKP-0001'`;
      expect(rows[0]).toEqual({ row_version: 1, is_active: true, sort_order: 0 });
    });

    it('rejects a duplicate (category, value)', async () => {
      await expect(
        db.prisma.$executeRaw`insert into lookups (id, category, value, label)
          values ('LKP-0002', 'location_type', 'Store', 'Store again')`,
      ).rejects.toThrow(/lookups_category_value_unique/);
    });

    it('allows the same value in another category', async () => {
      await db.prisma.$executeRaw`insert into lookups (id, category, value, label)
        values ('LKP-0003', 'visit_purpose', 'Store', 'Store')`;
    });

    it('does not let a system value be disabled', async () => {
      await expect(
        db.prisma.$executeRaw`update lookups set is_active = false where id = 'LKP-0001'`,
      ).rejects.toThrow(/lookups_system_stays_active/);
      await db.prisma.$executeRaw`update lookups set is_active = false where id = 'LKP-0003'`;
    });

    it('rejects an id outside the format LKP-0000', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into lookups (id, category, value, label) values ('LKP-1', 'c', 'v', 'l')`,
      ).rejects.toThrow(/lookups_id_format/);
    });
  });

  describe('holidays', () => {
    it('stores a holiday and defaults the MUT columns', async () => {
      await db.prisma
        .$executeRaw`insert into holidays (id, date, name, scope) values ('HOL-000001', '2026-12-25', 'Christmas Day', 'National')`;
      const rows = await db.prisma.$queryRaw<
        { date: string; name: string; scope: string; row_version: number; is_active: boolean }[]
      >`select to_char(date, 'YYYY-MM-DD') as date, name, scope, row_version, is_active from holidays where id = 'HOL-000001'`;
      expect(rows[0]).toEqual({
        date: '2026-12-25',
        name: 'Christmas Day',
        scope: 'National',
        row_version: 1,
        is_active: true,
      });
    });

    it('rejects an id outside the format HOL-000000 and an empty name', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into holidays (id, date, name) values ('HOL-1', '2026-01-01', 'x')`,
      ).rejects.toThrow(/holidays_id_format/);
      await expect(
        db.prisma
          .$executeRaw`insert into holidays (id, date, name) values ('HOL-000002', '2026-01-01', '')`,
      ).rejects.toThrow(/holidays_name_not_empty/);
    });
  });
});
