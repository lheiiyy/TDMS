import 'reflect-metadata';
import { errors } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { JobHandlerRegistry } from '../jobs/job-handler.registry.js';
import { DEFAULT_JOB_TIMINGS } from '../jobs/job-timings.js';
import { JobWorkerService } from '../jobs/job-worker.service.js';
import { JobsRepository } from '../jobs/jobs.repository.js';
import { EmailLogRepository } from '../mail/email-log.repository.js';
import { FakeMail } from '../mail/fake.mail.js';
import { MailSendHandler } from '../mail/mail-send.handler.js';
import { MAIL_SEND_JOB } from '../mail/mail-job.js';
import { FixedClock } from '../settings/clock.port.js';
import { SETTING_DEFINITIONS, SettingRegistry } from '../settings/setting-registry.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import { SettingsService } from '../settings/settings.service.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { AuthService } from './auth.service.js';
import { Argon2idHasher } from './password-hasher.js';
import { PasswordResetService } from './password-reset.service.js';
import { PasswordResetsRepository } from './password-resets.repository.js';
import { SessionsRepository } from './sessions.repository.js';
import { UsersRepository } from './users.repository.js';

// FS-17 PR 1, task 5: the reset flow and the mail.send job against a real PostgreSQL, with FakeMail
// (nothing is sent). Synthetic values only: no real name, ID, address or password.
const GOOD = 'Synthetic-pass-1';
const NEXT = 'Renewed-synth-22';
const BASE = 'http://localhost:5173';
const T0 = new Date('2026-12-14T01:00:00Z');

describe('PasswordResetService and the mail.send job (integration, real PostgreSQL; FS-17)', () => {
  let db: TestDatabase;
  let svc: PasswordResetService;
  let auth: AuthService;
  let worker: JobWorkerService;
  let jobs: JobsRepository;
  const clock = new FixedClock('2026-12-14');
  const hasher = new Argon2idHasher();
  const mail = new FakeMail();
  let seq = 0;

  const one = async <T>(sql: string, ...args: unknown[]): Promise<T> =>
    (await db.prisma.$queryRawUnsafe<T[]>(sql, ...args))[0]!;
  const count = async (sql: string, ...args: unknown[]): Promise<number> =>
    (await one<{ n: number }>(sql, ...args)).n;

  async function addUser(
    over: { email?: string | null; status?: string; must?: boolean } = {},
  ): Promise<{ id: string; no: string; email: string | null }> {
    seq += 1;
    const id = `USR-${String(seq).padStart(4, '0')}`;
    const no = `94${String(seq).padStart(4, '0')}`;
    const email = over.email === undefined ? `user${String(seq)}@example.test` : over.email;
    await db.prisma.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash, email, status,
                         must_change_password, failed_attempts, cooldown_until)
      values (${id}, ${no}, ${'Synthetic ' + id}, 'officer', ${await hasher.hash(GOOD)}, ${email},
              ${over.status ?? 'active'}, ${over.must ?? false}, 2, ${new Date(T0.getTime() + 600_000)})`;
    return { id, no, email };
  }

  /** Runs the queued mail.send jobs and returns the raw token of the newest fake message. */
  async function deliver(): Promise<string> {
    while (await worker.runOnce());
    const last = mail.sent[mail.sent.length - 1]!;
    const m = /#token=([A-Za-z0-9_-]{43})$/m.exec(last.text);
    return m![1]!;
  }

  const fail = <T>(p: Promise<T>): Promise<unknown> =>
    p.then(
      () => 'ok',
      (e: unknown) => e,
    );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    for (const [i, key, value] of [
      [1, 'CFG-001', '30'],
      [2, 'CFG-002', '3'],
      [3, 'CFG-003', '10'],
    ] as const)
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + i}, ${key}, ${value}, 'integer', 'security', '2026-01-01', null)`;
    const uow = new UnitOfWork(db.prisma);
    const ids = new IdService(new IdCounterRepository());
    const audit = new AuditWriter();
    const users = new UsersRepository();
    const sessions = new SessionsRepository();
    jobs = new JobsRepository(db.prisma);
    svc = new PasswordResetService(
      uow,
      users,
      new PasswordResetsRepository(),
      sessions,
      jobs,
      hasher,
      clock,
      audit,
      ids,
    );
    const settings = new SettingsService(
      uow,
      new SettingsRepository(),
      new SettingRegistry(SETTING_DEFINITIONS, []),
      clock,
      audit,
      ids,
    );
    auth = new AuthService(uow, users, sessions, hasher, settings, clock, audit, ids);
    await auth.onModuleInit();
    const registry = new JobHandlerRegistry();
    new MailSendHandler(
      registry,
      uow,
      users,
      new PasswordResetsRepository(),
      new EmailLogRepository(),
      ids,
      mail,
      {
        provider: 'fake',
        sendEnabled: false,
        fromAddress: null,
        fromName: null,
        appBaseUrl: BASE,
        smtp: null,
      },
    ).onModuleInit();
    worker = new JobWorkerService(
      jobs,
      registry,
      { ...DEFAULT_JOB_TIMINGS, heartbeatMs: 3_600_000 },
      'test',
    );
  });
  afterAll(async () => {
    await db.drop();
  });
  beforeEach(async () => {
    clock.at(T0);
    // Deliver what an earlier test left queued, so each test sees only its own messages.
    while (await worker.runOnce());
    mail.clear();
  });

  it('a known user by employee number: one reset row, one mail.send job, one audit row', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    expect(
      await count(`select count(*)::int as n from password_resets where user_id = $1`, u.id),
    ).toBe(1);
    const job = await one<{ type: string; dedupe_key: string; payload: Record<string, unknown> }>(
      `select type, dedupe_key, payload from jobs where payload->>'user_id' = $1`,
      u.id,
    );
    const reset = await one<{ id: string }>(
      `select id from password_resets where user_id = $1`,
      u.id,
    );
    expect(job.type).toBe(MAIL_SEND_JOB);
    expect(job.dedupe_key).toBe(`reset:${reset.id}`);
    expect(Object.keys(job.payload).sort()).toEqual(['record_id', 'template', 'token', 'user_id']);
    expect(job.payload).toMatchObject({ template: 'PASSWORD_RESET', record_id: reset.id });
    expect(JSON.stringify(job.payload)).not.toContain(u.email!);
    const a = await one<{
      entity: string;
      record_id: string;
      old_value: unknown;
      new_value: unknown;
    }>(
      `select entity, record_id, old_value, new_value from audit_log
       where action = 'AUTH.RESET_REQUESTED' and user_id = $1`,
      u.id,
    );
    expect(a).toEqual({
      entity: 'password_resets',
      record_id: reset.id,
      old_value: null,
      new_value: null,
    });
  });

  it('a known user by email, in any case: the same result', async () => {
    const u = await addUser({ email: `Mixed${String(seq + 1)}@Example.test` });
    await svc.requestReset(`  ${u.email!.toUpperCase()} `);
    expect(
      await count(`select count(*)::int as n from password_resets where user_id = $1`, u.id),
    ).toBe(1);
  });

  it('unknown, invalid, no-email and deactivated identifiers return the same and write nothing', async () => {
    const noMail = await addUser({ email: null });
    const off = await addUser({ status: 'deactivated' });
    const before = await Promise.all([
      count(`select count(*)::int as n from password_resets`),
      count(`select count(*)::int as n from jobs`),
      count(`select count(*)::int as n from audit_log`),
    ]);
    for (const id of [
      '99999999',
      'nobody@example.test',
      'not valid',
      noMail.no,
      off.no,
      off.email!,
    ])
      expect(await svc.requestReset(id)).toBeUndefined();
    const after = await Promise.all([
      count(`select count(*)::int as n from password_resets`),
      count(`select count(*)::int as n from jobs`),
      count(`select count(*)::int as n from audit_log`),
    ]);
    expect(after).toEqual(before);
  });

  it('a second request ends the first token; the 4th request in an hour creates nothing', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    const first = await deliver();
    await svc.requestReset(u.no);
    const second = await deliver();
    expect(second).not.toBe(first);
    expect(await fail(svc.completeReset(first, NEXT))).toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'token', code: 'INVALID_OR_EXPIRED' }] },
    });
    await svc.requestReset(u.no);
    await svc.requestReset(u.no); // the 4th in the hour
    expect(
      await count(`select count(*)::int as n from password_resets where user_id = $1`, u.id),
    ).toBe(3);
    expect(
      await count(
        `select count(*)::int as n from audit_log where action = 'AUTH.RESET_REQUESTED' and user_id = $1`,
        u.id,
      ),
    ).toBe(3);
  });

  it('a forced failure rolls back the reset row, the job and the audit row together', async () => {
    const u = await addUser();
    const broken = new PasswordResetService(
      new UnitOfWork(db.prisma),
      new UsersRepository(),
      new PasswordResetsRepository(),
      new SessionsRepository(),
      jobs,
      hasher,
      clock,
      {
        write: () => Promise.reject(new Error('audit down')),
      } as unknown as AuditWriter,
      new IdService(new IdCounterRepository()),
    );
    await expect(broken.requestReset(u.no)).rejects.toThrow('audit down');
    expect(
      await count(`select count(*)::int as n from password_resets where user_id = $1`, u.id),
    ).toBe(0);
    expect(
      await count(`select count(*)::int as n from jobs where payload->>'user_id' = $1`, u.id),
    ).toBe(0);
  });

  it('FS-17 PR 2: a replacement or a completion drops the earlier queued mail and its raw token', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    await svc.requestReset(u.no); // before any delivery: the first mail job is dropped
    const open = `select status, payload from jobs where dedupe_key like 'reset:%' order by id desc limit 2`;
    const jobs = await db.prisma.$queryRawUnsafe<{ status: string; payload: unknown }[]>(open);
    expect(jobs.map((j) => j.status).sort()).toEqual(['Done', 'Pending']);
    expect(jobs.filter((j) => j.status === 'Done')[0]!.payload).toBeNull();
    const token = await deliver();
    expect(mail.sent).toHaveLength(1); // only the newest reset is mailed
    await svc.requestReset(u.no);
    await svc.requestReset(u.no); // third: fine, still within the hourly limit
    mail.clear();
    while (await worker.runOnce());
    const newest = /#token=([A-Za-z0-9_-]{43})$/m.exec(mail.sent[mail.sent.length - 1]!.text)![1]!;
    expect(newest).not.toBe(token);
    await svc.requestReset(u.no); // 4th in the hour: nothing new
    await svc.completeReset(newest, NEXT);
    const left = await db.prisma.$queryRawUnsafe<{ n: number }[]>(
      `select count(*)::int as n from jobs where dedupe_key like 'reset:%' and status = 'Pending'`,
    );
    expect(left[0]!.n).toBe(0);
  });

  it('FS-17 PR 2: a mail whose reset expired while queued is not sent and the job ends Done with no payload', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    await db.prisma.$executeRaw`update password_resets set created_at = now() - interval '2 hours',
      expires_at = now() - interval '1 minute'
      where user_id = ${u.id}`;
    while (await worker.runOnce());
    expect(mail.sent).toHaveLength(0);
    const job = await one<{ status: string; payload: unknown }>(
      `select status, payload from jobs where dedupe_key like 'reset:%' order by id desc limit 1`,
    );
    expect(job).toEqual({ status: 'Done', payload: null });
    expect(
      await count(`select count(*)::int as n from email_log where to_user_id = $1`, u.id),
    ).toBe(0);
  });

  it('the mail: one FakeMail message to the address at send time, the token only in the link fragment', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    const token = await deliver();
    expect(mail.sent).toHaveLength(1);
    const m = mail.sent[0]!;
    expect(m.to).toBe(u.email);
    expect(m.text).toContain(`${BASE}/reset-password#token=${token}`);
    expect(m.text).not.toContain('?token=');
    const log = await db.prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `select to_user_id, template, record_type, provider, result, error_code, to_jsonb(e)::text as row
       from email_log e where to_user_id = $1`,
      u.id,
    );
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      to_user_id: u.id,
      template: 'PASSWORD_RESET',
      record_type: 'password_resets',
      provider: 'fake',
      result: 'Sent',
      error_code: null,
    });
    expect(String(log[0]!.row)).not.toContain(u.email!);
    expect(String(log[0]!.row)).not.toContain(token);
    const job = await one<{ status: string; payload: unknown }>(
      `select status, payload from jobs where dedupe_key like 'reset:%' order by id desc limit 1`,
    );
    expect(job).toEqual({ status: 'Done', payload: null });
  });

  it('a failed send writes one Failed email_log row per attempt, retries, then ends Failed with error_log', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    mail.failNext('MAIL_SEND_FAILED', 3);
    const id = (
      await one<{ id: string }>(
        `select id::text as id from jobs where payload->>'user_id' = $1`,
        u.id,
      )
    ).id;
    for (let i = 0; i < 3; i += 1) {
      await db.prisma.$executeRawUnsafe(
        `update jobs set run_after = now() where id = $1::bigint`,
        id,
      );
      expect(await worker.runOnce()).toBe(true);
    }
    const rows = await db.prisma.$queryRawUnsafe<{ result: string; error_code: string }[]>(
      `select result, error_code from email_log where to_user_id = $1 order by id`,
      u.id,
    );
    expect(rows).toEqual([
      { result: 'Failed', error_code: 'MAIL_SEND_FAILED' },
      { result: 'Failed', error_code: 'MAIL_SEND_FAILED' },
      { result: 'Failed', error_code: 'MAIL_SEND_FAILED' },
    ]);
    const job = await one<{ status: string; payload: unknown; last_error: string }>(
      `select status, payload, last_error from jobs where id = $1::bigint`,
      id,
    );
    expect(job).toMatchObject({ status: 'Failed', payload: null });
    expect(job.last_error).toContain('MAIL_SEND_FAILED');
    const el = await one<{ code: string; row: string }>(
      `select code, to_jsonb(e)::text as row from error_log e where entity_ref = $1`,
      `job:${id}`,
    );
    expect(el.code).toBe('JOB_FAILED');
    expect(el.row).not.toContain(u.email!);
  });

  it('completion: sets the password, ends every session of that user only, clears the flags, audits', async () => {
    const u = await addUser({ must: true });
    const other = await addUser();
    await db.prisma
      .$executeRaw`update users set cooldown_until = null where id in (${u.id}, ${other.id})`;
    clock.at(T0);
    await auth.signIn(other.no, GOOD);
    await db.prisma.$executeRaw`
      insert into sessions (token_hash, user_id) values (decode(repeat('aa', 32), 'hex'), ${u.id}),
                                                        (decode(repeat('bb', 32), 'hex'), ${u.id})`;
    await svc.requestReset(u.no);
    const token = await deliver();
    await svc.completeReset(token, NEXT);
    const row = await one<{
      must_change_password: boolean;
      failed_attempts: number;
      cooldown_until: Date | null;
    }>(
      `select must_change_password, failed_attempts, cooldown_until from users where id = $1`,
      u.id,
    );
    expect(row).toEqual({ must_change_password: false, failed_attempts: 0, cooldown_until: null });
    expect(
      await count(
        `select count(*)::int as n from sessions where user_id = $1 and ended_at is null`,
        u.id,
      ),
    ).toBe(0);
    expect(
      await count(
        `select count(*)::int as n from sessions where user_id = $1 and ended_reason = 'password_changed'`,
        u.id,
      ),
    ).toBe(2);
    expect(
      await count(
        `select count(*)::int as n from sessions where user_id = $1 and ended_at is null`,
        other.id,
      ),
    ).toBe(1);
    const a = await one<{ entity: string; record_id: string; new_value: unknown }>(
      `select entity, record_id, new_value from audit_log where action = 'AUTH.RESET_COMPLETED' and user_id = $1`,
      u.id,
    );
    expect(a.entity).toBe('password_resets');
    expect(a.record_id).toMatch(/^RST-\d{6}$/);
    expect(a.new_value).toBeNull();
    // the old password no longer signs in; the new one does
    expect(await fail(auth.signIn(u.no, GOOD))).toMatchObject({ code: 'AUTH_FAILED' });
    expect((await auth.signIn(u.no, NEXT)).user.userId).toBe(u.id);
  });

  it('the same token twice: the second fails with the same error as unknown, expired and malformed', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    const token = await deliver();
    await svc.completeReset(token, NEXT);
    await svc.requestReset(u.no);
    const fresh = await deliver();
    await db.prisma.$executeRawUnsafe(
      `update password_resets set created_at = now() - interval '31 minutes',
         expires_at = now() - interval '1 minute' where user_id = $1 and used_at is null`,
      u.id,
    );
    const errs = [
      await fail(svc.completeReset(token, 'Another-synth-33')),
      await fail(svc.completeReset(fresh, 'Another-synth-33')),
      await fail(svc.completeReset('A'.repeat(43), 'Another-synth-33')),
      await fail(svc.completeReset('short', 'Another-synth-33')),
      await fail(svc.completeReset(42, 'Another-synth-33')),
    ];
    for (const e of errs) {
      expect(e).toBeInstanceOf(errors.AppError);
      expect(e).toMatchObject({
        code: 'VALIDATION',
        details: { fields: [{ path: 'token', code: 'INVALID_OR_EXPIRED' }] },
      });
    }
    expect(new Set(errs.map((e) => (e as Error).message)).size).toBe(1);
  });

  it('a weak password or the current one is refused and the token stays usable', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    const token = await deliver();
    expect(await fail(svc.completeReset(token, 'short1'))).toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'new_password', code: 'TOO_SHORT' }] },
    });
    expect(await fail(svc.completeReset(token, GOOD))).toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'new_password', code: 'SAME_AS_CURRENT' }] },
    });
    expect(await svc.completeReset(token, NEXT)).toBeUndefined();
  });

  it('two parallel completions of one token: exactly one succeeds', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    const token = await deliver();
    const results = await Promise.all([
      fail(svc.completeReset(token, NEXT)),
      fail(svc.completeReset(token, 'Parallel-synth-44')),
    ]);
    expect(results.filter((r) => r === 'ok')).toHaveLength(1);
    expect(
      await count(
        `select count(*)::int as n from audit_log where action = 'AUTH.RESET_COMPLETED' and user_id = $1`,
        u.id,
      ),
    ).toBe(1);
  });

  it('no raw token, password or address in audit_log, email_log or error_log', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    const token = await deliver();
    await fail(svc.completeReset(token, 'weak'));
    await svc.completeReset(token, NEXT);
    const dump = await one<{ t: string }>(
      `select (select coalesce(json_agg(a), '[]') from audit_log a)::text ||
              (select coalesce(json_agg(e), '[]') from email_log e)::text ||
              (select coalesce(json_agg(r), '[]') from error_log r)::text as t`,
    );
    for (const planted of [token, NEXT, GOOD, u.email!]) expect(dump.t).not.toContain(planted);
  });

  it('AUTH-HARDENING: an invalid token with a weak password answers on token, not on the password', async () => {
    expect(await fail(svc.completeReset('x'.repeat(43), 'weak'))).toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'token', code: 'INVALID_OR_EXPIRED' }] },
    });
    expect(await fail(svc.completeReset('short', 'weak'))).toMatchObject({
      details: { fields: [{ path: 'token', code: 'INVALID_OR_EXPIRED' }] },
    });
  });

  it('AUTH-HARDENING: a valid token with a weak password gives the password codes and stays usable', async () => {
    const u = await addUser();
    await svc.requestReset(u.no);
    const token = await deliver();
    expect(await fail(svc.completeReset(token, 'short1'))).toMatchObject({
      details: { fields: [{ path: 'new_password', code: 'TOO_SHORT' }] },
    });
    expect(await svc.completeReset(token, NEXT)).toBeUndefined();
  });

  it('AUTH-HARDENING: a request and a completion for one user started together never deadlock', async () => {
    for (let i = 0; i < 6; i += 1) {
      const u = await addUser();
      await svc.requestReset(u.no);
      const token = await deliver();
      const [a, b] = await Promise.allSettled([
        svc.requestReset(u.no),
        svc.completeReset(token, NEXT),
      ]);
      for (const r of [a, b])
        if (r.status === 'rejected')
          expect(String((r.reason as Error).message)).not.toMatch(/deadlock/i);
      expect(a.status).toBe('fulfilled');
    }
  });
});
