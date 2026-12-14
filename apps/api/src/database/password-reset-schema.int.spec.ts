import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

const MIGRATIONS = fileURLToPath(new URL('../../../../db/migrations/', import.meta.url));

// FS-17 PR 1 against the real migrations (db/migrations 0016 and 0017): password_resets (DATA-MODEL
// ENT-031) and email_log (ENT-007). Plan: docs/plan-fs-17.md, section Schema. Synthetic values only.
describe('password_resets and email_log (integration, real PostgreSQL; FS-17)', () => {
  let db: TestDatabase;
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);
  const q = <T>(sql: string) => db.prisma.$queryRawUnsafe<T[]>(sql);
  const rejects = async (sql: string, code: string, name?: string): Promise<void> => {
    let err: { message?: string; meta?: { code?: string } } | undefined;
    try {
      await exec(sql);
    } catch (e) {
      err = e as typeof err;
    }
    expect(err).toBeDefined();
    expect(String(err?.message) + JSON.stringify(err?.meta)).toContain(code);
    if (name) expect(String(err?.message) + JSON.stringify(err?.meta)).toContain(name);
  };
  const HASH = (c: string) => `decode(repeat('${c}', 32), 'hex')`;
  const reset = (id: string, hash: string, extra = '') =>
    `insert into password_resets (id, user_id, token_hash, expires_at${extra ? ', ' + extra.split('|')[0] : ''})
     values ('${id}', 'USR-0001', ${hash}, now() + interval '30 minutes'${extra ? ', ' + extra.split('|')[1] : ''})`;
  const mail = (id: string) =>
    `insert into email_log (id, to_user_id, template, provider, result)
     values ('${id}', 'USR-0001', 'PASSWORD_RESET', 'fake', 'Sent')`;
  const columns = async (t: string): Promise<string[]> =>
    (
      await q<{ column_name: string }>(
        `select column_name from information_schema.columns
         where table_schema = 'public' and table_name = '${t}' order by 1`,
      )
    ).map((c) => c.column_name);

  /** Runs one migration file on the test database with the plain driver (several statements). */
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
       values ('USR-0001', '900001', 'Synthetic one', 'officer', 'not-a-real-hash')`,
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('password_resets: the planned columns, nothing else (no row_version, no address)', async () => {
    expect(await columns('password_resets')).toEqual([
      'created_at',
      'expires_at',
      'id',
      'token_hash',
      'used_at',
      'user_id',
    ]);
  });

  it('password_resets: id format, 32-byte unique hash, a real user, expiry after creation', async () => {
    await exec(reset('RST-000001', HASH('ab')));
    await rejects(reset('RST-0002', HASH('cd')), '23514', 'password_resets_id_format');
    await rejects(
      reset('RST-000002', `decode('abcd', 'hex')`),
      '23514',
      'password_resets_token_hash_length',
    );
    await rejects(reset('RST-000002', HASH('ab')), '23505', 'password_resets_token_hash_unique');
    await rejects(
      `insert into password_resets (id, user_id, token_hash, expires_at)
       values ('RST-000002', 'USR-9999', ${HASH('cd')}, now() + interval '30 minutes')`,
      '23503',
      'password_resets_user_fk',
    );
    await rejects(
      `insert into password_resets (id, user_id, token_hash, created_at, expires_at)
       values ('RST-000002', 'USR-0001', ${HASH('cd')}, '2026-12-14T01:00:00Z', '2026-12-14T01:00:00Z')`,
      '23514',
      'password_resets_expiry_after_creation',
    );
    await rejects(
      `insert into password_resets (id, user_id, token_hash, created_at, expires_at)
       values ('RST-000002', 'USR-0001', ${HASH('cd')}, '2026-12-14T01:00:00Z', '2026-12-14T00:59:59Z')`,
      '23514',
      'password_resets_expiry_after_creation',
    );
    const [row] = await q<{ used_at: Date | null }>(
      "select used_at from password_resets where id = 'RST-000001'",
    );
    expect(row!.used_at).toBeNull();
  });

  it('email_log: the planned columns, with no recipient address and no token column', async () => {
    expect(await columns('email_log')).toEqual([
      'error_code',
      'id',
      'job_id',
      'provider',
      'record_id',
      'record_type',
      'result',
      'sent_at',
      'template',
      'to_user_id',
    ]);
  });

  it('email_log: id format, a real user, template, provider and result values, error code length', async () => {
    await exec(mail('EML-000001'));
    await exec(
      `insert into email_log (id, to_user_id, template, record_type, record_id, job_id, provider,
                              result, error_code)
       values ('EML-000002', 'USR-0001', 'PASSWORD_RESET', 'password_resets', 'RST-000001', 7, 'fake',
               'Failed', 'MAIL_SEND_FAILED')`,
    );
    await rejects(mail('EML-0003'), '23514', 'email_log_id_format');
    await rejects(
      `insert into email_log (id, to_user_id, template, provider, result)
       values ('EML-000003', 'USR-9999', 'PASSWORD_RESET', 'fake', 'Sent')`,
      '23503',
      'email_log_to_user_fk',
    );
    await rejects(
      `insert into email_log (id, to_user_id, template, provider, result)
       values ('EML-000003', 'USR-0001', '', 'fake', 'Sent')`,
      '23514',
      'email_log_template_not_empty',
    );
    await rejects(
      `insert into email_log (id, to_user_id, template, provider, result)
       values ('EML-000003', 'USR-0001', 'PASSWORD_RESET', 'pigeon', 'Sent')`,
      '23514',
      'email_log_provider_values',
    );
    await rejects(
      `insert into email_log (id, to_user_id, template, provider, result)
       values ('EML-000003', 'USR-0001', 'PASSWORD_RESET', 'fake', 'Maybe')`,
      '23514',
      'email_log_result_values',
    );
    await rejects(
      `insert into email_log (id, to_user_id, template, provider, result, error_code)
       values ('EML-000003', 'USR-0001', 'PASSWORD_RESET', 'fake', 'Failed', repeat('X', 101))`,
      '23514',
      'email_log_error_code_length',
    );
    const rows = await q<{ id: string; result: string; job_id: bigint | null }>(
      'select id, result, job_id from email_log order by id',
    );
    expect(rows.map((r) => [r.id, r.result, r.job_id === null ? null : Number(r.job_id)])).toEqual([
      ['EML-000001', 'Sent', null],
      ['EML-000002', 'Failed', 7],
    ]);
  });

  it('down and up again: 0017 then 0016 drop their tables, and up creates them again', async () => {
    await runFile('0017_email_log.down.sql');
    await runFile('0016_password_resets.down.sql');
    expect(await columns('email_log')).toEqual([]);
    expect(await columns('password_resets')).toEqual([]);
    await runFile('0016_password_resets.up.sql');
    await runFile('0017_email_log.up.sql');
    expect(await columns('password_resets')).toHaveLength(6);
    expect(await columns('email_log')).toHaveLength(10);
  });
});
