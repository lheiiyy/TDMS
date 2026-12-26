import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { configureApp } from '../observability/configure-app.js';
import { DeactivationHookRegistry } from '../queue/deactivation-hook.registry.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const WHO = ['officer', 'supervisor', 'manager', 'senior', 'admin', 'admin2'] as const;
type Who = (typeof WHO)[number];
const ROLE: Record<Who, string> = {
  officer: 'officer',
  supervisor: 'supervisor',
  manager: 'manager',
  senior: 'senior',
  admin: 'admin',
  admin2: 'admin',
};
const person = (n: number) => ({
  first_name: 'Test',
  last_name: `Person ${String(n).padStart(3, '0')}`,
  mobile: `0900000${String(n).padStart(4, '0')}`,
});

// FS-36 (T2 to T5): WF-008 employee and WF-012 user deactivation request, withdraw and approval. Synthetic data only.
describe('Deactivation approval (integration, real PostgreSQL; FS-36)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users = {} as Record<Who, { id: string; no: string }>;
  const cookies = {} as Record<Who, string>;
  const openItems: { ids: string[]; fail: boolean } = { ids: [], fail: false };
  let seq = 0;
  let hash = '';
  let extra = 0;

  async function call(method: string, path: string, body?: unknown, as?: Who) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (method !== 'GET') headers['x-tdms-csrf'] = '1';
    if (as) headers.cookie = cookies[as];
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  }
  const signIn = async (who: Who): Promise<string> => {
    const res = await fetch(`${base}/api/v1/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
      body: JSON.stringify({ hr_employee_no: users[who].no, password: GOOD }),
    });
    return res.headers.get('set-cookie')!.split(';')[0]!;
  };
  const q = <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
  const count = async (sql: string): Promise<number> =>
    (await q<{ n: number }>(`select count(*)::int as n from ${sql}`))[0]!.n;
  /** A synthetic employee with its own person; returns the employee id. */
  const hire = async (hr: string): Promise<string> => {
    seq += 1;
    const p = await call('POST', '/api/v1/persons', person(seq), 'admin');
    const e = await call(
      'POST',
      '/api/v1/employees',
      {
        person_id: p.body.data.id,
        hr_employee_no: hr,
        location_id: 'LOC-0001',
        position_id: 'POS-0001',
        date_hired: '2026-01-05',
      },
      'admin',
    );
    expect(e.status).toBe(201);
    return e.body.data.id as string;
  };
  const request = (employeeId: string, as: Who = 'admin', reason = 'Resigned (test).') =>
    call(
      'POST',
      '/api/v1/deactivations',
      { subject_type: 'employee', subject_id: employeeId, reason },
      as,
    );
  const decide = (id: string, rv: number, decision: string, as: Who, remark?: string) =>
    call('POST', `/api/v1/approvals/${id}/decision`, { row_version: rv, decision, remark }, as);
  const statusOf = async (id: string) =>
    (await q<{ status: string }>(`select status from employees where id = '${id}'`))[0]!.status;

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    for (const [n, key, val] of [
      [1, 'CFG-001', '30'],
      [2, 'CFG-002', '3'],
      [3, 'CFG-003', '10'],
      [4, 'CFG-105', '30'],
    ] as const)
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + n}, ${key}, ${val}, 'integer', 'security', '2026-01-01', null)`;
    hash = await new Argon2idHasher().hash(GOOD);
    let n = 0;
    for (const who of WHO) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `96${String(n).padStart(4, '0')}`;
      users[who] = { id, no };
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${no}, ${'Synthetic ' + who}, ${ROLE[who]}, ${hash})`;
    }
    await db.prisma.$executeRawUnsafe(
      `insert into brands (id, code, name) values ('BRD-0001', 'TST', 'Test Brand')`,
    );
    await db.prisma.$executeRawUnsafe(
      `insert into locations (id, location_type, name, brand_id) values ('LOC-0001', 'Store', 'Test Store 1', 'BRD-0001')`,
    );
    await db.prisma.$executeRawUnsafe(
      `insert into positions (id, name, level, requires_ho_techval) values ('POS-0001', 'Test Position 1', 'staff', false)`,
    );
    const uow = new UnitOfWork(db.prisma);
    await new SeedRunner('test', (fn) => uow.run(fn)).run([
      permissionMatrixSeed(new IdService(new IdCounterRepository())),
    ]);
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
    // A test queue hook: names the open items of a person, or fails on demand (rollback test).
    app.get(DeactivationHookRegistry).register({
      sourceType: 'fs36_test_items',
      findOpenItems: async () => {
        if (openItems.fail) throw new Error('forced failure');
        return openItems.ids;
      },
    });
    for (const who of WHO) cookies[who] = await signIn(who);
  });
  afterAll(async () => {
    await app.close();
    await db.drop();
    if (saved.env === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = saved.env;
    if (saved.web === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = saved.web;
  });

  describe('request', () => {
    it('creates one pending EMPLOYEE_DEACTIVATION request with its audit row and leaves the employee active', async () => {
      const emp = await hire('TEST-0001');
      const r = await request(emp);
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({
        kind: 'EMPLOYEE_DEACTIVATION',
        subject_type: 'employees',
        subject_id: emp,
        status: 'pending',
        requested_by: users.admin.id,
      });
      expect(await statusOf(emp)).toBe('active');
      const audit = await q<{ action: string }>(
        `select action from audit_log where record_id = '${r.body.data.id}'`,
      );
      expect(audit.map((a) => a.action)).toEqual(['APPROVAL.CREATED']);
    });

    it('answers CONFLICT for a second pending request on the same employee', async () => {
      const emp = await hire('TEST-0002');
      expect((await request(emp)).status).toBe(201);
      expect((await request(emp, 'admin2')).status).toBe(409);
      expect(await count(`approval_requests where subject_id = '${emp}'`)).toBe(1);
    });

    it('refuses an unknown employee, a bad body and a deactivated employee', async () => {
      expect((await request('EMP-999999')).status).toBe(400);
      expect(
        (
          await call(
            'POST',
            '/api/v1/deactivations',
            { subject_type: 'user', subject_id: 'EMP-0001', reason: 'x' },
            'admin',
          )
        ).status,
      ).toBe(400);
      expect(
        (await call('POST', '/api/v1/deactivations', { subject_type: 'employee' }, 'admin')).status,
      ).toBe(400);
      const emp = await hire('TEST-0003');
      await call(
        'POST',
        `/api/v1/employees/${emp}/deactivate`,
        { row_version: 1, reason: 'Direct (test).' },
        'admin',
      );
      expect((await request(emp)).status).toBe(400);
    });

    it("refuses a request for the requester's own employee record", async () => {
      const emp = await hire(users.admin.no);
      const r = await request(emp);
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('BLOCKED_BY_RULE');
      expect(await statusOf(emp)).toBe('active');
    });

    it('allows only Admin: Officer, Supervisor, Manager, Senior and no session are refused', async () => {
      const emp = await hire('TEST-0004');
      for (const who of ['officer', 'supervisor', 'manager', 'senior'] as const)
        expect((await request(emp, who)).status).toBe(403);
      expect(
        (
          await call('POST', '/api/v1/deactivations', {
            subject_type: 'employee',
            subject_id: emp,
            reason: 'x',
          })
        ).status,
      ).toBe(401);
      expect(await count(`approval_requests where subject_id = '${emp}'`)).toBe(0);
    });
  });

  describe('withdraw', () => {
    it('lets only the requester withdraw a pending request, once', async () => {
      const emp = await hire('TEST-0010');
      const a = (await request(emp)).body.data;
      const other = await call(
        'POST',
        `/api/v1/deactivations/${a.id}/withdraw`,
        { reason: 'Changed mind (test).' },
        'admin2',
      );
      expect(other.status).toBe(403);
      const ok = await call(
        'POST',
        `/api/v1/deactivations/${a.id}/withdraw`,
        { reason: 'Changed mind (test).' },
        'admin',
      );
      expect(ok.status).toBe(200);
      expect(ok.body.data.status).toBe('withdrawn');
      expect(await statusOf(emp)).toBe('active');
      const again = await call(
        'POST',
        `/api/v1/deactivations/${a.id}/withdraw`,
        { reason: 'Again (test).' },
        'admin',
      );
      expect(again.status).toBe(409);
      const audit = await q<{ action: string }>(
        `select action from audit_log where record_id = '${emp}' and action like 'EMPLOYEE.DEACTIVATION%'`,
      );
      expect(audit.map((x) => x.action)).toEqual(['EMPLOYEE.DEACTIVATION_WITHDRAWN']);
      // A new request is possible after the withdrawal.
      expect((await request(emp)).status).toBe(201);
    });

    it('answers NOT_FOUND for an unknown approval, FORBIDDEN for another user, and refuses a missing reason', async () => {
      expect(
        (await call('POST', '/api/v1/deactivations/APR-999999/withdraw', { reason: 'x' }, 'admin'))
          .status,
      ).toBe(404);
      const emp = await hire('TEST-0011');
      const a = (await request(emp)).body.data;
      expect(
        (await call('POST', `/api/v1/deactivations/${a.id}/withdraw`, {}, 'admin')).status,
      ).toBe(400);
      expect(
        (await call('POST', `/api/v1/deactivations/${a.id}/withdraw`, { reason: 'x' }, 'officer'))
          .status,
      ).toBe(403);
    });
  });

  describe('decision', () => {
    it('approve by a different Admin deactivates the employee, writes history and audit, and queues open items', async () => {
      const emp = await hire('TEST-0020');
      const person = (
        await q<{ person_id: string }>(`select person_id from employees where id = '${emp}'`)
      )[0]!.person_id;
      openItems.ids = ['SRC-0001', 'SRC-0002'];
      const a = (await request(emp)).body.data;
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      openItems.ids = [];
      expect(d.status).toBe(200);
      expect(d.body.data.status).toBe('approved');
      expect(await statusOf(emp)).toBe('deactivated');
      const hist = await q<{ from_status: string; to_status: string }>(
        `select from_status, to_status from status_history where entity = 'employees' and record_id = '${emp}' order by id`,
      );
      expect(hist).toEqual([{ from_status: 'active', to_status: 'deactivated' }]);
      expect(
        await count(
          `record_history where entity = 'employees' and record_id = '${emp}' and field = 'status'`,
        ),
      ).toBe(1);
      const audit = await q<{ action: string; new_value: unknown; user_id: string }>(
        `select action, new_value, user_id from audit_log where record_id = '${emp}' and action = 'EMPLOYEE.DEACTIVATED'`,
      );
      expect(audit).toHaveLength(1);
      expect(audit[0]!.user_id).toBe(users.admin2.id);
      expect(JSON.stringify(audit[0]!.new_value)).not.toContain('TEST-0020');
      const queued = await q<{ source_id: string; previous_owner: string; reason: string }>(
        `select source_id, previous_owner, reason from reassignment_queue where previous_owner = '${person}' order by source_id`,
      );
      expect(queued.map((x) => x.source_id)).toEqual(['SRC-0001', 'SRC-0002']);
      expect(queued[0]!.reason).toBeTruthy();
    });

    it('refuses approval by the Admin whose own employee record is the subject', async () => {
      const emp = await hire(users.admin2.no);
      const a = (await request(emp, 'admin')).body.data;
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      expect(d.status).toBe(403);
      expect(await statusOf(emp)).toBe('active');
    });

    it('refuses approval by the requester (rule 9) and without a reason, and leaves the request pending', async () => {
      const emp = await hire('TEST-0021');
      const a = (await request(emp)).body.data;
      expect((await decide(a.id, a.row_version, 'approved', 'admin', 'Self (test).')).status).toBe(
        403,
      );
      expect((await decide(a.id, a.row_version, 'approved', 'admin2')).status).toBe(400);
      for (const who of ['officer', 'supervisor', 'manager', 'senior'] as const)
        expect(
          (await decide(a.id, a.row_version, 'approved', who, 'x')).status,
        ).toBeGreaterThanOrEqual(403);
      expect(await statusOf(emp)).toBe('active');
      expect(
        (
          await q<{ status: string }>(`select status from approval_requests where id = '${a.id}'`)
        )[0]!.status,
      ).toBe('pending');
    });

    it('reject leaves the employee active and writes only the rejection audit row', async () => {
      const emp = await hire('TEST-0022');
      const a = (await request(emp)).body.data;
      const d = await decide(a.id, a.row_version, 'rejected', 'admin2', 'Not now (test).');
      expect(d.body.data.status).toBe('rejected');
      expect(await statusOf(emp)).toBe('active');
      expect(
        await count(`status_history where entity = 'employees' and record_id = '${emp}'`),
      ).toBe(0);
      const audit = await q<{ action: string }>(
        `select action from audit_log where record_id = '${emp}' and action like 'EMPLOYEE.%'`,
      );
      expect(
        audit.map((x) => x.action).filter((x) => x.startsWith('EMPLOYEE.DEACTIVATION')),
      ).toEqual(['EMPLOYEE.DEACTIVATION_REJECTED']);
    });

    it('rolls the whole decision back when the queue step fails', async () => {
      const emp = await hire('TEST-0023');
      const a = (await request(emp)).body.data;
      openItems.fail = true;
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      openItems.fail = false;
      expect(d.status).toBeGreaterThanOrEqual(500);
      expect(await statusOf(emp)).toBe('active');
      expect(
        (
          await q<{ status: string }>(`select status from approval_requests where id = '${a.id}'`)
        )[0]!.status,
      ).toBe('pending');
      expect(
        await count(`status_history where entity = 'employees' and record_id = '${emp}'`),
      ).toBe(0);
      expect(
        await count(`audit_log where record_id = '${emp}' and action = 'EMPLOYEE.DEACTIVATED'`),
      ).toBe(0);
      // The request can be decided once the failure is gone.
      expect(
        (await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).')).status,
      ).toBe(200);
      expect(await statusOf(emp)).toBe('deactivated');
    });

    it('answers CONFLICT and rolls back when the employee was deactivated directly after the request', async () => {
      const emp = await hire('TEST-0024');
      const a = (await request(emp)).body.data;
      await call(
        'POST',
        `/api/v1/employees/${emp}/deactivate`,
        { row_version: 1, reason: 'Direct (test).' },
        'admin',
      );
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      expect(d.status).toBe(409);
      expect(
        (
          await q<{ status: string }>(`select status from approval_requests where id = '${a.id}'`)
        )[0]!.status,
      ).toBe('pending');
    });
  });
  // ---- WF-012: the user path (FS-36 PR 2) ----
  /** An extra synthetic user (optionally linked to a person); returns its id and HR number. */
  const makeUser = async (role: string, opts: { no?: string; person?: string } = {}) => {
    extra += 1;
    const id = `USR-${String(100 + extra).padStart(4, '0')}`;
    const no = opts.no ?? `97${String(extra).padStart(4, '0')}`;
    await db.prisma.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash, person_id)
      values (${id}, ${no}, ${'Synthetic extra ' + extra}, ${role}, ${hash}, ${opts.person ?? null})`;
    return { id, no };
  };
  const cookieOf = async (no: string): Promise<string> => {
    const res = await fetch(`${base}/api/v1/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
      body: JSON.stringify({ hr_employee_no: no, password: GOOD }),
    });
    return res.headers.get('set-cookie')!.split(';')[0]!;
  };
  const meStatus = async (cookie: string): Promise<number> =>
    (await fetch(`${base}/api/v1/auth/me`, { headers: { cookie } })).status;
  const requestUser = (userId: string, as: Who = 'admin', reason = 'Left the group (test).') =>
    call('POST', '/api/v1/deactivations', { subject_type: 'user', subject_id: userId, reason }, as);
  const userStatus = async (id: string) =>
    (await q<{ status: string }>(`select status from users where id = '${id}'`))[0]!.status;
  const approvalStatus = async (id: string) =>
    (await q<{ status: string }>(`select status from approval_requests where id = '${id}'`))[0]!
      .status;
  const personOfEmployee = async (emp: string) =>
    (await q<{ person_id: string }>(`select person_id from employees where id = '${emp}'`))[0]!
      .person_id;
  const delegate = (by: Who, toId: string, start: string, end: string) =>
    call(
      'POST',
      '/api/v1/delegations',
      { to_user_id: toId, start_date: start, end_date: end, reason: 'Leave cover (test)' },
      by,
    );

  describe('user path (WF-012)', () => {
    it('creates one pending request for a user, refuses self, unknown, deactivated and a duplicate', async () => {
      const u = await makeUser('officer');
      const r = await requestUser(u.id);
      expect(r.status).toBe(201);
      expect(r.body.data.subject_type).toBe('users');
      expect(r.body.data.kind).toBe('EMPLOYEE_DEACTIVATION');
      expect(await userStatus(u.id)).toBe('active');
      expect(
        await count(
          `audit_log where record_id = '${r.body.data.id}' and action = 'APPROVAL.CREATED'`,
        ),
      ).toBe(1);
      expect((await requestUser(u.id)).status).toBe(409);
      expect((await requestUser(users.admin.id, 'admin')).body.error.code).toBe('BLOCKED_BY_RULE');
      expect((await requestUser('USR-9998')).status).toBe(400);
      const gone = await makeUser('officer');
      await db.prisma.$executeRawUnsafe(
        `update users set status = 'deactivated' where id = '${gone.id}'`,
      );
      expect((await requestUser(gone.id)).status).toBe(400);
      expect(
        (
          await call(
            'POST',
            '/api/v1/deactivations',
            { subject_type: 'employee', subject_id: u.id, reason: 'x' },
            'admin',
          )
        ).status,
      ).toBe(400);
      expect((await requestUser(u.id, 'officer')).status).toBe(403);
    });

    it('refuses a request for the requester own person through another user record', async () => {
      const emp = await hire('TEST-0040');
      const p = await personOfEmployee(emp);
      const twin = await makeUser('admin', { person: p });
      const twinCookie = await cookieOf(twin.no);
      const res = await fetch(`${base}/api/v1/deactivations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1', cookie: twinCookie },
        body: JSON.stringify({ subject_type: 'employee', subject_id: emp, reason: 'x' }),
      });
      expect(res.status).toBe(409);
    });

    it('approve ends sessions and delegations, writes history and audit, and queues the person items', async () => {
      const emp = await hire('TEST-0041');
      const p = await personOfEmployee(emp);
      const u = await makeUser('supervisor', { person: p });
      const cookie = await cookieOf(u.no);
      expect(await meStatus(cookie)).toBe(200);
      // A scheduled (approved) and a pending delegation of the user as delegator.
      const sched = await delegate('supervisor', users.officer.id, '2026-12-21', '2026-12-30');
      expect(sched.status).toBe(201);
      await db.prisma.$executeRawUnsafe(
        `update delegations set from_user_id = '${u.id}' where id = '${sched.body.data.id}'`,
      );
      const pend = await delegate('senior', users.officer.id, '2027-02-01', '2027-02-05');
      expect(pend.status).toBe(201);
      await db.prisma.$executeRawUnsafe(
        `update delegations set to_user_id = '${u.id}' where id = '${pend.body.data.id}'`,
      );
      openItems.ids = ['SRC-0301'];
      const a = (await requestUser(u.id)).body.data;
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      openItems.ids = [];
      expect(d.status).toBe(200);
      expect(await userStatus(u.id)).toBe('deactivated');
      expect(await meStatus(cookie)).toBe(401);
      expect(await count(`sessions where user_id = '${u.id}' and ended_at is null`)).toBe(0);
      expect(
        (
          await q<{ from_status: string; to_status: string }>(
            `select from_status, to_status from status_history where entity = 'users' and record_id = '${u.id}'`,
          )
        )[0],
      ).toEqual({ from_status: 'active', to_status: 'deactivated' });
      for (const action of ['USER.DEACTIVATED', 'SESSION.ENDED_BY_ADMIN'])
        expect(await count(`audit_log where record_id = '${u.id}' and action = '${action}'`)).toBe(
          1,
        );
      const ended = await q<{ status: string }>(
        `select status from delegations where id in ('${sched.body.data.id}', '${pend.body.data.id}')`,
      );
      expect(ended.map((x) => x.status)).toEqual(['cancelled', 'cancelled']);
      expect(
        await count(
          `audit_log where action = 'DELEGATION.ENDED' and record_id in ('${sched.body.data.id}', '${pend.body.data.id}')`,
        ),
      ).toBe(2);
      expect(await approvalStatus(pend.body.data.approval_id)).toBe('withdrawn');
      expect(
        (
          await q<{ source_id: string }>(
            `select source_id from reassignment_queue where previous_owner = '${p}'`,
          )
        ).map((x) => x.source_id),
      ).toEqual(['SRC-0301']);
      expect(
        JSON.stringify(await q(`select new_value from audit_log where record_id = '${u.id}'`)),
      ).not.toContain(u.no);
    });

    it('refuses approval by the subject user, and by a user of the same person', async () => {
      const a1 = (await requestUser(users.admin2.id, 'admin')).body.data;
      expect(
        (await decide(a1.id, a1.row_version, 'approved', 'admin2', 'Self (test).')).status,
      ).toBe(403);
      expect(await userStatus(users.admin2.id)).toBe('active');
      const emp = await hire('TEST-0042');
      const p = await personOfEmployee(emp);
      const u = await makeUser('officer', { person: p });
      const twin = await makeUser('admin', { person: p });
      const twinCookie = await cookieOf(twin.no);
      const a2 = (await requestUser(u.id)).body.data;
      const res = await fetch(`${base}/api/v1/approvals/${a2.id}/decision`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1', cookie: twinCookie },
        body: JSON.stringify({ row_version: a2.row_version, decision: 'approved', remark: 'x' }),
      });
      expect(res.status).toBe(403);
      expect(await userStatus(u.id)).toBe('active');
    });

    it('reject and withdraw write only their own audit row and leave the user active', async () => {
      const u = await makeUser('officer');
      const a = (await requestUser(u.id)).body.data;
      expect((await decide(a.id, a.row_version, 'rejected', 'admin2', 'No (test).')).status).toBe(
        200,
      );
      const w = (await requestUser(u.id)).body.data;
      const out = await call(
        'POST',
        `/api/v1/deactivations/${w.id}/withdraw`,
        { reason: 'Changed mind (test).' },
        'admin',
      );
      expect(out.status).toBe(200);
      const actions = (
        await q<{ action: string }>(
          `select action from audit_log where record_id = '${u.id}' and action like 'USER.%'`,
        )
      ).map((x) => x.action);
      expect(actions.sort()).toEqual(['USER.DEACTIVATION_REJECTED', 'USER.DEACTIVATION_WITHDRAWN']);
      expect(await userStatus(u.id)).toBe('active');
      expect(await count(`status_history where entity = 'users' and record_id = '${u.id}'`)).toBe(
        0,
      );
    });

    it('answers BLOCKED_BY_RULE and rolls back when the user is the last EXECom officer', async () => {
      const u = await makeUser('officer');
      await db.prisma.$executeRawUnsafe(
        `update users set execom_officer = true where id = '${u.id}'`,
      );
      const cookie = await cookieOf(u.no);
      const a = (await requestUser(u.id)).body.data;
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      expect(d.status).toBe(409);
      expect(d.body.error.code).toBe('BLOCKED_BY_RULE');
      expect(await userStatus(u.id)).toBe('active');
      expect(await meStatus(cookie)).toBe(200);
      expect(await approvalStatus(a.id)).toBe('pending');
      await db.prisma.$executeRawUnsafe(
        `update users set execom_officer = false where id = '${u.id}'`,
      );
    });

    it('rolls everything back when the queue step fails, then succeeds once it works', async () => {
      const emp = await hire('TEST-0043');
      const p = await personOfEmployee(emp);
      const u = await makeUser('supervisor', { person: p });
      const cookie = await cookieOf(u.no);
      const sched = await delegate('supervisor', users.officer.id, '2026-12-21', '2026-12-30');
      await db.prisma.$executeRawUnsafe(
        `update delegations set from_user_id = '${u.id}' where id = '${sched.body.data.id}'`,
      );
      const a = (await requestUser(u.id)).body.data;
      openItems.fail = true;
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      openItems.fail = false;
      expect(d.status).toBeGreaterThanOrEqual(500);
      expect(await userStatus(u.id)).toBe('active');
      expect(await meStatus(cookie)).toBe(200);
      expect(
        (
          await q<{ status: string }>(
            `select status from delegations where id = '${sched.body.data.id}'`,
          )
        )[0]!.status,
      ).toBe('requested');
      expect(
        await count(`audit_log where record_id = '${u.id}' and action = 'USER.DEACTIVATED'`),
      ).toBe(0);
      expect(
        (await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).')).status,
      ).toBe(200);
      expect(await userStatus(u.id)).toBe('deactivated');
    });
  });

  describe('linked user of an approved employee deactivation (L6)', () => {
    it('deactivates the linked active user with sessions and delegations ended, in one transaction', async () => {
      const emp = await hire('TEST-0050');
      const p = await personOfEmployee(emp);
      const u = await makeUser('supervisor', { person: p });
      const cookie = await cookieOf(u.no);
      const sched = await delegate('supervisor', users.officer.id, '2026-12-21', '2026-12-30');
      await db.prisma.$executeRawUnsafe(
        `update delegations set from_user_id = '${u.id}' where id = '${sched.body.data.id}'`,
      );
      const a = (await request(emp)).body.data;
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      expect(d.status).toBe(200);
      expect(await statusOf(emp)).toBe('deactivated');
      expect(await userStatus(u.id)).toBe('deactivated');
      expect(await meStatus(cookie)).toBe(401);
      expect(
        (
          await q<{ status: string }>(
            `select status from delegations where id = '${sched.body.data.id}'`,
          )
        )[0]!.status,
      ).toBe('cancelled');
      expect(
        await count(`audit_log where record_id = '${u.id}' and action = 'USER.DEACTIVATED'`),
      ).toBe(1);
    });

    it('leaves an already deactivated linked user alone, and employees without a user work as before', async () => {
      const emp = await hire('TEST-0051');
      const p = await personOfEmployee(emp);
      const u = await makeUser('officer', { person: p });
      await db.prisma.$executeRawUnsafe(
        `update users set status = 'deactivated' where id = '${u.id}'`,
      );
      const a = (await request(emp)).body.data;
      expect(
        (await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).')).status,
      ).toBe(200);
      expect(
        await count(`audit_log where record_id = '${u.id}' and action = 'USER.DEACTIVATED'`),
      ).toBe(0);
    });

    it('rolls the employee back when the linked user is the last EXECom officer', async () => {
      const emp = await hire('TEST-0052');
      const p = await personOfEmployee(emp);
      const u = await makeUser('officer', { person: p });
      await db.prisma.$executeRawUnsafe(
        `update users set execom_officer = true where id = '${u.id}'`,
      );
      const a = (await request(emp)).body.data;
      const d = await decide(a.id, a.row_version, 'approved', 'admin2', 'Approved (test).');
      expect(d.status).toBe(409);
      expect(await statusOf(emp)).toBe('active');
      expect(await userStatus(u.id)).toBe('active');
      expect(await approvalStatus(a.id)).toBe('pending');
      await db.prisma.$executeRawUnsafe(
        `update users set execom_officer = false where id = '${u.id}'`,
      );
    });
  });

  describe('log safety (no HR number, person value or mobile number in logs, errors or audit rows)', () => {
    const HR = 'ZQDEACT-9';
    const FIRST = 'Zqdeactfirst';
    const LAST = 'Zqdeactlast';
    const MOBILE = '09000099003';
    const REASON = 'ZQDEACTREASON';
    const SEEDS = [HR, FIRST, LAST, MOBILE];

    it('every deactivation route, success and failure, keeps these values out of logs, error bodies and audit rows', async () => {
      const out = process.stdout.write.bind(process.stdout);
      const err = process.stderr.write.bind(process.stderr);
      let logs = '';
      const grab = ((chunk: string | Uint8Array): boolean => {
        logs += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
        return true;
      }) as typeof process.stdout.write;
      const errorBodies: string[] = [];
      const note = <T extends { status: number; body: unknown }>(expected: number, r: T): T => {
        expect(r.status).toBe(expected);
        if (r.status >= 400) errorBodies.push(JSON.stringify(r.body));
        return r;
      };
      process.stdout.write = grab;
      process.stderr.write = grab;
      let emp = '';
      let u = { id: '', no: '' };
      try {
        const p = note(
          201,
          await call(
            'POST',
            '/api/v1/persons',
            { first_name: FIRST, last_name: LAST, mobile: MOBILE },
            'admin',
          ),
        );
        const e = note(
          201,
          await call(
            'POST',
            '/api/v1/employees',
            {
              person_id: p.body.data.id,
              hr_employee_no: HR,
              location_id: 'LOC-0001',
              position_id: 'POS-0001',
              date_hired: '2026-01-05',
            },
            'admin',
          ),
        );
        emp = e.body.data.id as string;
        u = await makeUser('officer', { person: p.body.data.id });
        // failures: unknown subject, bad body, self, denied, no session, duplicate
        note(400, await request('EMP-999999', 'admin', REASON));
        note(400, await requestUser('USR-9998', 'admin', REASON));
        note(400, await call('POST', '/api/v1/deactivations', { subject_type: 'user' }, 'admin'));
        note(403, await request(emp, 'officer', REASON));
        note(401, await call('POST', '/api/v1/deactivations', { subject_type: 'user' }));
        note(409, await requestUser(users.admin.id, 'admin', REASON));
        // successes: request, withdraw, request, reject, request, approve (employee path with the linked user)
        const w = note(201, await request(emp, 'admin', REASON));
        note(409, await request(emp, 'admin', REASON));
        note(
          200,
          await call(
            'POST',
            `/api/v1/deactivations/${w.body.data.id}/withdraw`,
            { reason: REASON },
            'admin',
          ),
        );
        const r = note(201, await request(emp, 'admin', REASON));
        note(
          200,
          await decide(r.body.data.id, r.body.data.row_version, 'rejected', 'admin2', REASON),
        );
        const a = note(201, await request(emp, 'admin', REASON));
        note(
          200,
          await decide(a.body.data.id, a.body.data.row_version, 'approved', 'admin2', REASON),
        );
      } finally {
        process.stdout.write = out;
        process.stderr.write = err;
      }
      expect(await statusOf(emp)).toBe('deactivated');
      expect(await userStatus(u.id)).toBe('deactivated');
      // proves that the request lines were captured, so the checks below do not pass on an empty text
      expect(logs).toContain('/api/v1/deactivations');
      for (const seed of [...SEEDS, REASON]) expect(logs).not.toContain(seed);
      expect(errorBodies.length).toBeGreaterThan(4);
      for (const seed of SEEDS) expect(errorBodies.join('\n')).not.toContain(seed);
      const audit = await q(
        `select old_value, new_value from audit_log where record_id in ('${emp}', '${u.id}')`,
      );
      for (const seed of SEEDS) expect(JSON.stringify(audit)).not.toContain(seed);
    });
  });
});
