import 'reflect-metadata';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FixedClock } from '../settings/clock.port.js';
import { SETTING_DEFINITIONS, SettingRegistry } from '../settings/setting-registry.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import { SettingsService } from '../settings/settings.service.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { AuthService, type CurrentSession } from './auth.service.js';
import { Argon2idHasher } from './password-hasher.js';
import { SessionsRepository } from './sessions.repository.js';
import { UsersRepository } from './users.repository.js';

// Synthetic values only: no real name, ID or password.
const GOOD = 'Synthetic-pass-1';
const NEXT = 'Another-synth-2';
const T0 = new Date('2026-11-20T01:00:00Z');
const minutes = (n: number, from: Date = T0): Date => new Date(from.getTime() + n * 60_000);

async function build(db: TestDatabase, clock: FixedClock): Promise<AuthService> {
  const uow = new UnitOfWork(db.prisma);
  const ids = new IdService(new IdCounterRepository());
  const audit = new AuditWriter();
  const settings = new SettingsService(
    uow,
    new SettingsRepository(),
    new SettingRegistry(SETTING_DEFINITIONS, []),
    clock,
    audit,
    ids,
  );
  const svc = new AuthService(
    uow,
    new UsersRepository(),
    new SessionsRepository(),
    new Argon2idHasher(),
    settings,
    clock,
    audit,
    ids,
  );
  await svc.onModuleInit();
  return svc;
}

describe('AuthService (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let svc: AuthService;
  const clock = new FixedClock('2026-11-20');
  const hasher = new Argon2idHasher();
  let seq = 0;

  const one = async <T>(sql: string, ...args: unknown[]): Promise<T> =>
    (await db.prisma.$queryRawUnsafe<T[]>(sql, ...args))[0]!;

  /** A new active user with a known password; the number keeps every test on its own user. */
  async function addUser(
    over: { status?: string; must?: boolean; password?: string } = {},
  ): Promise<{ id: string; no: string }> {
    seq += 1;
    const id = `USR-${String(seq).padStart(4, '0')}`;
    const no = `90${String(seq).padStart(4, '0')}`;
    const hash = await hasher.hash(over.password ?? GOOD);
    await db.prisma.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash,
                         must_change_password, status)
      values (${id}, ${no}, ${'Synthetic ' + id}, 'officer', ${hash},
              ${over.must ?? false}, ${over.status ?? 'active'})`;
    return { id, no };
  }

  const setting = (key: string, value: string): Promise<number> =>
    db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values (${'SET-90000' + key.slice(-1)}, ${key}, ${value}, 'integer', 'security', '2026-01-01', null)`;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await setting('CFG-001', '30');
    await setting('CFG-002', '3');
    await setting('CFG-003', '10');
    svc = await build(db, clock);
  });
  afterAll(async () => {
    await db.drop();
  });
  beforeEach(() => clock.at(T0));

  const attempt = (no: string, pw: string): Promise<unknown> =>
    svc.signIn(no, pw).then(
      () => 'ok',
      (e: unknown) => e,
    );

  it('signs in: stores only the SHA-256 of the token, audits it, stamps last_login_at', async () => {
    const u = await addUser();
    const r = await svc.signIn(u.no, GOOD);
    expect(r.user).toMatchObject({ userId: u.id, roleCode: 'officer', mustChangePassword: false });
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const s = await one<{ token_hash: Buffer; n: number }>(
      `select token_hash, (select count(*)::int from sessions where user_id = $1) as n
       from sessions where user_id = $1`,
      u.id,
    );
    expect(s.n).toBe(1);
    expect(s.token_hash).toHaveLength(32);
    expect(s.token_hash.toString('base64url')).not.toBe(r.token);
    const a = await one<{ n: number }>(
      `select count(*)::int as n from audit_log where action = 'AUTH.SIGNIN' and user_id = $1`,
      u.id,
    );
    expect(a.n).toBe(1);
    const row = await one<{ last_login_at: Date }>(
      `select last_login_at from users where id = $1`,
      u.id,
    );
    expect(row.last_login_at.getTime()).toBe(T0.getTime());
  });

  it('gives the same error for an unknown ID, a wrong password and a deactivated user', async () => {
    const u = await addUser();
    const off = await addUser({ status: 'deactivated' });
    const errs = [
      await attempt('9999999', GOOD),
      await attempt(u.no, 'Wrong-pass-9'),
      await attempt(off.no, GOOD),
    ] as { code: string; message: string; details: unknown }[];
    for (const e of errs) expect(e).toMatchObject({ code: 'AUTH_FAILED', details: {} });
    expect(new Set(errs.map((e) => e.message)).size).toBe(1);
    // The failed row for an unknown ID stores no ID and no value.
    const unknown = await one<{ hr_employee_no: string | null; user_id: string | null }>(
      `select hr_employee_no, user_id from audit_log
       where action = 'AUTH.FAILED' and user_id is null order by created_at desc limit 1`,
    );
    expect(unknown).toEqual({ hr_employee_no: null, user_id: null });
  });

  it('pauses after CFG-002 failures, refuses a correct password during the pause, then releases', async () => {
    const u = await addUser();
    expect(await attempt(u.no, 'Wrong-pass-1')).toMatchObject({ code: 'AUTH_FAILED' });
    expect(await attempt(u.no, 'Wrong-pass-2')).toMatchObject({ code: 'AUTH_FAILED' });
    // The third failure (CFG-002 = 3) pauses; it is still AUTH_FAILED, the next try sees the pause.
    expect(await attempt(u.no, 'Wrong-pass-3')).toMatchObject({ code: 'AUTH_FAILED' });
    expect(
      (
        await one<{ n: number }>(
          `select count(*)::int as n from audit_log where action = 'AUTH.LOCKED' and user_id = $1`,
          u.id,
        )
      ).n,
    ).toBe(1);
    const paused = await one<{ failed_attempts: number; cooldown_until: Date }>(
      `select failed_attempts, cooldown_until from users where id = $1`,
      u.id,
    );
    expect(paused.failed_attempts).toBe(0);
    expect(paused.cooldown_until.getTime()).toBe(minutes(10).getTime());

    clock.at(minutes(5));
    expect(await attempt(u.no, GOOD)).toMatchObject({
      code: 'AUTH_LOCKED',
      details: { retry_after: 300 },
    });
    clock.at(new Date(minutes(10).getTime() - 1000));
    expect(await attempt(u.no, GOOD)).toMatchObject({
      code: 'AUTH_LOCKED',
      details: { retry_after: 1 },
    });
    clock.at(minutes(10)); // exactly the end of the pause: free
    expect(await attempt(u.no, GOOD)).toBe('ok');
    const after = await one<{ failed_attempts: number; cooldown_until: Date | null }>(
      `select failed_attempts, cooldown_until from users where id = $1`,
      u.id,
    );
    expect(after).toEqual({ failed_attempts: 0, cooldown_until: null });
  });

  it('a success clears the failed counter', async () => {
    const u = await addUser();
    await attempt(u.no, 'Wrong-pass-1');
    await attempt(u.no, 'Wrong-pass-2');
    expect(await attempt(u.no, GOOD)).toBe('ok');
    await attempt(u.no, 'Wrong-pass-3');
    await attempt(u.no, 'Wrong-pass-4');
    // Two wrong ones after the reset: not paused yet.
    expect(await attempt(u.no, GOOD)).toBe('ok');
  });

  it('reads the limits from settings: a changed CFG-002 changes the lock point', async () => {
    const u = await addUser();
    await db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values ('SET-900012', 'CFG-002', '2', 'integer', 'security', '2026-11-01', 'SET-900002')`;
    await attempt(u.no, 'Wrong-pass-1');
    await attempt(u.no, 'Wrong-pass-2'); // second failure now pauses
    expect(await attempt(u.no, GOOD)).toMatchObject({ code: 'AUTH_LOCKED' });
    await db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values ('SET-900013', 'CFG-002', '3', 'integer', 'security', '2026-11-02', 'SET-900012')`;
  });

  it('keeps a session valid at exactly CFG-001 minutes and expires it one second later', async () => {
    const u = await addUser();
    const { token } = await svc.signIn(u.no, GOOD);
    clock.at(minutes(30));
    const live = await svc.getSession(token);
    expect(live.user.userId).toBe(u.id);
    // The touch moved last_activity to minute 30, so the limit counts from there.
    clock.at(new Date(minutes(60).getTime() + 1000));
    await expect(svc.getSession(token)).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    const row = await one<{ ended_reason: string }>(
      `select ended_reason from sessions where user_id = $1`,
      u.id,
    );
    expect(row.ended_reason).toBe('idle');
    await expect(svc.getSession(token)).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
  });

  it('writes last_activity at most once a minute', async () => {
    const u = await addUser();
    const { token } = await svc.signIn(u.no, GOOD);
    const last = (): Promise<{ last_activity: Date }> =>
      one(`select last_activity from sessions where user_id = $1`, u.id);
    clock.at(new Date(T0.getTime() + 59_000));
    await svc.getSession(token);
    expect((await last()).last_activity.getTime()).toBe(T0.getTime());
    clock.at(new Date(T0.getTime() + 60_000));
    await svc.getSession(token);
    expect((await last()).last_activity.getTime()).toBe(T0.getTime() + 60_000);
  });

  it('refuses an unknown, malformed or oversized token', async () => {
    await expect(svc.getSession('nope')).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(svc.getSession(undefined)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(svc.getSession('x'.repeat(500))).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
  });

  it('refuses a deactivated user at once, with the old token', async () => {
    const u = await addUser();
    const { token } = await svc.signIn(u.no, GOOD);
    await db.prisma.$executeRaw`update users set status = 'deactivated' where id = ${u.id}`;
    await expect(svc.getSession(token)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    const row = await one<{ ended_reason: string }>(
      `select ended_reason from sessions where user_id = $1`,
      u.id,
    );
    expect(row.ended_reason).toBe('deactivated');
  });

  it('signs out: the same token is refused afterwards, one audit row', async () => {
    const u = await addUser();
    const { token } = await svc.signIn(u.no, GOOD);
    await svc.signOut(await svc.getSession(token));
    await expect(svc.getSession(token)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    const row = await one<{ ended_reason: string }>(
      `select ended_reason from sessions where user_id = $1`,
      u.id,
    );
    expect(row.ended_reason).toBe('sign_out');
    expect(
      (
        await one<{ n: number }>(
          `select count(*)::int as n from audit_log where action = 'AUTH.SIGNOUT' and user_id = $1`,
          u.id,
        )
      ).n,
    ).toBe(1);
  });

  it('every sign-in gets a new token', async () => {
    const u = await addUser();
    const a = await svc.signIn(u.no, GOOD);
    const b = await svc.signIn(u.no, GOOD);
    expect(a.token).not.toBe(b.token);
  });

  describe('change password', () => {
    async function signedIn(over: { must?: boolean } = {}): Promise<{
      u: { id: string; no: string };
      session: CurrentSession;
      token: string;
    }> {
      const u = await addUser(over);
      const { token } = await svc.signIn(u.no, GOOD);
      return { u, token, session: await svc.getSession(token) };
    }

    it('clears the forced-change flag, ends the other sessions, keeps this one, audits', async () => {
      const { u, session, token } = await signedIn({ must: true });
      const other = await svc.signIn(u.no, GOOD);
      await svc.changePassword(session, GOOD, NEXT);
      const flag = await one<{ must_change_password: boolean; row_version: number }>(
        `select must_change_password, row_version from users where id = $1`,
        u.id,
      );
      expect(flag).toEqual({ must_change_password: false, row_version: 2 });
      await expect(svc.getSession(other.token)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
      expect((await svc.getSession(token)).user.userId).toBe(u.id);
      const ended = await one<{ ended_reason: string }>(
        `select ended_reason from sessions where token_hash <> (select token_hash from sessions where id = $2) and user_id = $1 and ended_at is not null`,
        u.id,
        session.sessionId,
      );
      expect(ended.ended_reason).toBe('password_changed');
      expect(await attempt(u.no, GOOD)).toMatchObject({ code: 'AUTH_FAILED' });
      expect(await attempt(u.no, NEXT)).toBe('ok');
      expect(
        (
          await one<{ n: number }>(
            `select count(*)::int as n from audit_log where action = 'AUTH.PASSWORD_CHANGED' and user_id = $1`,
            u.id,
          )
        ).n,
      ).toBe(1);
    });

    it('applies FX-002: the same, a short, a letters-only and a long value are refused, no change', async () => {
      const { u, session } = await signedIn();
      for (const bad of [GOOD, 'Short1a', 'onlyletters', '12345678', 'a1'.repeat(65)])
        await expect(svc.changePassword(session, GOOD, bad)).rejects.toMatchObject({
          code: 'VALIDATION',
        });
      const row = await one<{ row_version: number }>(
        `select row_version from users where id = $1`,
        u.id,
      );
      expect(row.row_version).toBe(1);
      // The refusal never echoes the submitted value.
      await expect(svc.changePassword(session, GOOD, 'onlyletters')).rejects.not.toThrow(
        /onlyletters/,
      );
    });

    it('counts a wrong current password on the same counter and can pause the account', async () => {
      const { u, session } = await signedIn();
      for (let i = 0; i < 3; i += 1)
        await expect(svc.changePassword(session, 'Wrong-pass-0', NEXT)).rejects.toMatchObject({
          code: 'AUTH_FAILED',
        });
      await expect(svc.changePassword(session, GOOD, NEXT)).rejects.toMatchObject({
        code: 'AUTH_LOCKED',
      });
      expect(await attempt(u.no, GOOD)).toMatchObject({ code: 'AUTH_LOCKED' });
    });
  });

  it('refuses sign-in input that is empty, not text or over the length bound', async () => {
    for (const [id, pw] of [
      ['', GOOD],
      ['900001', ''],
      [123, GOOD],
      ['900001', 'a'.repeat(129)],
      ['9'.repeat(33), GOOD],
    ] as [unknown, unknown][])
      await expect(svc.signIn(id, pw)).rejects.toMatchObject({ code: 'AUTH_FAILED' });
  });
});

describe('AuthService with no CFG-001 to CFG-003 rows (integration)', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it('fails closed with CONFIG_MISSING and uses no default', async () => {
    const svc = await build(db, new FixedClock('2026-11-20'));
    await expect(svc.signIn('900001', 'Synthetic-pass-1')).rejects.toMatchObject({
      code: 'CONFIG_MISSING',
    });
  });
});
