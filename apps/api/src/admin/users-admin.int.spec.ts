import 'reflect-metadata';
import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { matrixAdminRules } from '@tdms/shared';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { PermissionService } from '../authz/permission.service.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { UsersAdminService } from './users-admin.service.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];
const NOT_ADMIN: readonly Role[] = ['officer', 'supervisor', 'manager', 'senior'];
const REASON = 'Approved by the T&D head.';

/** Everything written to stdout and stderr while a test runs. */
function captureAll(): { text: () => string; stop: () => void } {
  const out = process.stdout.write.bind(process.stdout);
  const err = process.stderr.write.bind(process.stderr);
  let buffer = '';
  const grab = ((chunk: string | Uint8Array): boolean => {
    buffer += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stdout.write;
  process.stdout.write = grab;
  process.stderr.write = grab;
  return {
    text: () => buffer,
    stop: () => {
      process.stdout.write = out;
      process.stderr.write = err;
    },
  };
}

// FS-21: user administration (PERM-110, PERM-115, WF-012). Synthetic users only.
describe('Users administration (integration, real PostgreSQL; FS-21)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-25');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};
  const cookies: Partial<Record<Role, string>> = {};
  const targets = ['USR-0101', 'USR-0102', 'USR-0103'];

  async function call(method: string, path: string, body: unknown, role: Role | null = 'admin') {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-tdms-csrf': '1',
    };
    if (role) headers.cookie = cookies[role]!;
    const res = await fetch(`${base}${path}`, { method, headers, body: JSON.stringify(body) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json().catch(() => null)) as any;
    return { status: res.status, body: json, headers: res.headers };
  }
  const create = (b: unknown, role: Role | null = 'admin') =>
    call('POST', '/api/v1/admin/users', b, role);
  const putRole = (id: string, b: unknown, role: Role | null = 'admin') =>
    call('PUT', `/api/v1/admin/users/${id}/role`, b, role);
  const putStatus = (id: string, b: unknown, role: Role | null = 'admin') =>
    call('PUT', `/api/v1/admin/users/${id}/status`, b, role);
  const signInRaw = async (no: string, password: string) => {
    const res = await fetch(`${base}/api/v1/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
      body: JSON.stringify({ hr_employee_no: no, password }),
    });
    return { res, body: (await res.json().catch(() => null)) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const signIn = async (role: Role): Promise<string> =>
    (await signInRaw(users[role]!.no, GOOD)).res.headers.get('set-cookie')!.split(';')[0]!;
  const q = <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
  const audits = (id: string) =>
    q<{
      action: string;
      old_value: unknown;
      new_value: unknown;
      reason: string | null;
      user_id: string;
    }>(
      `select action, old_value, new_value, reason, user_id from audit_log
       where entity = 'users' and record_id = '${id}' and id > '${baseline}'
         and (action like 'USER.%' or action like 'SESSION.%') order by id`,
    );
  const statusHistory = (id: string) =>
    q<Record<string, unknown>>(
      `select from_status, to_status, effective_date::text as effective_date, remark, user_id
       from status_history
       where entity = 'users' and record_id = '${id}' and id > '${historyBaseline}' order by id`,
    );
  const fieldHistory = (id: string) =>
    q<Record<string, unknown>>(
      `select field, old_value, new_value, user_id from record_history
       where entity = 'users' and record_id = '${id}' and id > '${historyBaseline}' order by id`,
    );
  /** Resolves when a statement containing `text` waits for a lock in this test database. */
  const waitForBlocked = async (text: string): Promise<void> => {
    for (let i = 0; i < 150; i += 1) {
      const rows = await db.prisma.$queryRaw<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'
          and position(${text} in query) > 0`;
      if (rows[0]!.n > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`No statement waits for a lock: ${text}`);
  };
  /** status_history and record_history share the HIS counter and are append-only too. */
  let historyBaseline = 'HIS-00000000';
  /** audit_log is append-only, so each test reads only the rows written after it started. */
  let baseline = 'AUD-000000';
  const reset = async (): Promise<void> => {
    baseline =
      (await q<{ m: string | null }>(`select max(id) as m from audit_log`))[0]!.m ?? 'AUD-000000';
    historyBaseline =
      (
        await q<{ m: string | null }>(
          `select max(id) as m from (select id from status_history union all select id from record_history) h`,
        )
      )[0]!.m ?? 'HIS-00000000';
    // Deactivated first, so restoring the names never meets the active-only unique index.
    await db.prisma.$executeRawUnsafe(
      `update users set status = 'deactivated' where id like 'USR-01%'`,
    );
    await db.prisma.$executeRawUnsafe(
      `update users set role_code = 'officer', status = 'active', execom_officer = false,
         short_name = 'Synthetic target ' || right(id, 1), email = null, row_version = 1
       where id like 'USR-01%'`,
    );
    await db.prisma.$executeRawUnsafe(`delete from sessions where user_id like 'USR-01%'`);
  };

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    for (const [n, key, val] of [
      [1, 'CFG-001', '30'],
      [2, 'CFG-002', '3'],
      [3, 'CFG-003', '10'],
    ] as const)
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + n}, ${key}, ${val}, 'integer', 'security', '2026-01-01', null)`;
    const hash = await new Argon2idHasher().hash(GOOD);
    let n = 0;
    for (const role of ROLES) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `97${String(n).padStart(4, '0')}`;
      users[role] = { id, no };
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${no}, ${'Synthetic ' + role}, ${role}, ${hash})`;
    }
    for (const [i, id] of targets.entries())
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${'98' + String(i).padStart(4, '0')}, ${'Synthetic target ' + (i + 1)}, 'officer', ${hash})`;
    const uow = new UnitOfWork(db.prisma);
    await new SeedRunner('test', (fn) => uow.run(fn)).run([
      permissionMatrixSeed(new IdService(new IdCounterRepository())),
    ]);
    // The USR counter must start after the rows inserted above.
    await db.prisma.$executeRaw`
      insert into id_counters (prefix, year, last_value) values ('USR', 0, 200)
      on conflict (prefix, year) do update set last_value = 200`;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(db.prisma)
      .overrideProvider(Clock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    base = await app.getUrl();
    for (const role of ROLES) cookies[role] = await signIn(role);
  });
  afterAll(async () => {
    await app.close();
    await db.drop();
    if (saved.env === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = saved.env;
    if (saved.web === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = saved.web;
  });
  beforeEach(reset);

  describe('create (PERM-110)', () => {
    it('creates a user, returns the temporary password once, stores only a hash, forces a change at first sign-in', async () => {
      const cap = captureAll();
      let r;
      try {
        r = await create({
          hr_employee_no: '990001',
          short_name: 'Synthetic New One',
          role_code: 'supervisor',
          reason: REASON,
        });
      } finally {
        cap.stop();
      }
      expect(r.status).toBe(201);
      expect(r.headers.get('cache-control')).toBe('no-store');
      const d = r.body.data;
      expect(d).toMatchObject({
        hr_employee_no: '990001',
        short_name: 'Synthetic New One',
        role_code: 'supervisor',
        status: 'active',
        must_change_password: true,
        row_version: 1,
      });
      expect(d.id).toMatch(/^USR-[0-9]{4}$/);
      const temp: string = d.temporary_password;
      expect(temp).toHaveLength(16);
      // never in logs, audit rows, the error log, or the stored hash
      expect(cap.text()).not.toContain(temp);
      const auditText = JSON.stringify(await q(`select * from audit_log`));
      expect(auditText).not.toContain(temp);
      expect(JSON.stringify(await q(`select * from error_log`))).not.toContain(temp);
      const row = (
        await q<{ password_hash: string; must_change_password: boolean; created_by: string }>(
          `select password_hash, must_change_password, created_by from users where id = '${d.id}'`,
        )
      )[0]!;
      expect(row.password_hash).not.toContain(temp);
      expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
      expect(row.must_change_password).toBe(true);
      expect(row.created_by).toBe(users.admin!.id);
      const a = await audits(d.id);
      expect(a).toHaveLength(1);
      expect(a[0]).toMatchObject({
        action: 'USER.CREATED',
        old_value: null,
        reason: REASON,
        user_id: users.admin!.id,
      });
      expect(Object.keys(a[0]!.new_value as object).sort()).toEqual([
        'hr_employee_no',
        'must_change_password',
        'role_code',
        'short_name',
        'status',
      ]);
      // the new user signs in with it and is forced to change it
      const s = await signInRaw('990001', temp);
      expect(s.res.status).toBe(200);
      expect(s.body.data.user.must_change_password ?? s.body.data.must_change_password).toBe(true);
    });

    it('answers VALIDATION for a store role, an unknown field and a duplicate employee number', async () => {
      const bad = await create({
        hr_employee_no: '990002',
        short_name: 'Synthetic Bad',
        role_code: 'store_head',
        password: 'x',
      });
      expect(bad.status).toBe(400);
      expect(bad.body.error.code).toBe('VALIDATION');
      const dup = await create({
        hr_employee_no: users.admin!.no,
        short_name: 'Synthetic Dup',
        role_code: 'officer',
      });
      expect(dup.status).toBe(400);
      expect(dup.body.error.code).toBe('VALIDATION');
      expect(dup.body.error.fields).toEqual([
        { path: 'hr_employee_no', code: 'DUPLICATE', message: 'Already in use.' },
      ]);
      const dupName = await create({
        hr_employee_no: '990003',
        short_name: 'Synthetic admin',
        role_code: 'officer',
      });
      expect(dupName.status).toBe(400);
      expect(dupName.body.error.code).toBe('VALIDATION');
      expect(dupName.body.error.fields).toEqual([
        { path: 'short_name', code: 'DUPLICATE', message: 'Already in use.' },
      ]);
    });

    it('two creates at once with the same short name: one succeeds, the other answers VALIDATION DUPLICATE, not 500', async () => {
      const make = (no: string) =>
        create({ hr_employee_no: no, short_name: 'Synthetic Race', role_code: 'officer' });
      const results = await Promise.all([make('990011'), make('990012'), make('990013')]);
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 400, 400]);
      for (const r of results.filter((x) => x.status === 400)) {
        expect(r.body.error.code).toBe('VALIDATION');
        expect(r.body.error.fields).toEqual([
          { path: 'short_name', code: 'DUPLICATE', message: 'Already in use.' },
        ]);
      }
    });

    it('answers VALIDATION, not a server error, for a NUL character in short_name or reason', async () => {
      const r = await create({
        hr_employee_no: '990004',
        short_name: 'Synthetic\u0000Nul',
        role_code: 'officer',
        reason: 'Joined\u0000the team.',
      });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION');
    });
  });

  describe('role change (PERM-110)', () => {
    it('changes the role: row_version plus 1 and one audit row with old, new and reason', async () => {
      const [t] = targets;
      const r = await putRole(t!, { role_code: 'manager', reason: REASON, row_version: 1 });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ id: t, role_code: 'manager', row_version: 2 });
      const a = (await audits(t!)).filter((x) => x.action === 'USER.ROLE_CHANGED');
      expect(a).toEqual([
        {
          action: 'USER.ROLE_CHANGED',
          old_value: { role_code: 'officer' },
          new_value: { role_code: 'manager' },
          reason: REASON,
          user_id: users.admin!.id,
        },
      ]);
      // ENT-024: a role change is kept as field history too
      expect(await fieldHistory(t!)).toEqual([
        {
          field: 'role_code',
          old_value: 'officer',
          new_value: 'manager',
          user_id: users.admin!.id,
        },
      ]);
    });

    it('a user cannot change their own role (BLOCKED_BY_RULE) and nothing is written', async () => {
      const r = await putRole(users.admin!.id, {
        role_code: 'officer',
        reason: REASON,
        row_version: 1,
      });
      expect(r.body.error.code).toBe('BLOCKED_BY_RULE');
      expect((await audits(users.admin!.id)).filter((x) => x.action.startsWith('USER.'))).toEqual(
        [],
      );
    });

    it('the last active Admin cannot be demoted (service level: the actor is another Admin session)', async () => {
      // Through the API the last Admin can only be the actor, so the self rule answers first; this drives the
      // guard itself with an actor who is not the target.
      const svc = app.get(UsersAdminService);
      await expect(
        svc.changeRole(
          users.admin!.id,
          { role_code: 'manager', reason: REASON, row_version: 1 },
          { userId: users.senior!.id, hrEmployeeNo: users.senior!.no },
        ),
      ).rejects.toMatchObject({ code: 'BLOCKED_BY_RULE' });
      expect((await audits(users.admin!.id)).filter((x) => x.action.startsWith('USER.'))).toEqual(
        [],
      );
    });

    it('with a second active Admin the demotion works', async () => {
      const [t] = targets;
      await db.prisma.$executeRawUnsafe(`update users set role_code = 'admin' where id = '${t!}'`);
      const r = await putRole(t!, { role_code: 'officer', reason: REASON, row_version: 1 });
      expect(r.status).toBe(200);
    });

    it('a stale row_version answers CONFLICT', async () => {
      const [t] = targets;
      const r = await putRole(t!, { role_code: 'manager', reason: REASON, row_version: 9 });
      expect(r.body.error.code).toBe('CONFLICT');
    });

    it('needs a reason of 5 to 500 characters', async () => {
      const [t] = targets;
      const r = await putRole(t!, { role_code: 'manager', reason: 'no', row_version: 1 });
      expect(r.body.error.code).toBe('VALIDATION');
    });
  });

  describe('deactivate and reactivate (PERM-115, PERM-110, WF-012)', () => {
    it('deactivation ends every session at once, keeps history and audits USER.DEACTIVATED and SESSION.ENDED_BY_ADMIN', async () => {
      const [t] = targets;
      const hash = await new Argon2idHasher().hash(GOOD);
      await db.prisma.$executeRaw`update users set password_hash = ${hash} where id = ${t!}`;
      const s1 = await signInRaw('980000', GOOD);
      const s2 = await signInRaw('980000', GOOD);
      const c1 = s1.res.headers.get('set-cookie')!.split(';')[0]!;
      const c2 = s2.res.headers.get('set-cookie')!.split(';')[0]!;
      const me = (c: string) =>
        fetch(`${base}/api/v1/auth/me`, { headers: { cookie: c } }).then((r) => r.status);
      expect(await me(c1)).toBe(200);
      const r = await putStatus(t!, { status: 'deactivated', reason: REASON, row_version: 1 });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ id: t, status: 'deactivated', row_version: 2 });
      expect([401, 403]).toContain(await me(c1));
      expect([401, 403]).toContain(await me(c2));
      const open = await q<{ n: number }>(
        `select count(*)::int as n from sessions where user_id = '${t!}' and ended_at is null`,
      );
      expect(open[0]!.n).toBe(0);
      const reasons = await q<{ ended_reason: string }>(
        `select distinct ended_reason from sessions where user_id = '${t!}'`,
      );
      expect(reasons).toEqual([{ ended_reason: 'deactivated' }]);
      const a = await audits(t!);
      expect(a.map((x) => x.action)).toEqual(['USER.DEACTIVATED', 'SESSION.ENDED_BY_ADMIN']);
      expect(a[0]).toMatchObject({
        old_value: { status: 'active' },
        new_value: { status: 'deactivated' },
        reason: REASON,
      });
      expect(a[1]!.new_value).toMatchObject({ sessions_ended: 2 });
      // WF-012: one status_history row
      expect(await statusHistory(t!)).toEqual([
        {
          from_status: 'active',
          to_status: 'deactivated',
          effective_date: '2026-12-25',
          remark: REASON,
          user_id: users.admin!.id,
        },
      ]);
      // history stays
      expect((await q(`select id from users where id = '${t!}'`)).length).toBe(1);
    });

    it('a deactivated user cannot sign in; reactivation restores the account and audits USER.REACTIVATED', async () => {
      const [t] = targets;
      await putStatus(t!, { status: 'deactivated', reason: REASON, row_version: 1 });
      const denied = await signInRaw('980000', GOOD);
      expect(denied.res.status).not.toBe(200);
      const r = await putStatus(t!, {
        status: 'active',
        reason: 'Back from leave.',
        row_version: 2,
      });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ status: 'active', row_version: 3 });
      expect((await audits(t!)).at(-1)).toMatchObject({
        action: 'USER.REACTIVATED',
        old_value: { status: 'deactivated' },
        new_value: { status: 'active' },
        reason: 'Back from leave.',
      });
      expect((await statusHistory(t!)).at(-1)).toMatchObject({
        from_status: 'deactivated',
        to_status: 'active',
        remark: 'Back from leave.',
      });
    });

    it('reactivation is refused with DUPLICATE when an active user took the short name or e-mail meanwhile', async () => {
      const [a, b] = targets;
      await db.prisma.$executeRaw`update users set email = 'taken@example.test' where id = ${a!}`;
      await putStatus(a!, { status: 'deactivated', reason: REASON, row_version: 1 });
      await db.prisma.$executeRaw`
        update users set short_name = 'Synthetic target 1', email = 'taken@example.test' where id = ${b!}`;
      const before = (await audits(a!)).length;
      const r = await putStatus(a!, { status: 'active', reason: REASON, row_version: 2 });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION');
      expect(r.body.error.fields).toEqual([
        { path: 'short_name', code: 'DUPLICATE', message: 'Already in use.' },
        { path: 'email', code: 'DUPLICATE', message: 'Already in use.' },
      ]);
      expect(await q(`select status, row_version from users where id = '${a!}'`)).toEqual([
        { status: 'deactivated', row_version: 2 },
      ]);
      expect((await audits(a!)).length).toBe(before);
    });

    it.each([
      ['short_name', 'Synthetic race name'],
      ['email', 'race@example.test'],
    ] as const)(
      'reactivation that loses a race for the %s answers VALIDATION DUPLICATE, not 500',
      async (column, value) => {
        const [a, b] = targets;
        await db.prisma.$executeRawUnsafe(
          `update users set status = 'deactivated', ${column} = '${value}' where id = '${a!}'`,
        );
        const before = (await audits(a!)).length;
        let answer: ReturnType<typeof putStatus> | undefined;
        // The other user takes the value in an open transaction: the check of the service cannot see it yet,
        // so the reactivation passes the check and waits on the unique index until this commits.
        await db.prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`update users set ${column} = '${value}' where id = '${b!}'`);
          answer = putStatus(a!, { status: 'active', reason: REASON, row_version: 1 });
          await waitForBlocked('update users set status');
        });
        const r = await answer!;
        expect(r.status).toBe(400);
        expect(r.body.error.code).toBe('VALIDATION');
        expect(r.body.error.fields).toEqual([
          { path: column, code: 'DUPLICATE', message: 'Already in use.' },
        ]);
        expect(await q(`select status, row_version from users where id = '${a!}'`)).toEqual([
          { status: 'deactivated', row_version: 1 },
        ]);
        expect((await audits(a!)).length).toBe(before);
      },
    );

    it.each([
      ['role change', 'role', { role_code: 'manager' }],
      ['status change', 'status', { status: 'deactivated' }],
      ['EXECom flag change', 'execom-flag', { execom_officer: true }],
    ])(
      'lock order: a %s waits for the guarded users before it locks its target',
      async (_name, route, change) => {
        // The target has the lower id, so a lock on the target first would be held here.
        const [target, , holder] = targets;
        await db.prisma.$executeRaw`update users set execom_officer = true where id = ${holder!}`;
        let answer: ReturnType<typeof call> | undefined;
        await db.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`select id from users where id = ${holder!} for update`;
          answer = call('PUT', `/api/v1/admin/users/${target!}/${route}`, {
            ...change,
            reason: REASON,
            row_version: 1,
          });
          await waitForBlocked('order by id for update');
          // Fails with "could not obtain lock" when the waiting change already holds its target.
          expect(
            await tx.$queryRaw`select id from users where id = ${target!} for update nowait`,
          ).toEqual([{ id: target }]);
        });
        expect((await answer!).status).toBe(200);
      },
    );

    it('RULE-010: a deactivation and a flag change at once cannot remove both EXECom holders or deadlock', async () => {
      const [a, b] = targets;
      await db.prisma
        .$executeRaw`update users set execom_officer = true where id in (${a!}, ${b!})`;
      const rs = await Promise.all([
        putStatus(b!, { status: 'deactivated', reason: REASON, row_version: 1 }),
        call('PUT', `/api/v1/admin/users/${a!}/execom-flag`, {
          execom_officer: false,
          reason: REASON,
          row_version: 1,
        }),
      ]);
      expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(rs.find((r) => r.status === 409)!.body.error.code).toBe('BLOCKED_BY_RULE');
    });

    it('RULE-010: the last active EXECom holder cannot be deactivated; with a second active holder it works', async () => {
      const [a, b] = targets;
      const flag = (id: string) =>
        db.prisma.$executeRaw`update users set execom_officer = true where id = ${id}`;
      await flag(a!);
      // a deactivated holder does not count
      await flag(b!);
      await db.prisma.$executeRaw`update users set status = 'deactivated' where id = ${b!}`;
      const off = { status: 'deactivated', reason: REASON, row_version: 1 };
      const r = await putStatus(a!, off);
      expect(r.status).toBe(409);
      expect(r.body.error).toMatchObject({
        code: 'BLOCKED_BY_RULE',
        rule_id: matrixAdminRules.RULE_LAST_HOLDER,
      });
      expect(await q(`select status, row_version from users where id = '${a!}'`)).toEqual([
        { status: 'active', row_version: 1 },
      ]);
      expect(await audits(a!)).toEqual([]);
      await db.prisma.$executeRaw`update users set status = 'active' where id = ${b!}`;
      expect((await putStatus(a!, off)).status).toBe(200);
    });

    it('two deactivations at once cannot remove both EXECom holders', async () => {
      const [a, b] = targets;
      await db.prisma
        .$executeRaw`update users set execom_officer = true where id in (${a!}, ${b!})`;
      const off = { status: 'deactivated', reason: REASON, row_version: 1 };
      const rs = await Promise.all([putStatus(a!, off), putStatus(b!, off)]);
      expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    });

    it('audit row rolls back with a failed change', async () => {
      const [t] = targets;
      await db.prisma.$executeRaw`
        insert into sessions (token_hash, user_id) values (${Buffer.alloc(32, 7)}, ${t!})`;
      // The last write of the deactivation fails after the change, its audit row and its history are written.
      const writer = app.get(AuditWriter);
      const real = writer.write.bind(writer);
      const written: string[] = [];
      const spy = jest.spyOn(writer, 'write').mockImplementation(async (tx, entry) => {
        if (entry.action === 'SESSION.ENDED_BY_ADMIN') throw new Error('synthetic failure');
        await real(tx, entry);
        written.push(entry.action);
      });
      let r;
      try {
        r = await putStatus(t!, { status: 'deactivated', reason: REASON, row_version: 1 });
      } finally {
        spy.mockRestore();
      }
      expect(r.status).toBe(500);
      expect(written).toEqual(['USER.DEACTIVATED']);
      expect(await audits(t!)).toEqual([]);
      expect(await statusHistory(t!)).toEqual([]);
      expect(await q(`select status, row_version from users where id = '${t!}'`)).toEqual([
        { status: 'active', row_version: 1 },
      ]);
      expect(await q(`select ended_at from sessions where user_id = '${t!}'`)).toEqual([
        { ended_at: null },
      ]);
    });

    it('a user cannot deactivate themselves; the last active Admin cannot be deactivated', async () => {
      const self = await putStatus(users.admin!.id, {
        status: 'deactivated',
        reason: REASON,
        row_version: 1,
      });
      expect(self.body.error.code).toBe('BLOCKED_BY_RULE');
      const svc = app.get(UsersAdminService);
      await expect(
        svc.setStatus(
          users.admin!.id,
          { status: 'deactivated', reason: REASON, row_version: 1 },
          { userId: users.senior!.id, hrEmployeeNo: users.senior!.no },
        ),
      ).rejects.toMatchObject({ code: 'BLOCKED_BY_RULE' });
      const row = (
        await q<{ status: string }>(`select status from users where id = '${users.admin!.id}'`)
      )[0]!;
      expect(row.status).toBe('active');
    });

    it('a stale row_version answers CONFLICT', async () => {
      const [t] = targets;
      const r = await putStatus(t!, { status: 'deactivated', reason: REASON, row_version: 7 });
      expect(r.body.error.code).toBe('CONFLICT');
    });
  });

  describe('permission', () => {
    it.each(NOT_ADMIN)('%s gets FORBIDDEN on every route', async (role) => {
      const [t] = targets;
      const rs = [
        await create({ hr_employee_no: '990009', short_name: 'X', role_code: 'officer' }, role),
        await putRole(t!, { role_code: 'manager', reason: REASON, row_version: 1 }, role),
        await putStatus(t!, { status: 'deactivated', reason: REASON, row_version: 1 }, role),
      ];
      for (const r of rs) {
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe('FORBIDDEN');
      }
      expect(await audits(t!)).toEqual([]);
    });

    it('PERM-115 is needed to deactivate even when PERM-110 is held, and reactivation does not need it', async () => {
      const [t] = targets;
      const service = app.get(PermissionService);
      const real = service.check.bind(service);
      const spy = jest
        .spyOn(service, 'check')
        .mockImplementation(async (role, perm) =>
          perm === 'PERM-115' ? { allowed: false } : real(role, perm),
        );
      try {
        const r = await putStatus(t!, { status: 'deactivated', reason: REASON, row_version: 1 });
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe('FORBIDDEN');
        expect(await audits(t!)).toEqual([]);
        expect(
          await q(
            `select record_id from audit_log where action = 'PERMISSION.DENIED' and id > '${baseline}'`,
          ),
        ).toEqual([{ record_id: 'PERM-115' }]);
        // PERM-110 alone still changes a role and reactivates.
        await db.prisma.$executeRaw`update users set status = 'deactivated' where id = ${t!}`;
        const back = await putStatus(t!, { status: 'active', reason: REASON, row_version: 1 });
        expect(back.status).toBe(200);
      } finally {
        spy.mockRestore();
      }
    });

    it('no session answers AUTH_REQUIRED', async () => {
      const r = await create(
        { hr_employee_no: '990009', short_name: 'X', role_code: 'officer' },
        null,
      );
      expect(r.body.error.code).toBe('AUTH_REQUIRED');
    });
  });
});
