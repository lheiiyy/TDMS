import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { runCli, type CliIo } from './bootstrap-admin.js';

// Synthetic values only: no real name, ID or password.
const PLANTED = 'Planted-Bootstrap-Pw7';
const NO = '900001';
const NAME = 'Synthetic Admin';

interface Run {
  code: number;
  out: string[];
  err: string[];
}

describe('first-Admin bootstrap (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = await setUpTestDatabase();
    // FS-40-SETTINGSEED: migration 0027 loads the documented defaults; this spec starts from an empty settings table (guard lifted for this delete only).
    await db.prisma.$transaction([
      db.prisma.$executeRawUnsafe(`alter table settings disable trigger settings_no_update_delete`),
      db.prisma.$executeRawUnsafe(`delete from settings`),
      db.prisma.$executeRawUnsafe(`alter table settings enable trigger settings_no_update_delete`),
    ]);
  });
  afterEach(async () => {
    await db.drop();
  });

  const env = (
    over: Record<string, string | undefined> = {},
  ): Record<string, string | undefined> => ({
    APP_ENV: 'test',
    DATABASE_URL: db.url,
    WEB_ORIGIN: 'http://localhost:5173',
    PORT: '3000',
    BOOTSTRAP_ADMIN_PASSWORD: PLANTED,
    ...over,
  });

  async function run(
    environment: Record<string, string | undefined>,
    argv: string[] = ['--employee-no', NO, '--short-name', NAME],
    io: Partial<CliIo> = {},
  ): Promise<Run> {
    const out: string[] = [];
    const err: string[] = [];
    const full: CliIo = {
      out: (l) => out.push(l),
      err: (l) => err.push(l),
      hasTerminal: false,
      promptPassword: () => Promise.resolve(null),
      ...io,
    };
    return { code: await runCli(argv, environment, full), out, err };
  }

  const count = async (table: string): Promise<number> =>
    (
      await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${table}`)
    )[0]!.n;

  const addUser = (): Promise<number> =>
    db.prisma.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash)
      values ('USR-0001', '800001', 'Existing', 'officer', 'not-a-real-hash')`;

  it('creates the Admin with the forced change, the audit row and the default settings, and prints only the ID', async () => {
    const r = await run(env());
    expect(r.code).toBe(0);
    expect(r.out).toEqual(['USR-0001']);
    const u = (
      await db.prisma.$queryRawUnsafe<
        {
          id: string;
          role_code: string;
          must_change_password: boolean;
          password_hash: string;
          hr_employee_no: string;
        }[]
      >(`select id, role_code, must_change_password, password_hash, hr_employee_no from users`)
    )[0]!;
    expect(u).toMatchObject({
      id: 'USR-0001',
      role_code: 'admin',
      must_change_password: true,
      hr_employee_no: NO,
    });
    expect(u.password_hash).not.toContain(PLANTED);
    expect(await new Argon2idHasher().verify(u.password_hash, PLANTED)).toBe(true);
    const audit = await db.prisma.$queryRawUnsafe<{ user_id: string; entity: string }[]>(
      `select user_id, entity from audit_log where action = 'AUTH.BOOTSTRAP'`,
    );
    expect(audit).toEqual([{ user_id: 'USR-0001', entity: 'users' }]);
    const cfg = await db.prisma.$queryRawUnsafe<{ setting_key: string; value: string }[]>(
      `select setting_key, value from settings order by setting_key`,
    );
    expect(cfg).toEqual([
      { setting_key: 'CFG-001', value: '30' },
      { setting_key: 'CFG-002', value: '5' },
      { setting_key: 'CFG-003', value: '15' },
    ]);
  });

  it('keeps an existing CFG value and does not overwrite it', async () => {
    await db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values ('SET-900001', 'CFG-002', '3', 'integer', 'security', '2026-01-01', null)`;
    expect((await run(env())).code).toBe(0);
    const rows = await db.prisma.$queryRawUnsafe<{ value: string }[]>(
      `select value from settings where setting_key = 'CFG-002'`,
    );
    expect(rows).toEqual([{ value: '3' }]);
  });

  it('refuses when the database already holds a user, and writes nothing', async () => {
    await addUser();
    const auditBefore = await count('audit_log');
    const r = await run(env());
    expect(r.code).toBe(1);
    expect(r.out).toEqual([]);
    expect(r.err.join(' ')).toContain('already holds a user');
    expect(await count('users')).toBe(1);
    expect(await count('audit_log')).toBe(auditBefore);
    expect(await count('settings')).toBe(0);
  });

  it('refuses a second run after the first succeeded', async () => {
    expect((await run(env())).code).toBe(0);
    expect((await run(env())).code).toBe(1);
    expect(await count('users')).toBe(1);
  });

  it('refuses outright on a production database that holds users', async () => {
    await addUser();
    const r = await run(env({ APP_ENV: 'production' }));
    expect(r.code).toBe(1);
    expect(r.err.join(' ')).toContain('production database and it already holds users');
    expect(await count('users')).toBe(1);
  });

  it('refuses on production even when the database is empty (FS-40)', async () => {
    const r = await run(env({ APP_ENV: 'production' }));
    expect(r.code).toBe(1);
    expect(r.err.join(' ')).toContain('FS-40');
    expect(await count('users')).toBe(0);
  });

  it('refuses when CI is set', async () => {
    const r = await run(env({ CI: 'true' }));
    expect(r.code).toBe(1);
    expect(r.err.join(' ')).toContain('CI');
    expect(await count('users')).toBe(0);
  });

  it('refuses with no terminal and no environment password', async () => {
    const r = await run(env({ BOOTSTRAP_ADMIN_PASSWORD: undefined }));
    expect(r.code).toBe(1);
    expect(r.err.join(' ')).toContain('no password');
    expect(await count('users')).toBe(0);
  });

  it('asks for the password in a terminal, and refuses when the two entries differ', async () => {
    const ok = await run(env({ BOOTSTRAP_ADMIN_PASSWORD: undefined }), undefined, {
      hasTerminal: true,
      promptPassword: () => Promise.resolve(PLANTED),
    });
    expect(ok.code).toBe(0);
    expect(await count('users')).toBe(1);
  });

  it('refuses when the two typed passwords do not match', async () => {
    const r = await run(env({ BOOTSTRAP_ADMIN_PASSWORD: undefined }), undefined, {
      hasTerminal: true,
      promptPassword: () => Promise.resolve(null),
    });
    expect(r.code).toBe(1);
    expect(await count('users')).toBe(0);
  });

  it('refuses a password that breaks FX-002, without echoing it', async () => {
    const weak = 'weakweak';
    const r = await run(env({ BOOTSTRAP_ADMIN_PASSWORD: weak }));
    expect(r.code).toBe(1);
    expect(r.err.join(' ')).not.toContain(weak);
    expect(await count('users')).toBe(0);
  });

  it('refuses a password given as an argument, without echoing it', async () => {
    const r = await run(env({ BOOTSTRAP_ADMIN_PASSWORD: undefined }), ['--password', PLANTED]);
    expect(r.code).toBe(1);
    expect(r.err.join(' ')).not.toContain(PLANTED);
    expect(await count('users')).toBe(0);
  });

  it('refuses a bad Employee ID and a missing short name', async () => {
    expect((await run(env(), ['--employee-no', 'abc', '--short-name', NAME])).code).toBe(1);
    expect((await run(env(), ['--employee-no', NO])).code).toBe(1);
    expect(await count('users')).toBe(0);
  });

  it('reads the ID and the name from the environment', async () => {
    const r = await run(
      env({ BOOTSTRAP_ADMIN_EMPLOYEE_NO: NO, BOOTSTRAP_ADMIN_SHORT_NAME: NAME }),
      [],
    );
    expect(r.code).toBe(0);
  });

  it('refuses an invalid configuration without echoing a value', async () => {
    const r = await run(env({ WEB_ORIGIN: undefined }));
    expect(r.code).toBe(1);
    expect(r.err.join(' ')).toContain('WEB_ORIGIN');
    expect(await count('users')).toBe(0);
  });

  it('runs without PORT', async () => {
    const r = await run(env({ PORT: undefined }));
    expect(r.code).toBe(0);
    expect(await count('users')).toBe(1);
  });

  it('runs with a blank PORT (counts as absent)', async () => {
    const r = await run(env({ PORT: '  ' }));
    expect(r.code).toBe(0);
    expect(await count('users')).toBe(1);
  });

  it('still refuses an invalid PORT, naming the setting and not echoing the value', async () => {
    const r = await run(env({ PORT: 'abc-secret-7' }));
    expect(r.code).toBe(1);
    expect(r.err.join(' ')).toContain('PORT');
    expect(r.err.join(' ') + r.out.join(' ')).not.toContain('abc-secret-7');
    expect(await count('users')).toBe(0);
  });

  it('plants a password: it is in no output, log, audit row, error_log row or setting', async () => {
    const captured: string[] = [];
    const out = process.stdout.write.bind(process.stdout);
    const errw = process.stderr.write.bind(process.stderr);
    const grab = ((c: string | Uint8Array): boolean => {
      captured.push(typeof c === 'string' ? c : Buffer.from(c).toString('utf8'));
      return true;
    }) as typeof process.stdout.write;
    process.stdout.write = grab;
    process.stderr.write = grab;
    const runs: Run[] = [];
    try {
      runs.push(await run(env())); // success
      runs.push(await run(env())); // refused: populated
      runs.push(await run(env({ APP_ENV: 'production' }))); // refused: production
      runs.push(await run(env({ DATABASE_URL: 'postgresql://nobody:nope@127.0.0.1:1/none' }))); // failure
    } finally {
      process.stdout.write = out;
      process.stderr.write = errw;
    }
    const everything = JSON.stringify(runs) + captured.join('');
    expect(everything).not.toContain(PLANTED);
    for (const table of ['audit_log', 'error_log', 'settings', 'users']) {
      const text = JSON.stringify(
        await db.prisma.$queryRawUnsafe<unknown[]>(`select * from ${table}`),
      );
      expect(text).not.toContain(PLANTED);
    }
  });
});
