import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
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

// FS-27a T4: the settings, lookups and holidays reads.
describe('settings, lookups and holidays reads (integration, real PostgreSQL)', () => {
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
  const auditCount = async (): Promise<number> =>
    (await db.prisma.$queryRaw<{ n: number }[]>`select count(*)::int as n from audit_log`)[0]!.n;

  beforeAll(async () => {
    await db.prisma.$executeRaw`
      insert into lookups (id, category, value, label, sort_order, is_system, is_active)
      values ('LKP-9001', 'synthetic_cat', 'a', 'Synthetic A', 1, false, true),
             ('LKP-9002', 'synthetic_cat', 'b', 'Synthetic B', 2, false, false)`;
    await db.prisma.$executeRaw`
      insert into holidays (id, date, name, scope, is_active)
      values ('HOL-900001', '2026-12-25', 'Synthetic Day', null, true),
             ('HOL-900002', '2026-12-30', 'Synthetic Off', null, false)`;
  });

  it('settings: Admin reads the list and one key with its history; unknown key is NOT_FOUND', async () => {
    const c = await as('admin');
    const list = await call('GET', '/api/v1/settings', { cookie: c });
    expect(list.status).toBe(200);
    const row = list.body.data.find((s: { key: string }) => s.key === 'CFG-001');
    expect(row.in_force.value).toBe('30');
    expect(Object.keys(row).sort()).toEqual(['group', 'in_force', 'key', 'value_type']);
    const one = await call('GET', '/api/v1/settings/CFG-001', { cookie: c });
    expect(one.status).toBe(200);
    expect(one.body.data.history).toHaveLength(1);
    expect(one.body.data.history[0].id).toBe(row.in_force.id);
    // a registered key with no approved value reads as "not set", never a default
    // CFG-105 is registered but this test seeds no value for it
    const unset = list.body.data.find((s: { key: string }) => s.key === 'CFG-105');
    expect(unset).toBeDefined();
    expect(unset.in_force).toBeNull();
    expect((await call('GET', '/api/v1/settings/CFG-999', { cookie: c })).status).toBe(404);
  });

  it('settings: every other role and no session are refused', async () => {
    for (const role of ROLES.filter((r) => r !== 'admin')) {
      const c = await as(role);
      expect((await call('GET', '/api/v1/settings', { cookie: c })).status).toBe(403);
      expect((await call('GET', '/api/v1/settings/CFG-001', { cookie: c })).status).toBe(403);
    }
    expect((await call('GET', '/api/v1/settings')).status).toBe(401);
  });

  it('lookups and holidays: Manager, Senior and Admin read; the other roles are refused', async () => {
    for (const role of ['manager', 'senior', 'admin']) {
      const c = await as(role);
      const cats = await call('GET', '/api/v1/lookups', { cookie: c });
      expect(cats.status).toBe(200);
      expect(cats.body.data).toContainEqual({ category: 'synthetic_cat', items: 2 });
      const items = await call('GET', '/api/v1/lookups/synthetic_cat', { cookie: c });
      expect(items.body.data.map((i: { id: string }) => i.id)).toEqual(['LKP-9001', 'LKP-9002']);
      const active = await call('GET', '/api/v1/lookups/synthetic_cat?active_only=true', {
        cookie: c,
      });
      expect(active.body.data.map((i: { id: string }) => i.id)).toEqual(['LKP-9001']);
      const hol = await call('GET', '/api/v1/holidays', { cookie: c });
      expect(hol.status).toBe(200);
      expect(hol.body.data.map((h: { id: string }) => h.id)).toEqual(['HOL-900001', 'HOL-900002']);
    }
    // The Officer and Supervisor view cells of PERM-061 are qualified and denied until the owning module slice.
    for (const role of ['officer', 'supervisor', 'storehead']) {
      const c = await as(role);
      for (const path of ['/api/v1/lookups', '/api/v1/lookups/synthetic_cat', '/api/v1/holidays'])
        expect((await call('GET', path, { cookie: c })).status).toBe(403);
    }
    expect((await call('GET', '/api/v1/holidays')).status).toBe(401);
  });

  it('holidays: filters work and a bad query is VALIDATION', async () => {
    const c = await as('admin');
    const some = await call('GET', '/api/v1/holidays?from=2026-12-26&active_only=false', {
      cookie: c,
    });
    expect(some.body.data.map((h: { id: string }) => h.id)).toEqual(['HOL-900002']);
    const act = await call('GET', '/api/v1/holidays?active_only=true', { cookie: c });
    expect(act.body.data.map((h: { id: string }) => h.id)).toEqual(['HOL-900001']);
    for (const q of ['from=nope', 'to=2026-13-40', 'x=1', 'active_only=maybe'])
      expect((await call('GET', `/api/v1/holidays?${q}`, { cookie: c })).status).toBe(400);
    expect((await call('GET', '/api/v1/lookups/synthetic_cat?x=1', { cookie: c })).status).toBe(
      400,
    );
  });

  it('these reads write no audit row and the routes have no write method', async () => {
    const c = await as('admin');
    const before = await auditCount();
    for (const path of [
      '/api/v1/settings',
      '/api/v1/settings/CFG-001',
      '/api/v1/lookups',
      '/api/v1/lookups/synthetic_cat',
      '/api/v1/holidays',
    ])
      await call('GET', path, { cookie: c });
    expect(await auditCount()).toBe(before);
    for (const [m, p] of [
      ['POST', '/api/v1/holidays'],
      ['PATCH', '/api/v1/settings/CFG-001'],
      ['DELETE', '/api/v1/lookups/synthetic_cat'],
    ] as const)
      expect((await call(m, p, { cookie: c, body: {} })).status).toBe(404);
  });
});
