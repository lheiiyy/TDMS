import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { usersReadRules } from '@tdms/shared';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';

// Synthetic values only.
const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin', 'storehead'] as const;

// FS-27a T3: the Admin users reads.
describe('admin users reads (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const hasher = new Argon2idHasher();
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};

  async function call(
    method: string,
    path: string,
    opts: { body?: unknown; cookie?: string } = {},
  ) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (method !== 'GET') headers['x-tdms-csrf'] = '1';
    if (opts.cookie) headers.cookie = opts.cookie;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  }
  const signIn = (no: string) =>
    call('POST', '/api/v1/auth/sign-in', { body: { hr_employee_no: no, password: GOOD } });
  const cookieOf = (r: { headers: Headers }): string => r.headers.get('set-cookie')!.split(';')[0]!;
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
    const hash = await hasher.hash(GOOD);
    let n = 0;
    for (const role of ROLES) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `93${String(n).padStart(4, '0')}`;
      users[role] = { id, no };
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${no}, ${'Synthetic ' + id}, ${role}, ${hash})`;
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
  });
  afterAll(async () => {
    await app.close();
    await db.drop();
    if (saved.env === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = saved.env;
    if (saved.web === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = saved.web;
  });

  const as = async (role: string) => cookieOf(await signIn(users[role]!.no));

  it('Admin lists users with only the allow-listed fields; paging is stable', async () => {
    const c = await as('admin');
    const first = await call('GET', '/api/v1/admin/users?limit=2', { cookie: c });
    expect(first.status).toBe(200);
    expect(first.body.data).toHaveLength(2);
    expect(first.body.meta.page.has_more).toBe(true);
    const seen: string[] = first.body.data.map((u: { id: string }) => u.id);
    let cursor: string | null = first.body.meta.page.next_cursor;
    while (cursor) {
      const next = await call('GET', `/api/v1/admin/users?limit=2&cursor=${cursor}`, { cookie: c });
      seen.push(...next.body.data.map((u: { id: string }) => u.id));
      cursor = next.body.meta.page.next_cursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(ROLES.length);
    for (const u of first.body.data)
      expect(Object.keys(u).sort()).toEqual([...usersReadRules.USER_VIEW_FIELDS].sort());
    expect(JSON.stringify(first.body)).not.toMatch(
      /password_hash|argon2|"email"|failed_attempts|cooldown|token/,
    );
  });

  it('Admin reads one user; unknown and malformed ids give NOT_FOUND', async () => {
    const c = await as('admin');
    const ok = await call('GET', `/api/v1/admin/users/${users.officer!.id}`, { cookie: c });
    expect(ok.status).toBe(200);
    expect(ok.body.data.id).toBe(users.officer!.id);
    expect(ok.body.data.role_code).toBe('officer');
    expect((await call('GET', '/api/v1/admin/users/USR-9999', { cookie: c })).status).toBe(404);
    expect((await call('GET', '/api/v1/admin/users/not-an-id', { cookie: c })).status).toBe(404);
  });

  it('a bad query is VALIDATION', async () => {
    const c = await as('admin');
    for (const q of ['limit=0', 'limit=51', 'cursor=abc', 'role=admin'])
      expect((await call('GET', `/api/v1/admin/users?${q}`, { cookie: c })).status).toBe(400);
  });

  it('every other role and no session are refused', async () => {
    for (const role of ROLES.filter((r) => r !== 'admin')) {
      const c = await as(role);
      expect((await call('GET', '/api/v1/admin/users', { cookie: c })).status).toBe(403);
      expect(
        (await call('GET', `/api/v1/admin/users/${users.officer!.id}`, { cookie: c })).status,
      ).toBe(403);
    }
    expect((await call('GET', '/api/v1/admin/users')).status).toBe(401);
  });

  it('a read writes no audit row', async () => {
    const cookie = await as('admin');
    const before = await db.prisma.$queryRaw<
      { n: number }[]
    >`select count(*)::int as n from audit_log`;
    await call('GET', '/api/v1/admin/users', { cookie });
    const after = await db.prisma.$queryRaw<
      { n: number }[]
    >`select count(*)::int as n from audit_log`;
    // sign-in itself may audit; compare only the reads' own actions
    const rows = await db.prisma.$queryRaw<
      { n: number }[]
    >`select count(*)::int as n from audit_log where action like 'USER.%' or action like 'ADMIN.%'`;
    expect(after[0]!.n - before[0]!.n).toBe(0);
    expect(rows[0]!.n).toBe(0);
  });
});
