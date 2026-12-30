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

// FS-40-SETTINGSEED T4: PUT /api/v1/settings/:key (settings.set, PERM-112).
describe('settings write route (integration, real PostgreSQL)', () => {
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
  const put = (key: string, body: unknown, cookie?: string) =>
    call('PUT', `/api/v1/settings/${key}`, { body, cookie });
  const auditCount = async (): Promise<number> =>
    (
      await db.prisma.$queryRaw<
        { n: number }[]
      >`select count(*)::int as n from audit_log where action = 'SETTING.CHANGED'`
    )[0]!.n;
  const head = async (key: string) =>
    (
      await db.prisma.$queryRaw<
        { id: string; value: string }[]
      >`select id, value from settings where setting_key = ${key} order by effective_from desc limit 1`
    )[0]!;

  it('Admin sets a value for a key that has no row (first version) and an audit row is written', async () => {
    const c = await as('admin');
    const before = await auditCount();
    const r = await put('CFG-093', { value: '14', effective_from: '2026-12-20' }, c);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({
      setting_key: 'CFG-093',
      value: '14',
      effective_from: '2026-12-20',
      supersedes_id: null,
      set_by: users.admin!.id,
    });
    expect(await auditCount()).toBe(before + 1);
  });

  it('Admin changes it: the new version supersedes the head, with a reason', async () => {
    const c = await as('admin');
    const h = await head('CFG-093');
    const r = await put(
      'CFG-093',
      { value: '10', effective_from: '2026-12-21', supersedes_id: h.id, reason: 'Less storage' },
      c,
    );
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ value: '10', supersedes_id: h.id, reason: 'Less storage' });
    const one = await call('GET', '/api/v1/settings/CFG-093', { cookie: c });
    // the new version starts tomorrow (the fixed clock is 2026-12-20): 14 stays in force until then
    expect(one.body.data.in_force.value).toBe('14');
    expect(one.body.data.history).toHaveLength(2);
  });

  it('a stale supersedes_id gives CONFLICT and writes nothing', async () => {
    const c = await as('admin');
    const before = await auditCount();
    const r = await put(
      'CFG-093',
      { value: '9', effective_from: '2026-12-22', supersedes_id: null },
      c,
    );
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');
    expect(await auditCount()).toBe(before);
    expect((await head('CFG-093')).value).toBe('10');
  });

  it('refuses a back-dated or not-later effective date, a bad value, an unknown key and an unknown field', async () => {
    const c = await as('admin');
    const h = await head('CFG-093');
    const before = await auditCount();
    const back = await put(
      'CFG-093',
      { value: '9', effective_from: '2026-12-01', supersedes_id: h.id },
      c,
    );
    expect(back.status).toBe(400);
    expect(back.body.error.code).toBe('VALIDATION');
    const notLater = await put(
      'CFG-093',
      { value: '9', effective_from: '2026-12-21', supersedes_id: h.id },
      c,
    );
    expect(notLater.status).toBe(400);
    const bad = await put(
      'CFG-093',
      { value: 'abc', effective_from: '2026-12-25', supersedes_id: h.id },
      c,
    );
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION');
    const unknownKey = await put('CFG-999', { value: '1', effective_from: '2026-12-25' }, c);
    expect(unknownKey.status).toBe(400);
    expect(unknownKey.body.error.code).toBe('VALIDATION');
    const extra = await put(
      'CFG-093',
      { value: '9', effective_from: '2026-12-25', supersedes_id: h.id, set_by: 'USR-0001' },
      c,
    );
    expect(extra.status).toBe(400);
    expect(extra.body.error.code).toBe('VALIDATION');
    const noDate = await put('CFG-093', { value: '9' }, c);
    expect(noDate.status).toBe(400);
    expect(await auditCount()).toBe(before);
    expect((await head('CFG-093')).value).toBe('10');
  });

  it.each(['reason', 'value'])(
    'a NUL character in %s is refused with VALIDATION',
    async (field) => {
      const c = await as('admin');
      const h = await head('CFG-093');
      const before = await auditCount();
      const r = await put(
        'CFG-093',
        {
          value: '9',
          effective_from: '2026-12-25',
          supersedes_id: h.id,
          [field]: '9\u0000',
        },
        c,
      );
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION');
      expect(r.body.error.fields).toEqual([
        expect.objectContaining({ path: field, code: 'FORMAT' }),
      ]);
      expect(await auditCount()).toBe(before);
    },
  );

  it('a pending future version is history[0], and superseding it (not the value in force) is accepted', async () => {
    const c = await as('admin');
    const one = await call('GET', '/api/v1/settings/CFG-093', { cookie: c });
    const { in_force, history } = one.body.data;
    expect(history[0].id).not.toBe(in_force.id);
    const next = { value: '11', effective_from: '2026-12-26' };
    const stale = await put('CFG-093', { ...next, supersedes_id: in_force.id }, c);
    expect(stale.status).toBe(409);
    const ok = await put('CFG-093', { ...next, supersedes_id: history[0].id }, c);
    expect(ok.status).toBe(200);
    const again = await call('GET', '/api/v1/settings/CFG-093', { cookie: c });
    expect(again.body.data.history[0].id).toBe(ok.body.data.id);
    expect(again.body.data.in_force.id).toBe(in_force.id);
  });

  it.each(['officer', 'supervisor', 'manager', 'senior', 'storehead'])(
    '%s is refused and nothing is written',
    async (role) => {
      const before = await auditCount();
      const r = await put('CFG-105', { value: '5', effective_from: '2026-12-25' }, await as(role));
      expect(r.status).toBe(403);
      expect(await auditCount()).toBe(before);
    },
  );

  it('a request without a session is refused', async () => {
    const r = await put('CFG-105', { value: '5', effective_from: '2026-12-25' });
    expect(r.status).toBe(401);
  });
});
