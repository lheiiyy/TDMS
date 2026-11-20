import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

// FS-14 PR 1 against the real migrations (db/migrations 0007): roles (seed), users (MUT) and sessions,
// DATA-MODEL ENT-024, ENT-025 and ENT-030, and the audit_log foreign key. Plan: docs/plan-fs-14.md.
describe('roles, users and sessions (integration, real PostgreSQL; FS-14)', () => {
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
  const user = (id: string, no: string, short: string, extra = '') =>
    `insert into users (id, hr_employee_no, short_name, role_code, password_hash${extra ? ', ' + extra.split('|')[0] : ''})
     values ('${id}', '${no}', '${short}', 'admin', '$argon2id$stub'${extra ? ', ' + extra.split('|')[1] : ''})`;
  const TOKEN = (c: string) => `decode(repeat('${c}', 32), 'hex')`;

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it('seeds exactly the seven roles', async () => {
    const rows = await q<{ role_code: string; is_tdd_role: boolean }>(
      'select role_code, is_tdd_role from roles order by role_code',
    );
    expect(rows.map((r) => r.role_code)).toEqual([
      'admin',
      'area',
      'manager',
      'officer',
      'senior',
      'storehead',
      'supervisor',
    ]);
    expect(rows.filter((r) => r.is_tdd_role).length).toBe(5);
  });

  it('users: defaults, id format, digits-only handle, unique handle, role foreign key', async () => {
    await exec(user('USR-0001', '1001', 'Leo'));
    const [u] = await q<{
      must_change_password: boolean;
      failed_attempts: number;
      cooldown_until: Date | null;
      status: string;
      row_version: number;
      person_id: string | null;
    }>("select * from users where id = 'USR-0001'");
    expect(u).toMatchObject({
      must_change_password: false,
      failed_attempts: 0,
      cooldown_until: null,
      status: 'active',
      row_version: 1,
      person_id: null,
    });
    await rejects(user('USR-000002', '1002', 'A'), '23514', 'users_id_format');
    await rejects(user('USR-0002', '10x2', 'A'), '23514', 'users_hr_employee_no_digits');
    await rejects(user('USR-0002', '1001', 'A'), '23505', 'users_hr_employee_no_unique');
    await rejects(
      `insert into users (id, hr_employee_no, short_name, role_code, password_hash)
       values ('USR-0002', '1002', 'A', 'nobody', 'x')`,
      '23503',
      'users_role_fk',
    );
    await rejects(user('USR-0002', '1002', 'A', "status|'gone'"), '23514', 'users_status_valid');
    await rejects(
      user('USR-0002', '1002', 'A', 'failed_attempts|-1'),
      '23514',
      'users_failed_attempts',
    );
  });

  it('users: short_name and email are unique among active users only', async () => {
    await exec(user('USR-0010', '2001', 'Ann', "email|'ann@example.test'"));
    await rejects(user('USR-0011', '2002', 'Ann'), '23505', 'users_short_name_active_unique');
    await rejects(
      user('USR-0011', '2002', 'Ann2', "email|'ann@example.test'"),
      '23505',
      'users_email_active_unique',
    );
    await exec(user('USR-0012', '2003', 'NoMail1'));
    await exec(user('USR-0013', '2004', 'NoMail2'));
    await exec("update users set status = 'deactivated' where id = 'USR-0010'");
    await exec(user('USR-0014', '2005', 'Ann', "email|'ann@example.test'"));
  });

  it('sessions: only a 32-byte token hash, a real user, an end reason that pairs with ended_at', async () => {
    await exec(`insert into sessions (token_hash, user_id) values (${TOKEN('ab')}, 'USR-0001')`);
    await rejects(
      `insert into sessions (token_hash, user_id) values (${TOKEN('ab')}, 'USR-0001')`,
      '23505',
      'sessions_token_hash_unique',
    );
    await rejects(
      `insert into sessions (token_hash, user_id) values (decode('abcd', 'hex'), 'USR-0001')`,
      '23514',
      'sessions_token_hash_length',
    );
    await rejects(
      `insert into sessions (token_hash, user_id) values (${TOKEN('cd')}, 'USR-9999')`,
      '23503',
      'sessions_user_fk',
    );
    await rejects(
      `insert into sessions (token_hash, user_id, ended_at, ended_reason)
       values (${TOKEN('ef')}, 'USR-0001', now(), 'because')`,
      '23514',
      'sessions_ended_reason_valid',
    );
    await rejects(
      `insert into sessions (token_hash, user_id, ended_at) values (${TOKEN('ef')}, 'USR-0001', now())`,
      '23514',
      'sessions_ended_pair',
    );
    await exec(
      `insert into sessions (token_hash, user_id, ended_at, ended_reason)
       values (${TOKEN('ef')}, 'USR-0001', now(), 'idle')`,
    );
    const cols = await q<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'sessions' order by 1`,
    );
    expect(cols.map((c) => c.column_name)).toEqual([
      'created_at',
      'ended_at',
      'ended_reason',
      'id',
      'last_activity',
      'token_hash',
      'user_id',
    ]);
  });

  it('audit_log.user_id now points at a real user, and audit_log is still append-only', async () => {
    await exec(
      `insert into audit_log (id, action, user_id) values ('AUD-000001', 'AUTH.SIGNIN', 'USR-0001')`,
    );
    await exec(`insert into audit_log (id, action) values ('AUD-000002', 'SYSTEM.START')`);
    await rejects(
      `insert into audit_log (id, action, user_id) values ('AUD-000003', 'AUTH.SIGNIN', 'USR-9999')`,
      '23503',
      'audit_log_user_fk',
    );
    await rejects("update audit_log set action = 'X' where id = 'AUD-000001'", 'append-only');
    await rejects('delete from audit_log', 'append-only');
  });
});
