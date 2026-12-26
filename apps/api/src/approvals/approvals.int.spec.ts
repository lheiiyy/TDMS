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
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { CaseEndorsementPort } from './approval-ports.js';
import { ApprovalsService } from './approvals.service.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
type Who = 'officer' | 'supervisor' | 'supervisor2' | 'manager' | 'senior' | 'admin';
const WHO: readonly Who[] = ['officer', 'supervisor', 'supervisor2', 'manager', 'senior', 'admin'];
const ROLE: Record<Who, string> = {
  officer: 'officer',
  supervisor: 'supervisor',
  supervisor2: 'supervisor',
  manager: 'manager',
  senior: 'senior',
  admin: 'admin',
};

// FS-19 T3 to T5: the approvals core (service and endpoints, PERM-100). Synthetic users only.
describe('Approvals core (integration, real PostgreSQL; FS-19)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users = {} as Record<Who, { id: string; no: string }>;
  const cookies = {} as Record<Who, string>;
  let seq = 0;
  let endorser: { userId: string; roleCode: string } | null = null;

  async function call(method: string, path: string, body?: unknown, as: Who = 'manager') {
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
  const q = <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
  const count = async (sql: string): Promise<number> =>
    (await q<{ n: number }>(`select count(*)::int as n from ${sql}`))[0]!.n;
  // FS-20: a DELEGATION request needs its delegation row (the DelegationApprovalHook checks it), so this helper
  // inserts one per subject, from the requester to the Officer, with the requester's own role.
  const delegations = new Map<string, string>();
  const raise = async (kind: string, by: Who, subject = `S-${++seq}`) => {
    let subjectId = subject;
    let subjectType = 'fs19_subject';
    if (kind === 'DELEGATION') {
      subjectType = 'delegation';
      let id = delegations.get(subject);
      if (!id) {
        id = `DLG-${String(1000 + delegations.size).padStart(4, '0')}`;
        delegations.set(subject, id);
        await db.prisma.$executeRaw`
          insert into delegations (id, from_user_id, to_user_id, role_code, start_date, end_date, reason)
          values (${id}, ${users[by].id}, ${users.officer.id}, ${ROLE[by]}, '2026-12-21', '2026-12-25', 'Synthetic cover')`;
      }
      subjectId = id;
    }
    if (kind === 'EMPLOYEE_DEACTIVATION') {
      // FS-36: the deactivation hook needs a real active employee as the subject (synthetic values only).
      subjectType = 'employees';
      const n = String(++seq).padStart(6, '0');
      subjectId = `EMP-${n}`;
      await db.prisma.$executeRawUnsafe(
        `insert into persons (id, first_name, last_name, mobile) values ('PER-${n}', 'Test', 'Person ${n}', '0900${n}')`,
      );
      await db.prisma.$executeRawUnsafe(
        `insert into employees (id, person_id, hr_employee_no, location_id, position_id) values ('${subjectId}', 'PER-${n}', 'TEST-${n}', 'LOC-0001', 'POS-0001')`,
      );
    }
    return app
      .get(ApprovalsService)
      .create(
        { kind, subject_type: subjectType, subject_id: subjectId },
        { userId: users[by].id, hrEmployeeNo: users[by].no },
      );
  };
  const decide = (id: string, rv: number, decision: string, as: Who, remark?: string) =>
    call('POST', `/api/v1/approvals/${id}/decision`, { row_version: rv, decision, remark }, as);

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
    for (const who of WHO) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `95${String(n).padStart(4, '0')}`;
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
      .overrideProvider(CaseEndorsementPort)
      .useValue({ endorserOf: async () => endorser })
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

  describe('create', () => {
    it('writes a pending request, one history row and one audit row', async () => {
      const r = await raise('DELEGATION', 'supervisor', 'DLG-C1');
      expect(r).toMatchObject({
        status: 'pending',
        row_version: 1,
        requested_by: users.supervisor.id,
      });
      expect(r.id).toMatch(/^APR-[0-9]{6}$/);
      const h = await q<Record<string, unknown>>(
        `select from_status, to_status, entity from status_history where record_id = '${r.id}'`,
      );
      expect(h).toEqual([{ from_status: null, to_status: 'pending', entity: 'approval_request' }]);
      expect(
        await count(`audit_log where record_id = '${r.id}' and action = 'APPROVAL.CREATED'`),
      ).toBe(1);
    });
    it('refuses a second pending request for the same subject and a fourth kind', async () => {
      await raise('DELEGATION', 'supervisor', 'DLG-C2');
      await expect(raise('DELEGATION', 'supervisor', 'DLG-C2')).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      await expect(raise('LEAVE', 'supervisor')).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    });
  });

  describe('decide: DELEGATION (DL-02)', () => {
    it('the next-higher role approves; history and audit rows follow; a second decision is a CONFLICT', async () => {
      const r = await raise('DELEGATION', 'supervisor');
      const ok = await decide(r.id, 1, 'approved', 'manager');
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({
        status: 'approved',
        row_version: 2,
        decided_by: users.manager.id,
      });
      const h = await q<Record<string, unknown>>(
        `select from_status, to_status, user_id from status_history where record_id = '${r.id}' order by id`,
      );
      expect(h).toEqual([
        { from_status: null, to_status: 'pending', user_id: users.supervisor.id },
        { from_status: 'pending', to_status: 'approved', user_id: users.manager.id },
      ]);
      expect(
        await count(`audit_log where record_id = '${r.id}' and action = 'APPROVAL.APPROVED'`),
      ).toBe(1);
      expect((await decide(r.id, 2, 'rejected', 'manager', 'Late.')).status).toBe(409);
      expect((await decide(r.id, 1, 'approved', 'manager')).status).toBe(409);
    });
    it('a Senior Training Manager may also decide a Supervisor delegation (PERM-102, Leo 2026-12-20)', async () => {
      const r = await raise('DELEGATION', 'supervisor');
      expect((await decide(r.id, 1, 'approved', 'senior')).status).toBe(200);
    });
    it('refuses a role that is not an approver of that requester, and self-approval', async () => {
      const r = await raise('DELEGATION', 'supervisor');
      expect((await decide(r.id, 1, 'approved', 'admin')).status).toBe(403);
      expect((await decide(r.id, 1, 'approved', 'supervisor2')).status).toBe(403);
      const own = await raise('DELEGATION', 'manager');
      expect((await decide(own.id, 1, 'approved', 'manager')).status).toBe(403);
      expect((await decide(own.id, 1, 'approved', 'senior')).status).toBe(200);
      expect(await count(`status_history where record_id = '${r.id}'`)).toBe(1);
    });
    it('rejection needs a remark and is final', async () => {
      const r = await raise('DELEGATION', 'supervisor');
      expect((await decide(r.id, 1, 'rejected', 'manager')).status).toBe(400);
      const no = await decide(r.id, 1, 'rejected', 'manager', 'Not now.');
      expect(no.body.data).toMatchObject({ status: 'rejected', remark: 'Not now.' });
      expect((await decide(r.id, 2, 'approved', 'manager')).status).toBe(409);
    });
  });

  describe('decide: EMPLOYEE_DEACTIVATION (E-03)', () => {
    it('only Admin decides, with a reason', async () => {
      const r = await raise('EMPLOYEE_DEACTIVATION', 'supervisor');
      expect((await decide(r.id, 1, 'approved', 'manager', 'Resigned.')).status).toBe(403);
      expect((await decide(r.id, 1, 'approved', 'senior', 'Resigned.')).status).toBe(403);
      expect((await decide(r.id, 1, 'approved', 'admin')).status).toBe(400);
      expect((await decide(r.id, 1, 'approved', 'admin', 'Resigned.')).body.data.status).toBe(
        'approved',
      );
    });
    it('Admin may not approve own request', async () => {
      const r = await raise('EMPLOYEE_DEACTIVATION', 'admin');
      expect((await decide(r.id, 1, 'approved', 'admin', 'Self.')).status).toBe(403);
    });
  });

  describe('decide: CAPAR_CLOSURE (AR-15, D072)', () => {
    it('answers CONFLICT while no endorser is known (nothing is guessed)', async () => {
      endorser = null;
      const r = await raise('CAPAR_CLOSURE', 'officer');
      expect((await decide(r.id, 1, 'approved', 'manager')).status).toBe(409);
      expect(await count(`status_history where record_id = '${r.id}'`)).toBe(1);
    });
    it('an S+ closes a case an Officer endorsed; an Officer may not', async () => {
      endorser = { userId: users.officer.id, roleCode: 'officer' };
      const r = await raise('CAPAR_CLOSURE', 'officer');
      expect((await decide(r.id, 1, 'approved', 'officer')).status).toBe(403);
      expect((await decide(r.id, 1, 'approved', 'supervisor')).body.data.status).toBe('approved');
    });
    it('the S+ who endorsed and raised the closure may close it (the exception); another requester may not', async () => {
      endorser = { userId: users.supervisor.id, roleCode: 'supervisor' };
      const own = await raise('CAPAR_CLOSURE', 'supervisor');
      expect((await decide(own.id, 1, 'approved', 'supervisor')).status).toBe(200);
      endorser = { userId: users.supervisor2.id, roleCode: 'supervisor' };
      const other = await raise('CAPAR_CLOSURE', 'supervisor');
      expect((await decide(other.id, 1, 'approved', 'supervisor')).status).toBe(403);
    });
  });

  describe('withdraw (ISS-P2-09)', () => {
    it('withdraws a pending request with its reason; it is final', async () => {
      const r = await raise('DELEGATION', 'supervisor');
      const svc = app.get(ApprovalsService);
      const by = { userId: users.supervisor.id, hrEmployeeNo: users.supervisor.no };
      await expect(svc.withdraw(r.id, '  ', by)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      const w = await svc.withdraw(r.id, 'Delegation cancelled.', by);
      expect(w).toMatchObject({
        status: 'withdrawn',
        remark: 'Delegation cancelled.',
        decided_by: users.supervisor.id,
      });
      const h = await q<Record<string, unknown>>(
        `select from_status, to_status, remark from status_history where record_id = '${r.id}' and to_status = 'withdrawn'`,
      );
      expect(h).toEqual([
        { from_status: 'pending', to_status: 'withdrawn', remark: 'Delegation cancelled.' },
      ]);
      expect(
        await count(`audit_log where record_id = '${r.id}' and action = 'APPROVAL.WITHDRAWN'`),
      ).toBe(1);
      expect((await decide(r.id, 2, 'approved', 'manager')).status).toBe(409);
      await expect(svc.withdraw(r.id, 'Again.', by)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    });
  });

  describe('rollback proof', () => {
    it('a failed audit write rolls back the status change and the history row together', async () => {
      const r = await raise('DELEGATION', 'supervisor');
      await db.prisma.$executeRawUnsafe(
        `create or replace function fs19_fail() returns trigger language plpgsql as $$ begin if new.action = 'APPROVAL.APPROVED' then raise exception 'forced'; end if; return new; end $$`,
      );
      await db.prisma.$executeRawUnsafe(
        `create trigger fs19_fail before insert on audit_log for each row execute function fs19_fail()`,
      );
      try {
        expect((await decide(r.id, 1, 'approved', 'manager')).status).toBeGreaterThanOrEqual(500);
      } finally {
        await db.prisma.$executeRawUnsafe(`drop trigger fs19_fail on audit_log`);
      }
      expect(
        await q(
          `select status, row_version, decided_by from approval_requests where id = '${r.id}'`,
        ),
      ).toEqual([{ status: 'pending', row_version: 1, decided_by: null }]);
      expect(await count(`status_history where record_id = '${r.id}'`)).toBe(1);
      expect(await count(`audit_log where record_id = '${r.id}'`)).toBe(1);
      expect((await decide(r.id, 1, 'approved', 'manager')).status).toBe(200);
    });
    it('two decisions at once: one wins, one gets CONFLICT, one history row', async () => {
      const r = await raise('DELEGATION', 'supervisor');
      const both = await Promise.all([
        decide(r.id, 1, 'approved', 'manager'),
        decide(r.id, 1, 'rejected', 'senior', 'No.').then(async (x) => x),
      ]);
      const codes = both.map((x) => x.status).sort();
      expect(codes[0]).toBe(200);
      expect([403, 409]).toContain(codes[1]);
      expect(
        await count(`status_history where record_id = '${r.id}' and from_status = 'pending'`),
      ).toBe(1);
    });
  });

  describe('inbox (PERM-100)', () => {
    it('lists only what the role may decide, pages with no gap or duplicate, and filters by status', async () => {
      await q(`update approval_requests set status = 'pending' where false`);
      const del = await raise('DELEGATION', 'supervisor');
      const deact = await raise('EMPLOYEE_DEACTIVATION', 'supervisor');
      const capar = await raise('CAPAR_CLOSURE', 'officer');
      const ids = async (as: Who, query = '?status=pending&limit=50') =>
        (
          (await call('GET', `/api/v1/approvals${query}`, undefined, as)).body.data as {
            id: string;
          }[]
        ).map((x) => x.id);
      const mgr = await ids('manager');
      expect(mgr).toEqual(expect.arrayContaining([del.id, capar.id]));
      expect(mgr).not.toContain(deact.id);
      const sen = await ids('senior');
      expect(sen).toContain(del.id);
      expect(sen).not.toContain(deact.id);
      expect(sen).toContain(capar.id);
      const adm = await ids('admin');
      expect(adm).toContain(deact.id);
      expect(adm).not.toContain(del.id);
      const own = await raise('EMPLOYEE_DEACTIVATION', 'admin');
      expect(await ids('admin')).not.toContain(own.id);
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 40; i++) {
        const r: {
          body: {
            data: { id: string }[];
            meta: { page: { has_more: boolean; next_cursor: string | null } };
          };
        } = await call(
          'GET',
          `/api/v1/approvals?limit=3${cursor ? `&cursor=${cursor}` : ''}`,
          undefined,
          'manager',
        );
        seen.push(...r.body.data.map((x) => x.id));
        if (!r.body.meta.page.has_more) break;
        cursor = r.body.meta.page.next_cursor;
      }
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toEqual(expect.arrayContaining([del.id, capar.id]));
      expect((await call('GET', '/api/v1/approvals?status=bogus')).status).toBe(400);
    });
    it('get answers NOT_FOUND for a request the role may not decide, and for an unknown id', async () => {
      const deact = await raise('EMPLOYEE_DEACTIVATION', 'supervisor');
      expect(
        (await call('GET', `/api/v1/approvals/${deact.id}`, undefined, 'manager')).status,
      ).toBe(404);
      expect((await call('GET', `/api/v1/approvals/${deact.id}`, undefined, 'admin')).status).toBe(
        200,
      );
      expect((await call('GET', '/api/v1/approvals/APR-999999')).status).toBe(404);
    });
    it('an Officer is refused at the route (no PERM-100)', async () => {
      expect((await call('GET', '/api/v1/approvals', undefined, 'officer')).status).toBe(403);
      expect((await decide('APR-000001', 1, 'approved', 'officer')).status).toBe(403);
    });
    it('the body cannot carry a role, a user or a status', async () => {
      const r = await raise('DELEGATION', 'supervisor');
      const res = await call(
        'POST',
        `/api/v1/approvals/${r.id}/decision`,
        { row_version: 1, decision: 'approved', decided_by: users.admin.id, role: 'admin' },
        'senior',
      );
      expect(res.status).toBe(400);
    });
  });
});
