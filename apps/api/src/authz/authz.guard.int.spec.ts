import 'reflect-metadata';
import { Body, Controller, Get, Post, Req, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import type { AuthRequest } from '../auth/auth-http.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { permissionMatrixSeed } from './permission-matrix.seed.js';
import { Perm } from './perm.decorator.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';

/** Test-only routes: PERM-014 (officer deny, supervisor allow), PERM-011 (officer own), one with no marker. */
@Controller('probe-authz')
class ProbeController {
  @Get('reassign')
  @Perm('PERM-014')
  reassign(): { ok: boolean } {
    return { ok: true };
  }
  @Post('edit')
  @Perm('PERM-011')
  edit(@Body() body: unknown, @Req() req: AuthRequest): { scope?: string; body: unknown } {
    return { scope: req.authScopeKind, body };
  }
  @Get('unmarked')
  unmarked(): { ok: boolean } {
    return { ok: true };
  }
}

// FS-18 request item 2: the permission guard on top of the session gate.
describe('AuthzGuard (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const hasher = new Argon2idHasher();
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};

  const setting = (key: string, value: string, n: number) =>
    db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values (${'SET-90000' + n}, ${key}, ${value}, 'integer', 'security', '2026-01-01', null)`;

  async function call(
    method: string,
    path: string,
    opts: { body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...opts.headers };
    if (method !== 'GET') headers['x-tdms-csrf'] = '1';
    if (opts.cookie) headers.cookie = opts.cookie;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  }
  const signIn = async (role: string): Promise<string> => {
    const r = await call('POST', '/api/v1/auth/sign-in', {
      body: { hr_employee_no: users[role]!.no, password: GOOD },
    });
    return r.headers.get('set-cookie')!.split(';')[0]!;
  };

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    await setting('CFG-001', '30', 1);
    await setting('CFG-002', '3', 2);
    await setting('CFG-003', '10', 3);
    const hash = await hasher.hash(GOOD);
    let n = 0;
    for (const role of ['officer', 'supervisor', 'admin', 'storehead']) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `92${String(n).padStart(4, '0')}`;
      users[role] = { id, no };
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${no}, ${'Synthetic ' + id}, ${role}, ${hash})`;
    }
    const uow = new UnitOfWork(db.prisma);
    await new SeedRunner('test', (fn) => uow.run(fn)).run([
      permissionMatrixSeed(new IdService(new IdCounterRepository())),
    ]);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    })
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

  const auditRows = async (): Promise<number> =>
    Number(
      (
        await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(
          `select count(*) n from audit_log where action = 'PERMISSION.DENIED'`,
        )
      )[0]!.n,
    );

  it('an allowed role gets 200', async () => {
    const r = await call('GET', '/probe-authz/reassign', { cookie: await signIn('supervisor') });
    expect(r.status).toBe(200);
  });

  it('a denied role gets FORBIDDEN 403 and one audit row is written', async () => {
    const before = await auditRows();
    const r = await call('GET', '/probe-authz/reassign', { cookie: await signIn('officer') });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('FORBIDDEN');
    expect(await auditRows()).toBe(before + 1);
    const row = (
      await db.prisma.$queryRawUnsafe<{ user_id: string; record_id: string }[]>(
        `select user_id, record_id from audit_log where action = 'PERMISSION.DENIED' order by id desc limit 1`,
      )
    )[0]!;
    expect(row).toEqual({ user_id: users.officer!.id, record_id: 'PERM-014' });
  });

  it('no session gives AUTH_REQUIRED 401 and no audit row', async () => {
    const before = await auditRows();
    const r = await call('GET', '/probe-authz/reassign');
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('AUTH_REQUIRED');
    expect(await auditRows()).toBe(before);
  });

  it('a role named in the body, a header or a query value is ignored; the session role decides', async () => {
    const cookie = await signIn('officer');
    const r = await call('GET', '/probe-authz/reassign?role=supervisor&role_code=admin', {
      cookie,
      headers: { 'x-role': 'admin', 'x-tdms-role': 'admin' },
    });
    expect(r.status).toBe(403);
    const w = await call('POST', '/probe-authz/edit', { cookie, body: { role: 'admin' } });
    expect(w.status).toBe(201);
    expect(w.body.scope).toBe('own');
  });

  it('a role with no matrix row (Store Head) is denied', async () => {
    const r = await call('GET', '/probe-authz/reassign', { cookie: await signIn('storehead') });
    expect(r.status).toBe(403);
  });

  it('a route with no marker is refused, even for Admin', async () => {
    const r = await call('GET', '/probe-authz/unmarked', { cookie: await signIn('admin') });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('FORBIDDEN');
  });

  it('a user who must change the password is refused on a PERM route', async () => {
    await db.prisma
      .$executeRaw`update users set must_change_password = true where id = ${users.supervisor!.id}`;
    const r = await call('GET', '/probe-authz/reassign', { cookie: await signIn('supervisor') });
    expect(r.status).toBe(403);
    await db.prisma
      .$executeRaw`update users set must_change_password = false where id = ${users.supervisor!.id}`;
  });

  it('a later matrix row takes effect on the next request (no cache)', async () => {
    const cookie = await signIn('officer');
    expect((await call('GET', '/probe-authz/reassign', { cookie })).status).toBe(403);
    await db.prisma.$executeRaw`
      insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from)
      values ('RPM-900001', 'officer', 'PERM-014', 'all', 'allow', '2026-12-19T00:00:00Z')`;
    expect((await call('GET', '/probe-authz/reassign', { cookie })).status).toBe(200);
  });
});
