import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { insertTestUser } from '../test-support/test-user.js';

// FS-28 T1: migration 0009_brands (DATA-MODEL ENT-010; plan L1 and L5) against a real PostgreSQL.
describe('migration 0009_brands (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await insertTestUser(db.prisma);
    await exec(
      `insert into brands (id, code, name, colour, created_by, updated_by)
       values ('BRD-0001', 'FIG', 'Figaro', '#AA0011', 'USR-0001', 'USR-0001')`,
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('a new brand starts active at row_version 1 with both timestamps set', async () => {
    const rows = await db.prisma.$queryRawUnsafe<
      { status: string; row_version: number; stamped: boolean }[]
    >(
      `select status, row_version, (created_at is not null and updated_at is not null) as stamped
       from brands where id = 'BRD-0001'`,
    );
    expect(rows).toEqual([{ status: 'active', row_version: 1, stamped: true }]);
  });

  it('refuses a change of code (code is permanent) but allows other changes', async () => {
    await expect(exec(`update brands set code = 'FIGX' where id = 'BRD-0001'`)).rejects.toThrow(
      /code is permanent/,
    );
    await expect(
      exec(`update brands set name = 'Figaro Coffee' where id = 'BRD-0001'`),
    ).resolves.toBe(1);
  });

  it('refuses a code that differs only in case and a bad code format', async () => {
    for (const code of ['F', 'fig', 'TOOLONGCODE1', 'FI G', 'FI-G'])
      await expect(
        exec(`insert into brands (id, code, name) values ('BRD-0002', '${code}', 'Other')`),
      ).rejects.toThrow();
    await exec(`insert into brands (id, code, name) values ('BRD-0003', 'AB12', 'Other')`);
    await expect(
      exec(`insert into brands (id, code, name) values ('BRD-0004', 'FIG', 'Another')`),
    ).rejects.toThrow(/brands_code_unique/);
  });

  it('name is 1 to 80 characters, not blank, and unique among active brands only', async () => {
    await expect(
      exec(`insert into brands (id, code, name) values ('BRD-0005', 'N1', '')`),
    ).rejects.toThrow();
    await expect(
      exec(`insert into brands (id, code, name) values ('BRD-0005', 'N1', '   ')`),
    ).rejects.toThrow(/brands_name_not_blank/);
    await expect(
      exec(`insert into brands (id, code, name) values ('BRD-0005', 'N1', repeat('x', 81))`),
    ).rejects.toThrow(/brands_name_length/);
    await expect(
      exec(`insert into brands (id, code, name) values ('BRD-0005', 'N1', 'Other')`),
    ).rejects.toThrow(/brands_name_active_unique/);
    // FS-29 T1 (migration 0010): the active-name uniqueness ignores case.
    await expect(
      exec(`insert into brands (id, code, name) values ('BRD-0005', 'N1', 'OTHER')`),
    ).rejects.toThrow(/brands_name_active_unique/);
    await exec(`update brands set status = 'inactive' where id = 'BRD-0003'`);
    await expect(
      exec(`insert into brands (id, code, name) values ('BRD-0005', 'N1', 'Other')`),
    ).resolves.toBe(1);
  });

  it('colour is #RRGGBB or null; status is active or inactive; row_version is 1 or more', async () => {
    await expect(
      exec(`insert into brands (id, code, name, colour) values ('BRD-0006', 'C1', 'C', 'red')`),
    ).rejects.toThrow(/brands_colour_format/);
    await expect(
      exec(`insert into brands (id, code, name, colour) values ('BRD-0006', 'C1', 'C', '')`),
    ).rejects.toThrow(/brands_colour_format/);
    await expect(
      exec(`insert into brands (id, code, name, status) values ('BRD-0006', 'C1', 'C', 'closed')`),
    ).rejects.toThrow(/brands_status_valid/);
    await expect(
      exec(`insert into brands (id, code, name, row_version) values ('BRD-0006', 'C1', 'C', 0)`),
    ).rejects.toThrow(/brands_row_version_positive/);
    await expect(
      exec(`insert into brands (id, code, name) values ('BRD-006', 'C1', 'C')`),
    ).rejects.toThrow(/brands_id_format/);
    await expect(
      exec(`insert into brands (id, code, name, colour) values ('BRD-0006', 'C1', 'C', '#0a0B0c')`),
    ).resolves.toBe(1);
  });

  it('created_by and updated_by must be users', async () => {
    await expect(
      exec(
        `insert into brands (id, code, name, created_by) values ('BRD-0007', 'U1', 'U', 'USR-9999')`,
      ),
    ).rejects.toThrow(/brands_created_by_fk/);
  });
});
