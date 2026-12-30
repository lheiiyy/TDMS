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
    // FS-40-SETTINGSEED: migration 0027 loads the documented defaults; this spec starts from an empty settings table (guard lifted for this delete only).
    await db.prisma.$transaction([
      db.prisma.$executeRawUnsafe(`alter table settings disable trigger settings_no_update_delete`),
      db.prisma.$executeRawUnsafe(`delete from settings`),
      db.prisma.$executeRawUnsafe(`alter table settings enable trigger settings_no_update_delete`),
    ]);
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

    it('keeps the supersedes chain, one row per superseded row and one setting key', async () => {
      const rows = await db.prisma.$queryRaw<
        { id: string; setting_key: string; supersedes_id: string | null }[]
      >`select id, setting_key, supersedes_id from settings where setting_key = 'CFG-001' order by id`;
      expect(rows).toEqual([
        { id: 'SET-000001', setting_key: 'CFG-001', supersedes_id: null },
        { id: 'SET-000002', setting_key: 'CFG-001', supersedes_id: 'SET-000001' },
      ]);
    });

    it('rejects a fork: two rows superseding the same row', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
          values ('SET-000005', 'CFG-001', '13', 'number', 'Scoring', '2026-08-01', 'SET-000001')`,
      ).rejects.toThrow(/settings_supersedes_id_unique/);
    });

    it('rejects superseding a version of another setting key', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
          values ('SET-000006', 'CFG-002', '13', 'number', 'Scoring', '2026-08-01', 'SET-000002')`,
      ).rejects.toThrow(/settings_supersedes_same_key|foreign key/);
    });

    it('rejects a row that supersedes itself', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
          values ('SET-000007', 'CFG-003', '1', 'number', 'Scoring', '2026-08-01', 'SET-000007')`,
      ).rejects.toThrow(/settings_not_self_superseding/);
    });

    it('rejects a value over 50,000 characters and keeps 50,000', async () => {
      await expect(
        db.prisma.$executeRawUnsafe(
          `insert into settings (id, setting_key, value, value_type, "group", effective_from)
           values ('SET-000008', 'CFG-004', repeat('x', 50001), 'text', 'Scoring', '2026-08-01')`,
        ),
      ).rejects.toThrow(/settings_value_size/);
      await db.prisma.$executeRawUnsafe(
        `insert into settings (id, setting_key, value, value_type, "group", effective_from)
         values ('SET-000009', 'CFG-004', repeat('x', 50000), 'text', 'Scoring', '2026-08-01')`,
      );
    });

    it('rejects an empty setting key, value type or group', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from)
          values ('SET-000010', '', '1', 'number', 'Scoring', '2026-09-01')`,
      ).rejects.toThrow(/settings_key_not_empty/);
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from)
          values ('SET-000011', 'CFG-005', '1', '', 'Scoring', '2026-09-01')`,
      ).rejects.toThrow(/settings_value_type_not_empty/);
      await expect(
        db.prisma
          .$executeRaw`insert into settings (id, setting_key, value, value_type, "group", effective_from)
          values ('SET-000012', 'CFG-005', '1', 'number', '', '2026-09-01')`,
      ).rejects.toThrow(/settings_group_not_empty/);
    });

    it('rejects UPDATE, DELETE and TRUNCATE', async () => {
      await expect(db.prisma.$executeRawUnsafe(`update settings set value = '1'`)).rejects.toThrow(
        /insert-only/,
      );
      await expect(db.prisma.$executeRawUnsafe('delete from settings')).rejects.toThrow(
        /insert-only/,
      );
      // Since FS-12 (0006) settings_bundle_members references settings, so a plain TRUNCATE stops at
      // that foreign key first; with CASCADE it reaches the insert-only lock.
      await expect(db.prisma.$executeRawUnsafe('truncate settings')).rejects.toThrow(
        /referenced in a foreign key/,
      );
      await expect(db.prisma.$executeRawUnsafe('truncate settings cascade')).rejects.toThrow(
        /insert-only/,
      );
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

    it('rejects an empty category, value or label', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into lookups (id, category, value, label) values ('LKP-0004', '', 'v', 'l')`,
      ).rejects.toThrow(/lookups_category_not_empty/);
      await expect(
        db.prisma
          .$executeRaw`insert into lookups (id, category, value, label) values ('LKP-0005', 'c', '', 'l')`,
      ).rejects.toThrow(/lookups_value_not_empty/);
      await expect(
        db.prisma
          .$executeRaw`insert into lookups (id, category, value, label) values ('LKP-0006', 'c', 'v', '')`,
      ).rejects.toThrow(/lookups_label_not_empty/);
    });

    it('rejects a row version below 1', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into lookups (id, category, value, label, row_version) values ('LKP-0007', 'c', 'v', 'l', 0)`,
      ).rejects.toThrow(/lookups_row_version_positive/);
    });

    // Known gap, documented in db/migrations/README.md: the CHECK compares the two columns of the
    // new row, so clearing is_system and is_active in one UPDATE passes it. is_system is not
    // editable through the FS-10 LookupService, which is where this path is closed.
    it('cannot stop is_system and is_active being cleared in one UPDATE (FS-10 service guards it)', async () => {
      await db.prisma
        .$executeRaw`update lookups set is_system = false, is_active = false where id = 'LKP-0001'`;
      const rows = await db.prisma.$queryRaw<{ is_system: boolean; is_active: boolean }[]>`
        select is_system, is_active from lookups where id = 'LKP-0001'`;
      expect(rows[0]).toEqual({ is_system: false, is_active: false });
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

    it('rejects the same date and scope twice (CFG-020)', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into holidays (id, date, name, scope) values ('HOL-000003', '2026-12-25', 'Christmas again', 'National')`,
      ).rejects.toThrow(/holidays_date_scope_unique/);
    });

    it('rejects the same date twice without a scope (NULLS NOT DISTINCT)', async () => {
      await db.prisma
        .$executeRaw`insert into holidays (id, date, name) values ('HOL-000004', '2026-11-30', 'Bonifacio Day')`;
      await expect(
        db.prisma
          .$executeRaw`insert into holidays (id, date, name) values ('HOL-000005', '2026-11-30', 'Bonifacio Day again')`,
      ).rejects.toThrow(/holidays_date_scope_unique/);
    });

    it('allows the same date in another scope', async () => {
      await db.prisma
        .$executeRaw`insert into holidays (id, date, name, scope) values ('HOL-000006', '2026-12-25', 'Local feast', 'Cebu')`;
    });

    it('rejects an empty scope and a row version below 1', async () => {
      await expect(
        db.prisma
          .$executeRaw`insert into holidays (id, date, name, scope) values ('HOL-000007', '2026-10-01', 'x', '')`,
      ).rejects.toThrow(/holidays_scope_not_empty/);
      await expect(
        db.prisma
          .$executeRaw`insert into holidays (id, date, name, row_version) values ('HOL-000008', '2026-10-02', 'x', 0)`,
      ).rejects.toThrow(/holidays_row_version_positive/);
    });
  });
});
