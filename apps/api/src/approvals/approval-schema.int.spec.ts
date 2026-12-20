import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

const MIGRATIONS = fileURLToPath(new URL('../../../../db/migrations/', import.meta.url));

// FS-19 T2: migration 0019 (approval_requests, ENT-114, with `withdrawn`). Plan: docs/plan-fs-19.md. Synthetic values only.
describe('approval_requests schema (integration, real PostgreSQL; FS-19)', () => {
  let db: TestDatabase;
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);
  const q = <T>(sql: string) => db.prisma.$queryRawUnsafe<T[]>(sql);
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
      kind: "'DELEGATION'",
      subject_type: "'delegation'",
      subject_id: `'${id}'`,
      requested_by: "'USR-0001'",
      ...extra,
    };
    return `insert into approval_requests (id, ${Object.keys(row).join(', ')})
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
       values ('USR-0001', '900001', 'Synthetic one', 'supervisor', 'not-a-real-hash'),
              ('USR-0002', '900002', 'Synthetic two', 'manager', 'not-a-real-hash')`,
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('accepts a pending request and the three decided shapes', async () => {
    await exec(insert('APR-000001'));
    await exec(
      insert('APR-000002', { status: "'approved'", decided_by: "'USR-0002'", decided_at: 'now()' }),
    );
    await exec(
      insert('APR-000003', {
        status: "'rejected'",
        decided_by: "'USR-0002'",
        decided_at: 'now()',
        remark: "'No.'",
      }),
    );
    await exec(
      insert('APR-000004', {
        status: "'withdrawn'",
        decided_by: "'USR-0001'",
        decided_at: 'now()',
        remark: "'Delegation cancelled.'",
      }),
    );
    expect(await q<{ n: number }>('select count(*)::int as n from approval_requests')).toEqual([
      { n: 4 },
    ]);
  });

  it('refuses a fourth kind and a fifth status', async () => {
    await rejects(insert('APR-000010', { kind: "'LEAVE'" }), 'approval_requests_kind_values');
    await rejects(insert('APR-000011', { status: "'cancelled'" }), 'approval_requests_');
  });

  it('keeps decided_by and decided_at together with the status', async () => {
    await rejects(
      insert('APR-000012', { decided_by: "'USR-0002'", decided_at: 'now()' }),
      'approval_requests_decided_consistent',
    );
    await rejects(
      insert('APR-000013', { status: "'approved'" }),
      'approval_requests_decided_consistent',
    );
    await rejects(
      insert('APR-000014', {
        status: "'withdrawn'",
        decided_by: "'USR-0001'",
        decided_at: 'now()',
      }),
      'approval_requests_reason_required',
    );
  });

  it('checks the id format, the foreign keys and one pending request per subject', async () => {
    await rejects(insert('APR-1'), 'approval_requests_id_format');
    await rejects(
      insert('APR-000015', { requested_by: "'USR-9999'" }),
      'approval_requests_requested_by_fk',
    );
    await exec(insert('APR-000020', { subject_id: "'DLG-000020'" }));
    await rejects(
      insert('APR-000021', { subject_id: "'DLG-000020'" }),
      'approval_requests_pending_unique',
    );
  });

  it('down drops the table and up creates it again', async () => {
    await runFile('0019_approval_requests.down.sql');
    expect(
      await q<{ n: number }>(
        `select count(*)::int as n from information_schema.tables where table_name = 'approval_requests'`,
      ),
    ).toEqual([{ n: 0 }]);
    await runFile('0019_approval_requests.up.sql');
    expect(
      await q<{ n: number }>(
        `select count(*)::int as n from information_schema.tables where table_name = 'approval_requests'`,
      ),
    ).toEqual([{ n: 1 }]);
  });
});
