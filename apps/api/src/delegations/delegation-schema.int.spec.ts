import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

const MIGRATIONS = fileURLToPath(new URL('../../../../db/migrations/', import.meta.url));

// FS-20 T2: migration 0020 (delegations, ENT-029). Plan: docs/plan-fs-20.md. Synthetic values only.
describe('delegations schema (integration, real PostgreSQL; FS-20)', () => {
  let db: TestDatabase;
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);
  const rejects = async (sql: string, name: string): Promise<void> => {
    let err: { message?: string; meta?: unknown } | undefined;
    try {
      await exec(sql);
    } catch (e) {
      err = e as typeof err;
    }
    expect(err).toBeDefined();
    expect(String(err?.message) + JSON.stringify(err?.meta)).toContain(name);
  };
  const insert = (id: string, extra: Record<string, string> = {}) => {
    const row = {
      from_user_id: "'USR-0001'",
      to_user_id: "'USR-0002'",
      role_code: "'manager'",
      start_date: "'2026-12-22'",
      end_date: "'2026-12-30'",
      reason: "'Leave cover'",
      ...extra,
    };
    return `insert into delegations (id, ${Object.keys(row).join(', ')})
            values ('${id}', ${Object.values(row).join(', ')})`;
  };
  async function runFile(name: string): Promise<void> {
    const client = new pg.Client({ connectionString: db.url });
    await client.connect();
    try {
      await client.query(await readFile(`${MIGRATIONS}${name}`, 'utf8'));
    } finally {
      await client.end();
    }
  }

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await exec(
      `insert into users (id, hr_employee_no, short_name, role_code, password_hash)
       values ('USR-0001', '900001', 'Synthetic one', 'manager', 'not-a-real-hash'),
              ('USR-0002', '900002', 'Synthetic two', 'supervisor', 'not-a-real-hash')`,
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('accepts a row with its defaults', async () => {
    await exec(insert('DLG-0001'));
    const r = await db.prisma.$queryRawUnsafe<{ status: string; row_version: number }[]>(
      `select status, row_version from delegations where id = 'DLG-0001'`,
    );
    expect(r[0]).toEqual({ status: 'requested', row_version: 1 });
    await exec(insert('DLG-0002', { start_date: "'2026-12-22'", end_date: "'2026-12-22'" }));
  });

  it.each([
    ['delegations_id_format', insert('DLG-1', {})],
    ['delegations_not_self', insert('DLG-0010', { to_user_id: "'USR-0001'" })],
    ['delegations_dates_ordered', insert('DLG-0011', { end_date: "'2026-12-21'" })],
    ['delegations_reason_not_blank', insert('DLG-0012', { reason: "'   '" })],
    ['delegations_status_values', insert('DLG-0013', { status: "'approved'" })],
    ['delegations_role_delegable', insert('DLG-0014', { role_code: "'admin'" })],
    ['delegations_role_delegable', insert('DLG-0015', { role_code: "'officer'" })],
    ['delegations_to_user_fk', insert('DLG-0017', { to_user_id: "'USR-9999'" })],
    ['delegations_from_user_fk', insert('DLG-0018', { from_user_id: "'USR-9999'" })],
    ['null value', insert('DLG-0019', { end_date: 'null' })],
  ])('refuses a bad row (%s)', async (name, sql) => {
    await rejects(sql, name);
  });

  it('down then up works and the table is gone in between', async () => {
    await runFile('0020_delegations.down.sql');
    await rejects(insert('DLG-0030'), 'delegations');
    await runFile('0020_delegations.up.sql');
    await exec(insert('DLG-0031'));
  });
});
