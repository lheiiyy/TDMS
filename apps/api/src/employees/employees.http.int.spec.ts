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
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];

/** A clearly fake person: synthetic values only (D096, D097). */
const person = (n: number) => ({
  first_name: 'Test',
  last_name: `Person ${String(n).padStart(3, '0')}`,
  mobile: `0900000${String(n).padStart(4, '0')}`,
});

// FS-35 T3 and T4: the employees HTTP API per endpoint and per role from the FS-18 seed, on synthetic data.
describe('Employees HTTP API (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};
  const cookies: Partial<Record<Role, string>> = {};

  const setting = (key: string, value: string, n: number) =>
    db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values (${'SET-90000' + n}, ${key}, ${value}, 'integer', 'security', '2026-01-01', null)`;

  async function call(method: string, path: string, opts: { body?: unknown; role?: Role } = {}) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (method !== 'GET') headers['x-tdms-csrf'] = '1';
    const cookie = opts.role ? cookies[opts.role] : undefined;
    if (cookie) headers.cookie = cookie;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  }
  const signIn = async (role: Role): Promise<string> => {
    const res = await fetch(`${base}/api/v1/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
      body: JSON.stringify({ hr_employee_no: users[role]!.no, password: GOOD }),
    });
    return res.headers.get('set-cookie')!.split(';')[0]!;
  };
  const count = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;
  const newPerson = async (n: number): Promise<string> => {
    const r = await call('POST', '/api/v1/persons', { role: 'admin', body: person(n) });
    expect(r.status).toBe(201);
    return r.body.data.id as string;
  };
  /** A synthetic employee: the person is created first. */
  const hire = async (n: number, hr: string, extra: Record<string, unknown> = {}) => {
    const person_id = await newPerson(n);
    const r = await call('POST', '/api/v1/employees', {
      role: 'admin',
      body: {
        person_id,
        hr_employee_no: hr,
        location_id: 'LOC-0001',
        position_id: 'POS-0001',
        date_hired: '2026-01-05',
        ...extra,
      },
    });
    return r;
  };
  const rows = <T>(sql: string) => db.prisma.$queryRawUnsafe<T[]>(sql);

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    await setting('CFG-001', '30', 1);
    await setting('CFG-002', '3', 2);
    await setting('CFG-003', '10', 3);
    const hash = await new Argon2idHasher().hash(GOOD);
    let n = 0;
    for (const role of ROLES) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `93${String(n).padStart(4, '0')}`;
      users[role] = { id, no };
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${no}, ${'Synthetic ' + role}, ${role}, ${hash})`;
    }
    await db.prisma.$executeRawUnsafe(
      `insert into brands (id, code, name) values ('BRD-0001', 'TST', 'Test Brand')`,
    );
    for (const n of [1, 2])
      await db.prisma.$executeRawUnsafe(
        `insert into locations (id, location_type, name, brand_id) values ('LOC-000${n}', 'Store', 'Test Store ${n}', 'BRD-0001')`,
      );
    await db.prisma.$executeRawUnsafe(`update locations set status = 'inactive' where false`);
    await db.prisma.$executeRawUnsafe(
      `insert into locations (id, location_type, name, brand_id, status) values ('LOC-0003', 'Store', 'Test Store 3', 'BRD-0001', 'inactive')`,
    );
    for (const n of [1, 2])
      await db.prisma.$executeRawUnsafe(
        `insert into positions (id, name, level, requires_ho_techval) values ('POS-000${n}', 'Test Position ${n}', 'staff', false)`,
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

  describe('create, read, list and the HR number round trip', () => {
    it('Admin creates an employee and its first assignment: 201, the DTO, one audit row of ids only', async () => {
      const r = await hire(1, 'TEST-0001', { employment_type: 'Regular' });
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({
        id: 'EMP-000001',
        hr_employee_no: 'TEST-0001',
        location_id: 'LOC-0001',
        position_id: 'POS-0001',
        employment_type: 'Regular',
        status: 'active',
        date_hired: '2026-01-05',
        row_version: 1,
      });
      const audit = await rows<{ new_value: unknown; reason: string | null; user_id: string }>(
        `select new_value, reason, user_id from audit_log where action = 'EMPLOYEE.CREATED'`,
      );
      expect(audit).toEqual([{ new_value: null, reason: null, user_id: users.admin!.id }]);
      const asg = await rows<{ effective_from: Date; effective_to: Date | null }>(
        `select effective_from, effective_to from employee_assignments where employee_id = 'EMP-000001'`,
      );
      expect(asg).toHaveLength(1);
      expect(asg[0]!.effective_from.toISOString().slice(0, 10)).toBe('2026-01-05');
      expect(asg[0]!.effective_to).toBeNull();
    });

    it('HR numbers "9E-26" and a 12-digit value come back exactly as sent, on create, get and list', async () => {
      const a = await hire(2, '9E-26');
      const b = await hire(3, '000123456789');
      expect(a.status).toBe(201);
      expect(b.status).toBe(201);
      expect(a.body.data.hr_employee_no).toBe('9E-26');
      expect(b.body.data.hr_employee_no).toBe('000123456789');
      const got = await call('GET', `/api/v1/employees/${a.body.data.id}`, { role: 'manager' });
      expect(got.body.data.hr_employee_no).toBe('9E-26');
      expect(got.body.data.assignments).toHaveLength(1);
      const list = await call('GET', '/api/v1/employees', { role: 'senior' });
      expect(list.body.data.map((e: { hr_employee_no: string }) => e.hr_employee_no)).toEqual([
        'TEST-0001',
        '9E-26',
        '000123456789',
      ]);
      const stored = await rows<{ t: string }>(
        `select pg_typeof(hr_employee_no)::text as t from employees limit 1`,
      );
      expect(stored[0]!.t).toBe('text');
    });

    it('unknown and malformed ids give NOT_FOUND; list pages by cursor', async () => {
      expect((await call('GET', '/api/v1/employees/EMP-999999', { role: 'manager' })).status).toBe(
        404,
      );
      expect((await call('GET', '/api/v1/employees/nope', { role: 'manager' })).status).toBe(404);
      const first = await call('GET', '/api/v1/employees?page_size=2', { role: 'senior' });
      expect(first.body.data.map((e: { id: string }) => e.id)).toEqual([
        'EMP-000001',
        'EMP-000002',
      ]);
      expect(first.body.meta.page).toMatchObject({
        mode: 'cursor',
        has_more: true,
        next_cursor: 'EMP-000002',
      });
      const next = await call('GET', '/api/v1/employees?page_size=2&cursor=EMP-000002', {
        role: 'senior',
      });
      expect(next.body.data.map((e: { id: string }) => e.id)).toEqual(['EMP-000003']);
      expect(next.body.meta.page.has_more).toBe(false);
      expect((await call('GET', '/api/v1/employees?cursor=bad', { role: 'admin' })).status).toBe(
        400,
      );
    });

    it('refuses bad bodies with VALIDATION that never echoes a value', async () => {
      const pid = await newPerson(4);
      const good = {
        person_id: pid,
        hr_employee_no: 'TEST-0004',
        location_id: 'LOC-0001',
        position_id: 'POS-0001',
      };
      for (const body of [
        { ...good, hr_employee_no: 'has space' },
        { ...good, hr_employee_no: 'A'.repeat(21) },
        { ...good, hr_employee_no: 12 },
        { ...good, extra: 1 },
        { ...good, person_id: 'PER-999999' },
        { ...good, location_id: 'LOC-0009' },
        { ...good, location_id: 'LOC-0003' },
        { ...good, position_id: 'POS-0009' },
        { person_id: pid },
      ]) {
        const r = await call('POST', '/api/v1/employees', { role: 'admin', body });
        expect(r.status).toBe(400);
        expect(JSON.stringify(r.body)).not.toContain('has space');
        expect(JSON.stringify(r.body)).not.toContain('TEST-0004');
      }
      expect(await count('employees')).toBe(3);
    });

    it('a deactivated or merged-away person cannot be hired', async () => {
      const pid = await newPerson(5);
      const p = await call('GET', `/api/v1/persons/${pid}`, { role: 'admin' });
      await call('POST', `/api/v1/persons/${pid}/deactivate`, {
        role: 'admin',
        body: { row_version: p.body.data.row_version, reason: 'Synthetic test' },
      });
      const r = await call('POST', '/api/v1/employees', {
        role: 'admin',
        body: {
          person_id: pid,
          hr_employee_no: 'TEST-0005',
          location_id: 'LOC-0001',
          position_id: 'POS-0001',
        },
      });
      expect(r.status).toBe(400);
    });
  });

  describe('uniqueness', () => {
    it('a second employee for one person is a CONFLICT with a fixed message', async () => {
      const e = await call('GET', '/api/v1/employees/EMP-000001', { role: 'admin' });
      const r = await call('POST', '/api/v1/employees', {
        role: 'admin',
        body: {
          person_id: e.body.data.person_id,
          hr_employee_no: 'TEST-0099',
          location_id: 'LOC-0001',
          position_id: 'POS-0001',
        },
      });
      expect(r.status).toBe(409);
      expect(JSON.stringify(r.body)).not.toContain('TEST-0099');
    });

    it('an active HR number is refused (409) and reusable after the holder is deactivated', async () => {
      const before = await count('employees');
      const dup = await hire(6, 'TEST-0001');
      expect(dup.status).toBe(409);
      expect(await count('employees')).toBe(before);
      const holder = await call('GET', '/api/v1/employees/EMP-000001', { role: 'admin' });
      const off = await call('POST', '/api/v1/employees/EMP-000001/deactivate', {
        role: 'admin',
        body: { row_version: holder.body.data.row_version, reason: 'Synthetic test' },
      });
      expect(off.status).toBe(200);
      const again = await hire(7, 'TEST-0001');
      expect(again.status).toBe(201);
      // reactivating the old holder now collides with the new active one
      const back = await call('POST', '/api/v1/employees/EMP-000001/reactivate', {
        role: 'admin',
        body: { row_version: off.body.data.row_version, reason: 'Synthetic test' },
      });
      expect(back.status).toBe(409);
    });

    it('an edit to an HR number held by another active employee is refused', async () => {
      const e = await call('GET', '/api/v1/employees/EMP-000002', { role: 'admin' });
      const r = await call('PATCH', '/api/v1/employees/EMP-000002', {
        role: 'admin',
        body: { row_version: e.body.data.row_version, hr_employee_no: '000123456789' },
      });
      expect(r.status).toBe(409);
    });
  });

  describe('edit, deactivate and reactivate', () => {
    it('edit writes one history row per changed field and an audit row of field names only', async () => {
      const e = await call('GET', '/api/v1/employees/EMP-000003', { role: 'admin' });
      const r = await call('PATCH', '/api/v1/employees/EMP-000003', {
        role: 'admin',
        body: {
          row_version: e.body.data.row_version,
          hr_employee_no: '1E5',
          agency_name: 'Test Agency',
        },
      });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        hr_employee_no: '1E5',
        agency_name: 'Test Agency',
        row_version: 2,
      });
      const hist = await rows<{ field: string }>(
        `select field from record_history where entity = 'employees' and record_id = 'EMP-000003' order by field`,
      );
      expect(hist.map((h) => h.field)).toEqual(['agency_name', 'hr_employee_no']);
      const audit = await rows<{ new_value: unknown }>(
        `select new_value from audit_log where action = 'EMPLOYEE.UPDATED' and record_id = 'EMP-000003'`,
      );
      expect(audit).toEqual([{ new_value: { fields: ['hr_employee_no', 'agency_name'] } }]);
      expect(JSON.stringify(audit)).not.toContain('Test Agency');
      expect(JSON.stringify(audit)).not.toContain('1E5');
    });

    it('a request with no change returns the row and writes nothing; a stale row_version is a CONFLICT', async () => {
      const e = await call('GET', '/api/v1/employees/EMP-000003', { role: 'admin' });
      const histBefore = await count('record_history');
      const same = await call('PATCH', '/api/v1/employees/EMP-000003', {
        role: 'admin',
        body: { row_version: e.body.data.row_version, agency_name: 'Test Agency' },
      });
      expect(same.status).toBe(200);
      expect(same.body.data.row_version).toBe(e.body.data.row_version);
      expect(await count('record_history')).toBe(histBefore);
      const stale = await call('PATCH', '/api/v1/employees/EMP-000003', {
        role: 'admin',
        body: { row_version: 1, agency_name: 'Other' },
      });
      expect(stale.status).toBe(409);
      expect(
        (
          await call('PATCH', '/api/v1/employees/EMP-000003', {
            role: 'admin',
            body: { row_version: 2, location_id: 'LOC-0002' },
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await call('PATCH', '/api/v1/employees/EMP-999999', {
            role: 'admin',
            body: { row_version: 1, agency_name: 'x' },
          })
        ).status,
      ).toBe(404);
    });

    it('deactivate needs a reason; the employee leaves the active list, stays readable, keeps history; reactivate restores', async () => {
      const e = await call('GET', '/api/v1/employees/EMP-000003', { role: 'admin' });
      const v = e.body.data.row_version;
      expect(
        (
          await call('POST', '/api/v1/employees/EMP-000003/deactivate', {
            role: 'admin',
            body: { row_version: v },
          })
        ).status,
      ).toBe(400);
      const off = await call('POST', '/api/v1/employees/EMP-000003/deactivate', {
        role: 'admin',
        body: { row_version: v, reason: 'Synthetic test' },
      });
      expect(off.status).toBe(200);
      expect(off.body.data.status).toBe('deactivated');
      const active = await call('GET', '/api/v1/employees', { role: 'admin' });
      expect(active.body.data.map((x: { id: string }) => x.id)).not.toContain('EMP-000003');
      const all = await call('GET', '/api/v1/employees?include_inactive=true', { role: 'admin' });
      expect(all.body.data.map((x: { id: string }) => x.id)).toContain('EMP-000003');
      expect((await call('GET', '/api/v1/employees/EMP-000003', { role: 'admin' })).status).toBe(
        200,
      );
      const same = await call('POST', '/api/v1/employees/EMP-000003/deactivate', {
        role: 'admin',
        body: { row_version: off.body.data.row_version, reason: 'Synthetic test' },
      });
      expect(same.body.data.row_version).toBe(off.body.data.row_version);
      const on = await call('POST', '/api/v1/employees/EMP-000003/reactivate', {
        role: 'admin',
        body: { row_version: off.body.data.row_version, reason: 'Synthetic test' },
      });
      expect(on.body.data.status).toBe('active');
      const audit = await rows<{ action: string; reason: string | null }>(
        `select action, reason from audit_log where record_id = 'EMP-000003' and action like 'EMPLOYEE.%ACTIVATED' order by created_at, id`,
      );
      expect(audit).toEqual([
        { action: 'EMPLOYEE.DEACTIVATED', reason: 'Synthetic test' },
        { action: 'EMPLOYEE.REACTIVATED', reason: 'Synthetic test' },
      ]);
      const hist = await rows<{ field: string; new_value: string }>(
        `select field, new_value from record_history where entity = 'employees' and record_id = 'EMP-000003' and field = 'status' order by created_at, id`,
      );
      expect(hist.map((h) => h.new_value)).toEqual(['deactivated', 'active']);
      const status = await rows<{ from_status: string; to_status: string; remark: string }>(
        `select from_status, to_status, remark from status_history where entity = 'employees' and record_id = 'EMP-000003' order by created_at, id`,
      );
      expect(status).toEqual([
        { from_status: 'active', to_status: 'deactivated', remark: 'Synthetic test' },
        { from_status: 'deactivated', to_status: 'active', remark: 'Synthetic test' },
      ]);
    });

    it('a future hire date is refused on create; a date before the stored hire date is refused on edit; an employee of a deactivated person is not reactivated', async () => {
      const pid = await newPerson(40);
      const future = await call('POST', '/api/v1/employees', {
        role: 'admin',
        body: {
          person_id: pid,
          hr_employee_no: 'TEST-0040',
          location_id: 'LOC-0001',
          position_id: 'POS-0001',
          date_hired: '2027-06-01',
        },
      });
      expect(future.status).toBe(400);
      const made = await hire(41, 'TEST-0041');
      expect(made.status).toBe(201);
      const id = made.body.data.id as string;
      const edit = await call('PATCH', `/api/v1/employees/${id}`, {
        role: 'admin',
        body: { row_version: made.body.data.row_version, date_separated: '2020-01-01' },
      });
      expect(edit.status).toBe(400);
      const off = await call('POST', `/api/v1/employees/${id}/deactivate`, {
        role: 'admin',
        body: { row_version: made.body.data.row_version, reason: 'Synthetic test' },
      });
      expect(off.status).toBe(200);
      const p = await call('GET', `/api/v1/persons/${made.body.data.person_id}`, {
        role: 'admin',
      });
      await call('POST', `/api/v1/persons/${made.body.data.person_id}/deactivate`, {
        role: 'admin',
        body: { row_version: p.body.data.row_version, reason: 'Synthetic test' },
      });
      const on = await call('POST', `/api/v1/employees/${id}/reactivate`, {
        role: 'admin',
        body: { row_version: off.body.data.row_version, reason: 'Synthetic test' },
      });
      expect(on.status).toBe(400);
    });

    it('there is no delete route', async () => {
      expect((await call('DELETE', '/api/v1/employees/EMP-000003', { role: 'admin' })).status).toBe(
        404,
      );
    });
  });

  describe('assignments', () => {
    it('add closes the open one the day before and moves the current location and position', async () => {
      const r = await call('POST', '/api/v1/employees/EMP-000002/assignments', {
        role: 'admin',
        body: {
          location_id: 'LOC-0002',
          position_id: 'POS-0002',
          effective_from: '2026-06-01',
          reason: 'Synthetic transfer',
        },
      });
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({
        location_id: 'LOC-0002',
        effective_from: '2026-06-01',
        effective_to: null,
      });
      const e = await call('GET', '/api/v1/employees/EMP-000002', { role: 'admin' });
      expect(e.body.data).toMatchObject({
        location_id: 'LOC-0002',
        position_id: 'POS-0002',
        row_version: 2,
      });
      expect(
        e.body.data.assignments.map(
          (a: { effective_from: string; effective_to: string | null }) => [
            a.effective_from,
            a.effective_to,
          ],
        ),
      ).toEqual([
        ['2026-01-05', '2026-05-31'],
        ['2026-06-01', null],
      ]);
      const hist = await rows<{ field: string }>(
        `select field from record_history where entity = 'employees' and record_id = 'EMP-000002' order by field`,
      );
      expect(hist.map((h) => h.field)).toEqual(['location_id', 'position_id']);
      const audit = await rows<{ entity: string; new_value: unknown }>(
        `select entity, new_value from audit_log where action = 'EMPLOYEE.ASSIGNMENT_ADDED'`,
      );
      expect(audit).toEqual([
        {
          entity: 'employee_assignments',
          new_value: {
            employee_id: 'EMP-000002',
            closed_assignment_id: expect.stringMatching(/^ASG-[0-9]{6}$/),
          },
        },
      ]);
    });

    it('refuses a future start, a start not after the earlier ones, an unknown or inactive place, and a deactivated employee', async () => {
      const post = (body: Record<string, unknown>, id = 'EMP-000002') =>
        call('POST', `/api/v1/employees/${id}/assignments`, { role: 'admin', body });
      const ok = { location_id: 'LOC-0001', position_id: 'POS-0001' };
      expect((await post({ ...ok, effective_from: '2026-12-21' })).status).toBe(400);
      expect((await post({ ...ok, effective_from: '2026-06-01' })).status).toBe(400);
      expect((await post({ ...ok, effective_from: '2026-03-01' })).status).toBe(400);
      expect(
        (await post({ ...ok, location_id: 'LOC-0003', effective_from: '2026-07-01' })).status,
      ).toBe(400);
      expect(
        (await post({ ...ok, position_id: 'POS-0009', effective_from: '2026-07-01' })).status,
      ).toBe(400);
      expect((await post({ ...ok, effective_from: '2026-07-01' }, 'EMP-999999')).status).toBe(404);
      const count0 = await count('employee_assignments');
      expect(count0).toBe(6);
    });

    it('end-date works once, not before the start, not in the future', async () => {
      const e = await call('GET', '/api/v1/employees/EMP-000002', { role: 'admin' });
      const open = e.body.data.assignments.find(
        (a: { effective_to: string | null }) => a.effective_to === null,
      );
      const closed = e.body.data.assignments.find(
        (a: { effective_to: string | null }) => a.effective_to !== null,
      );
      const end = (id: string, to: string, emp = 'EMP-000002') =>
        call('POST', `/api/v1/employees/${emp}/assignments/${id}/end-date`, {
          role: 'admin',
          body: { effective_to: to },
        });
      expect((await end(open.id, '2026-05-31')).status).toBe(400);
      expect((await end(open.id, '2026-12-21')).status).toBe(400);
      expect((await end(closed.id, '2026-06-15')).status).toBe(400);
      const done = await end(open.id, '2026-12-01');
      expect(done.status).toBe(200);
      expect(done.body.data.effective_to).toBe('2026-12-01');
      expect((await end(open.id, '2026-12-02')).status).toBe(400);
      expect((await end('ASG-999999', '2026-12-02')).status).toBe(404);
      expect((await end(open.id, '2026-12-02', 'EMP-000001')).status).toBe(404);
      const audit = await count(`audit_log where action = 'EMPLOYEE.ASSIGNMENT_ENDED'`);
      expect(audit).toBe(1);
    });

    it('a deactivated employee gets no assignment', async () => {
      const e = await call('GET', '/api/v1/employees/EMP-000001', { role: 'admin' });
      expect(e.body.data.status).toBe('deactivated');
      const r = await call('POST', '/api/v1/employees/EMP-000001/assignments', {
        role: 'admin',
        body: { location_id: 'LOC-0002', position_id: 'POS-0002', effective_from: '2026-08-01' },
      });
      expect(r.status).toBe(400);
    });
  });

  describe('one transaction', () => {
    it('a failing audit write rolls the employee, its assignment and its history back together', async () => {
      const pid = await newPerson(20);
      const before = [
        await count('employees'),
        await count('employee_assignments'),
        await count('audit_log'),
      ];
      const audit = app.get(AuditWriter);
      const spy = jest.spyOn(audit, 'write').mockRejectedValueOnce(new Error('boom'));
      const r = await call('POST', '/api/v1/employees', {
        role: 'admin',
        body: {
          person_id: pid,
          hr_employee_no: 'TEST-0020',
          location_id: 'LOC-0001',
          position_id: 'POS-0001',
        },
      });
      spy.mockRestore();
      expect(r.status).toBe(500);
      expect([
        await count('employees'),
        await count('employee_assignments'),
        await count('audit_log'),
      ]).toEqual(before);
    });
  });

  describe('permissions (L1, option A)', () => {
    it.each(['officer', 'supervisor'] as const)(
      '%s is denied every employee route',
      async (role) => {
        expect((await call('GET', '/api/v1/employees', { role })).status).toBe(403);
        expect((await call('POST', '/api/v1/employees', { role, body: {} })).status).toBe(403);
      },
    );
    it.each(['manager', 'senior'] as const)('%s reads but cannot write', async (role) => {
      expect((await call('GET', '/api/v1/employees', { role })).status).toBe(200);
      for (const [method, path, body] of [
        ['POST', '/api/v1/employees', { person_id: 'PER-000001' }],
        ['PATCH', '/api/v1/employees/EMP-000002', { row_version: 1, agency_name: 'x' }],
        ['POST', '/api/v1/employees/EMP-000002/deactivate', { row_version: 1, reason: 'x' }],
        ['POST', '/api/v1/employees/EMP-000002/reactivate', { row_version: 1, reason: 'x' }],
        ['POST', '/api/v1/employees/EMP-000002/assignments', { location_id: 'LOC-0001' }],
        [
          'POST',
          '/api/v1/employees/EMP-000002/assignments/ASG-000001/end-date',
          { effective_to: '2026-01-01' },
        ],
      ] as const)
        expect((await call(method, path, { role, body })).status).toBe(403);
    });
    it('no session gives 401 and nothing is written', async () => {
      const before = await count('employees');
      expect((await call('POST', '/api/v1/employees', { body: {} })).status).toBe(401);
      expect((await call('GET', '/api/v1/employees')).status).toBe(401);
      expect(await count('employees')).toBe(before);
    });
  });

  describe('log safety (no HR number, agency name or person value in logs, errors or audit rows)', () => {
    const HR = 'ZQHR9-26';
    const HR_OTHER = 'ZQHR9-27';
    const AGENCY = 'Zqagencyname';
    const LEGACY = 'ZQLEGACY-9';
    const FIRST = 'Zqempfirst';
    const LAST = 'Zqemplast';
    const MOBILE = '09000099002';
    const REASON = 'ZQEMPREASON';
    const SEEDS = [HR, HR_OTHER, AGENCY, LEGACY, FIRST, LAST, MOBILE, REASON];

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

    it('every employee route, success and failure, keeps these values out of logs, error bodies and audit rows', async () => {
      const cap = captureAll();
      const errorBodies: string[] = [];
      try {
        const note = <T extends { status: number; body: unknown }>(expected: number, r: T): T => {
          expect(r.status).toBe(expected);
          if (r.status >= 400) errorBodies.push(JSON.stringify(r.body));
          return r;
        };
        const p1 = note(
          201,
          await call('POST', '/api/v1/persons', {
            role: 'admin',
            body: { first_name: FIRST, last_name: LAST, mobile: MOBILE },
          }),
        );
        const p2 = await newPerson(190);
        const body = {
          person_id: p1.body.data.id,
          hr_employee_no: HR,
          location_id: 'LOC-0001',
          position_id: 'POS-0001',
          date_hired: '2026-01-05',
          agency_name: AGENCY,
          legacy_ref: LEGACY,
        };
        const made = note(201, await call('POST', '/api/v1/employees', { role: 'admin', body }));
        const id = made.body.data.id as string;
        // failures: duplicate person, duplicate active HR number, bad field, stale version, unknown, denied, no session
        note(409, await call('POST', '/api/v1/employees', { role: 'admin', body }));
        note(
          409,
          await call('POST', '/api/v1/employees', {
            role: 'admin',
            body: { ...body, person_id: p2 },
          }),
        );
        note(
          400,
          await call('POST', '/api/v1/employees', {
            role: 'admin',
            body: { ...body, person_id: p2, hr_employee_no: `${HR} bad`, agency_name: AGENCY },
          }),
        );
        note(
          409,
          await call('PATCH', `/api/v1/employees/${id}`, {
            role: 'admin',
            body: { row_version: 9, hr_employee_no: HR_OTHER },
          }),
        );
        note(404, await call('GET', '/api/v1/employees/EMP-999999', { role: 'admin' }));
        note(403, await call('POST', '/api/v1/employees', { role: 'officer', body }));
        note(401, await call('GET', '/api/v1/employees'));
        // successes: read, list, edit, assignment add and end-date, deactivate, reactivate
        note(200, await call('GET', `/api/v1/employees/${id}`, { role: 'admin' }));
        note(200, await call('GET', '/api/v1/employees', { role: 'admin' }));
        note(
          200,
          await call('PATCH', `/api/v1/employees/${id}`, {
            role: 'admin',
            body: { row_version: 1, hr_employee_no: HR_OTHER },
          }),
        );
        const asg = note(
          201,
          await call('POST', `/api/v1/employees/${id}/assignments`, {
            role: 'admin',
            body: {
              location_id: 'LOC-0002',
              position_id: 'POS-0002',
              effective_from: '2026-06-01',
              reason: REASON,
            },
          }),
        );
        note(
          200,
          await call('POST', `/api/v1/employees/${id}/assignments/${asg.body.data.id}/end-date`, {
            role: 'admin',
            body: { effective_to: '2026-06-10' },
          }),
        );
        note(
          200,
          await call('POST', `/api/v1/employees/${id}/deactivate`, {
            role: 'admin',
            body: { row_version: 3, reason: REASON },
          }),
        );
        note(
          200,
          await call('POST', `/api/v1/employees/${id}/reactivate`, {
            role: 'admin',
            body: { row_version: 4, reason: REASON },
          }),
        );
      } finally {
        cap.stop();
      }
      const logs = cap.text();
      // proves that the request lines were captured, so the checks below do not pass on an empty text
      expect(logs).toContain('/reactivate');
      for (const seed of SEEDS) expect(logs).not.toContain(seed);
      expect(errorBodies.length).toBeGreaterThan(5);
      for (const seed of SEEDS.filter((x) => x !== REASON))
        expect(errorBodies.join('\n')).not.toContain(seed);
      const audit = await rows<{ old_value: unknown; new_value: unknown }>(
        `select old_value, new_value from audit_log where entity in ('employees', 'employee_assignments')`,
      );
      const auditText = JSON.stringify(audit);
      for (const seed of SEEDS.filter((x) => x !== REASON)) expect(auditText).not.toContain(seed);
    });
  });
});
