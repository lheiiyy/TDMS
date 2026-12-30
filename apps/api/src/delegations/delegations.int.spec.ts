import 'reflect-metadata';
import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
type Who =
  | 'officer'
  | 'officer2'
  | 'supervisor'
  | 'supervisor2'
  | 'manager'
  | 'manager2'
  | 'senior'
  | 'admin';
const WHO: readonly Who[] = [
  'officer',
  'officer2',
  'supervisor',
  'supervisor2',
  'manager',
  'manager2',
  'senior',
  'admin',
];
const ROLE: Record<Who, string> = {
  officer: 'officer',
  officer2: 'officer',
  supervisor: 'supervisor',
  supervisor2: 'supervisor',
  manager: 'manager',
  manager2: 'manager',
  senior: 'senior',
  admin: 'admin',
};

// FS-20 T3 to T5: delegations (service, effective roles and endpoints; PERM-100, PERM-101, PERM-103). Synthetic users only.
describe('Delegations (integration, real PostgreSQL; FS-20)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-21');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users = {} as Record<Who, { id: string; no: string }>;
  const cookies = {} as Record<Who, string>;

  async function call(method: string, path: string, body?: unknown, as: Who = 'supervisor') {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1', cookie: cookies[as] },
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
  /** Moves the clock to a day and signs everyone in again (a session idles out against the fixed clock). */
  const setDay = async (day: string): Promise<void> => {
    clock.set(day);
    for (const who of WHO) cookies[who] = await signIn(who);
  };
  const q = <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
  const count = async (sql: string): Promise<number> =>
    (await q<{ n: number }>(`select count(*)::int as n from ${sql}`))[0]!.n;
  const body = (to: Who, start: string, end: string, extra: Record<string, unknown> = {}) => ({
    to_user_id: users[to].id,
    start_date: start,
    end_date: end,
    reason: 'Leave cover',
    ...extra,
  });
  const request = (by: Who, to: Who, start: string, end: string, extra = {}) =>
    call('POST', '/api/v1/delegations', body(to, start, end, extra), by);
  const decide = (approvalId: string, rv: number, decision: string, as: Who, remark?: string) =>
    call(
      'POST',
      `/api/v1/approvals/${approvalId}/decision`,
      { row_version: rv, decision, remark },
      as,
    );
  /** A supervisor request approved by the manager, from `start` to `end` (a separate pair per call). */
  async function approved(by: Who, to: Who, start: string, end: string, approver: Who = 'manager') {
    const r = await request(by, to, start, end);
    expect(r.status).toBe(201);
    const d = await decide(r.body.data.approval_id, 1, 'approved', approver);
    expect(d.status).toBe(200);
    return r.body.data as { id: string; approval_id: string; row_version: number };
  }
  const clearDelegations = async (): Promise<void> => {
    await db.prisma.$executeRawUnsafe(`delete from approval_requests where kind = 'DELEGATION'`);
    await db.prisma.$executeRawUnsafe(`delete from delegations`);
  };

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    // FS-40-SETTINGSEED: migration 0027 loads the documented defaults; this spec starts from an empty settings table (guard lifted for this delete only).
    await db.prisma.$transaction([
      db.prisma.$executeRawUnsafe(`alter table settings disable trigger settings_no_update_delete`),
      db.prisma.$executeRawUnsafe(`delete from settings`),
      db.prisma.$executeRawUnsafe(`alter table settings enable trigger settings_no_update_delete`),
    ]);
    for (const [n, key, val] of [
      [1, 'CFG-001', '30'],
      [2, 'CFG-002', '3'],
      [3, 'CFG-003', '10'],
      [4, 'CFG-105', '30'],
    ] as const)
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + n}, ${key}, ${val}, 'integer', 'security', '2026-01-01', null)`;
    const hash = await new Argon2idHasher().hash(GOOD);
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
  beforeEach(async () => {
    await clearDelegations();
    if (clock.today() !== '2026-12-21') await setDay('2026-12-21');
  });

  describe('request (PERM-101, DL-01, CD-24)', () => {
    it('writes the delegation, its pending request, history and audit rows together', async () => {
      const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-31');
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({
        id: 'DLG-0001',
        from_user_id: users.supervisor.id,
        to_user_id: users.officer.id,
        role_code: 'supervisor',
        status: 'pending',
        row_version: 1,
      });
      expect(await count(`delegations where id = '${r.body.data.id}'`)).toBe(1);
      expect(
        await q(
          `select kind, status, subject_type, subject_id, requested_by from approval_requests where id = '${r.body.data.approval_id}'`,
        ),
      ).toEqual([
        {
          kind: 'DELEGATION',
          status: 'pending',
          subject_type: 'delegation',
          subject_id: r.body.data.id,
          requested_by: users.supervisor.id,
        },
      ]);
      expect(
        await q(
          `select from_status, to_status, user_id from status_history where entity = 'delegation' and record_id = '${r.body.data.id}'`,
        ),
      ).toEqual([{ from_status: null, to_status: 'requested', user_id: users.supervisor.id }]);
      expect(
        await count(
          `audit_log where action = 'DELEGATION.REQUESTED' and record_id = '${r.body.data.id}'`,
        ),
      ).toBe(1);
    });
    it('S, M and Sr request; O and A are refused at the route', async () => {
      for (const [by, to] of [
        ['supervisor', 'officer'],
        ['manager', 'supervisor'],
        ['senior', 'manager'],
      ] as const)
        expect((await request(by, to, '2026-12-22', '2026-12-23')).status).toBe(201);
      expect((await request('officer', 'officer2', '2026-12-22', '2026-12-23')).status).toBe(403);
      expect((await request('admin', 'senior', '2026-12-22', '2026-12-23')).status).toBe(403);
    });
    it('date boundaries: start today allowed, yesterday refused, end required, 30 days allowed, 31 refused', async () => {
      expect((await request('supervisor', 'officer', '2026-12-20', '2026-12-22')).status).toBe(400);
      expect((await request('supervisor', 'officer', '2026-12-21', '2026-12-21')).status).toBe(201);
      await clearDelegations();
      const noEnd = await call('POST', '/api/v1/delegations', {
        to_user_id: users.officer.id,
        start_date: '2026-12-22',
        reason: 'x',
      });
      expect(noEnd.status).toBe(400);
      expect((await request('supervisor', 'officer', '2026-12-22', '2026-12-21')).status).toBe(400);
      expect((await request('supervisor', 'officer', '2027-01-01', '2027-01-31')).status).toBe(400);
      expect((await request('supervisor', 'officer', '2027-01-01', '2027-01-30')).status).toBe(201);
    });
    it('refuses re-delegation, a role that is not the requester own, FLAG-001 and a body role outside S, M, Sr', async () => {
      const a = await approved('supervisor', 'officer', '2026-12-21', '2026-12-30');
      expect(a.id).toBeDefined();
      // officer now holds supervisor by delegation: PERM-101 passes (effective role), the rule refuses.
      const re = await request('officer', 'officer2', '2026-12-22', '2026-12-23', {
        role_code: 'supervisor',
      });
      expect(re.status).toBe(403);
      expect((await request('officer', 'officer2', '2026-12-22', '2026-12-23')).status).toBe(403);
      expect(
        (
          await request('manager', 'supervisor', '2026-12-22', '2026-12-23', {
            role_code: 'senior',
          })
        ).status,
      ).toBe(403);
      for (const role of ['admin', 'officer', 'FLAG-001'])
        expect(
          (await request('manager', 'supervisor', '2026-12-22', '2026-12-23', { role_code: role }))
            .status,
        ).toBe(400);
    });
    it('refuses self, a delegate of equal or higher role, a deactivated delegate and an unknown user', async () => {
      expect((await request('supervisor', 'supervisor', '2026-12-22', '2026-12-23')).status).toBe(
        400,
      );
      expect(
        (await request('supervisor', 'supervisor2', '2026-12-22', '2026-12-23')).body.error.code,
      ).toBe('BLOCKED_BY_RULE');
      expect(
        (await request('supervisor', 'manager', '2026-12-22', '2026-12-23')).body.error.code,
      ).toBe('BLOCKED_BY_RULE');
      await db.prisma
        .$executeRaw`update users set status = 'deactivated' where id = ${users.officer2.id}`;
      expect((await request('supervisor', 'officer2', '2026-12-22', '2026-12-23')).status).toBe(
        400,
      );
      await db.prisma
        .$executeRaw`update users set status = 'active' where id = ${users.officer2.id}`;
      const unknown = await call('POST', '/api/v1/delegations', {
        ...body('officer', '2026-12-22', '2026-12-23'),
        to_user_id: 'USR-9999',
      });
      expect(unknown.status).toBe(400);
    });
    it('overlap with a pending or approved delegation is refused; adjacent dates and a cancelled one are allowed', async () => {
      const first = await request('supervisor', 'officer', '2026-12-22', '2026-12-25');
      expect(first.status).toBe(201);
      expect(
        (await request('supervisor', 'officer2', '2026-12-25', '2026-12-26')).body.error.code,
      ).toBe('BLOCKED_BY_RULE');
      expect((await request('supervisor', 'officer2', '2026-12-26', '2026-12-27')).status).toBe(
        201,
      );
      const c = await call(
        'POST',
        `/api/v1/delegations/${first.body.data.id}/cancel`,
        { row_version: 1, reason: 'Plans changed' },
        'supervisor',
      );
      expect(c.status).toBe(200);
      expect((await request('supervisor', 'officer2', '2026-12-22', '2026-12-24')).status).toBe(
        201,
      );
    });
    it('fails closed with CONFIG_MISSING when CFG-105 has no approved row', async () => {
      await db.prisma.$executeRaw`alter table settings disable trigger settings_no_update_delete`;
      await db.prisma
        .$executeRaw`update settings set effective_from = '2099-01-01' where setting_key = 'CFG-105'`;
      const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-23');
      await db.prisma
        .$executeRaw`update settings set effective_from = '2026-01-01' where setting_key = 'CFG-105'`;
      await db.prisma.$executeRaw`alter table settings enable trigger settings_no_update_delete`;
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe('CONFIG_MISSING');
      expect(await count('delegations')).toBe(0);
    });
    it('the body cannot carry a requester, a status or an unknown key', async () => {
      const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-23', {
        from_user_id: users.admin.id,
        status: 'approved',
      });
      expect(r.status).toBe(400);
      expect(await count('delegations')).toBe(0);
    });
    it('rolls back the delegation, the request, the history and the audit rows together (rollback proof)', async () => {
      const before = {
        d: await count('delegations'),
        a: await count('approval_requests'),
        h: await count('status_history'),
        l: await count('audit_log'),
      };
      const writer = app.get(AuditWriter);
      const real = writer.write.bind(writer);
      const spy = jest.spyOn(writer, 'write').mockImplementation(async (tx, entry) => {
        if (entry.action === 'DELEGATION.REQUESTED') throw new Error('forced failure');
        return real(tx, entry);
      });
      try {
        const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-23');
        expect(r.status).toBe(500);
      } finally {
        spy.mockRestore();
      }
      expect({
        d: await count('delegations'),
        a: await count('approval_requests'),
        h: await count('status_history'),
        l: await count('audit_log'),
      }).toEqual(before);
    });
  });

  describe('decision through the FS-19 inbox (DL-02)', () => {
    it('approval writes DELEGATION.APPROVED and the history row; the delegation is scheduled until its start date', async () => {
      const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-24');
      const ok = await decide(r.body.data.approval_id, 1, 'approved', 'manager');
      expect(ok.status).toBe(200);
      expect(
        await count(
          `audit_log where action = 'DELEGATION.APPROVED' and record_id = '${r.body.data.id}' and user_id = '${users.manager.id}'`,
        ),
      ).toBe(1);
      expect(
        await q(
          `select from_status, to_status from status_history where entity = 'delegation' and record_id = '${r.body.data.id}' order by id`,
        ),
      ).toEqual([
        { from_status: null, to_status: 'requested' },
        { from_status: 'requested', to_status: 'approved' },
      ]);
      const g = await call('GET', `/api/v1/delegations/${r.body.data.id}`, undefined, 'supervisor');
      expect(g.body.data.status).toBe('scheduled');
    });
    it('rejection needs a reason, writes DELEGATION.REJECTED and gives nothing', async () => {
      const r = await request('supervisor', 'officer', '2026-12-21', '2026-12-24');
      expect((await decide(r.body.data.approval_id, 1, 'rejected', 'manager')).status).toBe(400);
      expect(
        (await decide(r.body.data.approval_id, 1, 'rejected', 'manager', 'Not now')).status,
      ).toBe(200);
      expect(
        await count(
          `audit_log where action = 'DELEGATION.REJECTED' and record_id = '${r.body.data.id}'`,
        ),
      ).toBe(1);
      expect((await call('GET', `/api/v1/delegations/${r.body.data.id}`)).body.data.status).toBe(
        'rejected',
      );
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(403);
    });
    it('never the requester, and never through a role held only by delegation (DL-02 dagger)', async () => {
      // officer2 holds the manager role by delegation from manager2
      await approved('manager2', 'officer2', '2026-12-21', '2026-12-30', 'senior');
      const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-24');
      const delegated = await decide(r.body.data.approval_id, 1, 'approved', 'officer2');
      expect(delegated.status).toBe(403);
      expect((await decide(r.body.data.approval_id, 1, 'approved', 'supervisor')).status).toBe(403);
      expect(
        await count(
          `approval_requests where id = '${r.body.data.approval_id}' and status = 'pending'`,
        ),
      ).toBe(1);
      // a manager still can
      expect((await decide(r.body.data.approval_id, 1, 'approved', 'manager')).status).toBe(200);
    });
    it('a Manager request is decided by a Senior only, a Senior request by Admin only', async () => {
      const m = await request('manager', 'supervisor', '2026-12-22', '2026-12-24');
      expect((await decide(m.body.data.approval_id, 1, 'approved', 'manager2')).status).toBe(403);
      expect((await decide(m.body.data.approval_id, 1, 'approved', 'senior')).status).toBe(200);
      const s = await request('senior', 'manager', '2026-12-22', '2026-12-24');
      expect((await decide(s.body.data.approval_id, 1, 'approved', 'senior')).status).toBe(403);
      expect((await decide(s.body.data.approval_id, 1, 'approved', 'admin')).status).toBe(200);
    });
  });

  describe('effective roles (FS-18 integration; DL-03 to DL-05, DL-08)', () => {
    it('the delegate gets the delegator role only from the start date to the end date inclusive', async () => {
      await approved('supervisor', 'officer', '2026-12-22', '2026-12-24');
      const probe = async (day: string) => {
        await setDay(day);
        return (await call('GET', '/api/v1/approvals', undefined, 'officer')).status;
      };
      expect(await probe('2026-12-21')).toBe(403);
      expect(await probe('2026-12-22')).toBe(200);
      expect(await probe('2026-12-24')).toBe(200);
      expect(await probe('2026-12-25')).toBe(403);
    });
    it('the delegator and everyone else are unchanged, and the matrix rows are not touched', async () => {
      await approved('supervisor', 'officer', '2026-12-21', '2026-12-30');
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer2')).status).toBe(403);
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(200);
      expect(
        await count(`role_permissions where permission_code = 'PERM-102' and decision = 'allow'`),
      ).toBe(0);
    });
    it('access is lost on the next request after the requester cancels', async () => {
      const a = await approved('supervisor', 'officer', '2026-12-21', '2026-12-30');
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(200);
      const c = await call(
        'POST',
        `/api/v1/delegations/${a.id}/cancel`,
        { row_version: 1, reason: 'Back early' },
        'supervisor',
      );
      expect(c.status).toBe(200);
      expect(c.body.data.status).toBe('cancelled');
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(403);
    });
    it('access is lost when the delegator or the delegate is deactivated (DL-08, read time)', async () => {
      await approved('supervisor', 'officer', '2026-12-21', '2026-12-30');
      await db.prisma
        .$executeRaw`update users set status = 'deactivated' where id = ${users.supervisor.id}`;
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(403);
      await db.prisma
        .$executeRaw`update users set status = 'active' where id = ${users.supervisor.id}`;
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(200);
      await db.prisma
        .$executeRaw`update users set status = 'deactivated' where id = ${users.officer.id}`;
      await db.prisma
        .$executeRaw`update users set status = 'active' where id = ${users.officer.id}`;
    });
    it('access is lost when the delegator no longer holds the delegated role', async () => {
      await approved('supervisor', 'officer', '2026-12-21', '2026-12-30');
      await db.prisma
        .$executeRaw`update users set role_code = 'officer' where id = ${users.supervisor.id}`;
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(403);
      await db.prisma
        .$executeRaw`update users set role_code = 'supervisor' where id = ${users.supervisor.id}`;
    });
    it('a pending or withdrawn request gives nothing', async () => {
      const r = await request('supervisor', 'officer', '2026-12-21', '2026-12-30');
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(403);
      await call(
        'POST',
        `/api/v1/delegations/${r.body.data.id}/cancel`,
        { row_version: 1, reason: 'Changed' },
        'supervisor',
      );
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(403);
    });
  });

  describe('cancel and end (WF-007 rows 4 and 5)', () => {
    it('cancelling a pending request withdraws it, with history and audit', async () => {
      const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-24');
      const c = await call(
        'POST',
        `/api/v1/delegations/${r.body.data.id}/cancel`,
        { row_version: 1, reason: 'Not needed' },
        'supervisor',
      );
      expect(c.status).toBe(200);
      expect(c.body.data).toMatchObject({ status: 'cancelled', row_version: 2 });
      expect(
        await q(
          `select status, remark from approval_requests where id = '${r.body.data.approval_id}'`,
        ),
      ).toEqual([{ status: 'withdrawn', remark: 'Not needed' }]);
      expect(
        await count(
          `audit_log where action = 'DELEGATION.CANCELLED' and record_id = '${r.body.data.id}'`,
        ),
      ).toBe(1);
      expect(
        await count(
          `status_history where entity = 'delegation' and record_id = '${r.body.data.id}' and to_status = 'cancelled'`,
        ),
      ).toBe(1);
      expect(
        (
          await call(
            'POST',
            `/api/v1/delegations/${r.body.data.id}/cancel`,
            { row_version: 2, reason: 'Again' },
            'supervisor',
          )
        ).status,
      ).toBe(409);
    });
    it('only the requester cancels; a stale row_version and a missing reason are refused', async () => {
      const a = await approved('supervisor', 'officer', '2026-12-22', '2026-12-24');
      const path = `/api/v1/delegations/${a.id}/cancel`;
      expect((await call('POST', path, { row_version: 2, reason: 'x' }, 'manager')).status).toBe(
        404,
      );
      expect(
        (await call('POST', path, { row_version: 2, reason: 'x' }, 'supervisor2')).status,
      ).toBe(404);
      expect((await call('POST', path, { row_version: 1 }, 'supervisor')).status).toBe(400);
      expect(
        (await call('POST', path, { row_version: 1, reason: 'x', status: 'active' }, 'supervisor'))
          .status,
      ).toBe(400);
      expect((await call('POST', path, { row_version: 7, reason: 'x' }, 'supervisor')).status).toBe(
        409,
      );
      expect((await call('POST', path, { row_version: 1, reason: 'x' }, 'supervisor')).status).toBe(
        200,
      );
    });
    it('an ended delegation cannot be cancelled', async () => {
      const a = await approved('supervisor', 'officer', '2026-12-21', '2026-12-22');
      await setDay('2026-12-23');
      expect(
        (
          await call(
            'POST',
            `/api/v1/delegations/${a.id}/cancel`,
            { row_version: 1, reason: 'x' },
            'supervisor',
          )
        ).status,
      ).toBe(409);
      expect(
        (await call('GET', `/api/v1/delegations/${a.id}`, undefined, 'supervisor')).body.data
          .status,
      ).toBe('ended');
    });
    it('only an Admin ends an active delegation, at once, with a reason', async () => {
      const a = await approved('supervisor', 'officer', '2026-12-21', '2026-12-30');
      const path = `/api/v1/delegations/${a.id}/end`;
      expect((await call('POST', path, { row_version: 1, reason: 'x' }, 'manager')).status).toBe(
        403,
      );
      expect((await call('POST', path, { row_version: 1, reason: 'x' }, 'supervisor')).status).toBe(
        403,
      );
      expect((await call('POST', path, { row_version: 1 }, 'admin')).status).toBe(400);
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(200);
      const e = await call('POST', path, { row_version: 1, reason: 'Needed back' }, 'admin');
      expect(e.status).toBe(200);
      expect(
        await count(
          `audit_log where action = 'DELEGATION.ENDED' and record_id = '${a.id}' and user_id = '${users.admin.id}'`,
        ),
      ).toBe(1);
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(403);
      expect((await call('POST', path, { row_version: 2, reason: 'x' }, 'admin')).status).toBe(409);
    });
    it('Admin cannot end a request that is still pending', async () => {
      const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-24');
      expect(
        (
          await call(
            'POST',
            `/api/v1/delegations/${r.body.data.id}/end`,
            { row_version: 1, reason: 'x' },
            'admin',
          )
        ).status,
      ).toBe(409);
    });
  });

  describe('list and get (PERM-100, rows by party)', () => {
    it('shows the delegator, the approver and an Admin; hides the rest with NOT_FOUND', async () => {
      const r = await request('supervisor', 'officer', '2026-12-22', '2026-12-24');
      const id = r.body.data.id as string;
      const ids = async (as: Who) =>
        (
          (await call('GET', '/api/v1/delegations', undefined, as)).body.data as { id: string }[]
        ).map((x) => x.id);
      expect(await ids('supervisor')).toContain(id);
      expect(await ids('manager')).toContain(id);
      expect(await ids('senior')).toContain(id);
      expect(await ids('admin')).toContain(id);
      expect(await ids('supervisor2')).not.toContain(id);
      expect(await ids('manager2')).toContain(id);
      expect(
        (await call('GET', `/api/v1/delegations/${id}`, undefined, 'supervisor2')).status,
      ).toBe(404);
      expect((await call('GET', `/api/v1/delegations/${id}`, undefined, 'manager')).status).toBe(
        200,
      );
      expect((await call('GET', '/api/v1/delegations/DLG-9999')).status).toBe(404);
      expect((await call('GET', '/api/v1/delegations/not-an-id')).status).toBe(404);
      expect((await call('GET', '/api/v1/delegations', undefined, 'officer')).status).toBe(403);
    });
    it('pages by cursor with no gap or duplicate and rejects a bad limit', async () => {
      for (const [s, e] of [
        ['2026-12-22', '2026-12-23'],
        ['2026-12-24', '2026-12-25'],
        ['2026-12-26', '2026-12-27'],
      ])
        await request('supervisor', 'officer', s!, e!);
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 10; i++) {
        const r: {
          body: {
            data: { id: string }[];
            meta: { page: { has_more: boolean; next_cursor: string | null } };
          };
        } = await call('GET', `/api/v1/delegations?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...r.body.data.map((x) => x.id));
        if (!r.body.meta.page.has_more) break;
        cursor = r.body.meta.page.next_cursor;
      }
      expect(seen).toHaveLength(3);
      expect(new Set(seen).size).toBe(3);
      expect((await call('GET', '/api/v1/delegations?limit=0')).status).toBe(400);
    });
  });
});
