import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../app.module.js';
import { Argon2idHasher } from '../../auth/password-hasher.js';
import { permissionMatrixSeed } from '../../authz/permission-matrix.seed.js';
import { IdCounterRepository } from '../../database/id-counter.repository.js';
import { IdService } from '../../database/id.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { SeedRunner } from '../../database/seed/seed-runner.js';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { configureApp } from '../../observability/configure-app.js';
import { Clock, FixedClock } from '../../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];
/** PERM-061 in the FS-18 matrix: O and S deny (their V cell), M, Sr and A allow. */
const WRITERS: readonly Role[] = ['manager', 'senior', 'admin'];

// FS-28 T5: the brands HTTP API per endpoint and per role from the FS-18 seed (request items 1, 2 and 4).
describe('Brands HTTP API (integration, real PostgreSQL)', () => {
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

  async function call(
    method: string,
    path: string,
    opts: { body?: unknown; role?: Role; cookie?: string } = {},
  ) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (method !== 'GET') headers['x-tdms-csrf'] = '1';
    const cookie = opts.cookie ?? (opts.role ? cookies[opts.role] : undefined);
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
  const version = async (id: string): Promise<number> =>
    (
      await db.prisma.$queryRawUnsafe<{ row_version: number }[]>(
        `select row_version from brands where id = '${id}'`,
      )
    )[0]!.row_version;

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

  describe('create (POST /api/v1/brands, PERM-061)', () => {
    it('Manager creates a brand: 201, the envelope, the DTO and one audit row with the user', async () => {
      const r = await call('POST', '/api/v1/brands', {
        role: 'manager',
        body: { code: 'FIG', name: 'Figaro', colour: '#AA0011' },
      });
      expect(r.status).toBe(201);
      expect(r.body.ok).toBe(true);
      expect(r.body.data).toMatchObject({
        id: 'BRD-0001',
        code: 'FIG',
        name: 'Figaro',
        colour: '#AA0011',
        status: 'active',
        row_version: 1,
        updated_by_name: 'Synthetic manager',
      });
      expect(r.body.meta).toMatchObject({ server_date: '2026-12-20', api_version: 1 });
      expect(
        await count(
          `audit_log where action = 'MASTER.BRAND.CREATED' and record_id = 'BRD-0001'
           and user_id = '${users.manager!.id}' and hr_employee_no = '${users.manager!.no}'`,
        ),
      ).toBe(1);
    });

    it.each(WRITERS)('%s may create', async (role) => {
      const code = `W${role.slice(0, 3).toUpperCase()}`;
      const r = await call('POST', '/api/v1/brands', {
        role,
        body: { code, name: `Brand ${role}` },
      });
      expect(r.status).toBe(201);
    });

    it.each(['officer', 'supervisor'] as const)(
      '%s is refused with FORBIDDEN 403, a PERMISSION.DENIED audit row and nothing created',
      async (role) => {
        const brands = await count('brands');
        const denied = await count(`audit_log where action = 'PERMISSION.DENIED'`);
        const r = await call('POST', '/api/v1/brands', { role, body: { code: 'NO', name: 'No' } });
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe('FORBIDDEN');
        expect(await count('brands')).toBe(brands);
        expect(await count(`audit_log where action = 'PERMISSION.DENIED'`)).toBe(denied + 1);
      },
    );

    it('no session gives AUTH_REQUIRED 401', async () => {
      const r = await call('POST', '/api/v1/brands', { body: { code: 'NO', name: 'No' } });
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('a write without the CSRF header is refused', async () => {
      const res = await fetch(`${base}/api/v1/brands`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookies.admin! },
        body: JSON.stringify({ code: 'CS', name: 'Csrf' }),
      });
      expect(res.status).toBe(403);
      expect(await count(`brands where code = 'CS'`)).toBe(0);
    });

    it('validation: bad code, bad colour, unknown field, missing name give VALIDATION 400 with fields', async () => {
      const cases: [unknown, string[]][] = [
        [{ code: 'fig', name: 'X' }, ['code:FORMAT']],
        [{ code: 'TOOLONGCODE1', name: 'X' }, ['code:LENGTH']],
        [{ code: 'CC', name: 'X', colour: 'red' }, ['colour:FORMAT']],
        [{ code: 'CC', name: 'X', status: 'inactive' }, ['status:UNKNOWN_FIELD']],
        [{ code: 'CC' }, ['name:REQUIRED']],
        [{ code: 'CC', name: 'x'.repeat(81) }, ['name:LENGTH']],
      ];
      for (const [body, want] of cases) {
        const r = await call('POST', '/api/v1/brands', { role: 'admin', body });
        expect({ body, status: r.status, code: r.body.error.code }).toEqual({
          body,
          status: 400,
          code: 'VALIDATION',
        });
        expect(
          r.body.error.fields.map((f: { path: string; code: string }) => `${f.path}:${f.code}`),
        ).toEqual(want);
      }
    });

    it('a duplicate code (any case) or active name gives VALIDATION 400 on that field', async () => {
      const dupCode = await call('POST', '/api/v1/brands', {
        role: 'admin',
        body: { code: 'FIG', name: 'Another' },
      });
      expect(dupCode.status).toBe(400);
      expect(dupCode.body.error.fields).toEqual([
        { path: 'code', code: 'VALUE', message: 'Already in use.' },
      ]);
      const dupName = await call('POST', '/api/v1/brands', {
        role: 'admin',
        body: { code: 'FG2', name: 'Figaro' },
      });
      expect(dupName.status).toBe(400);
      expect(dupName.body.error.fields[0]).toMatchObject({ path: 'name', code: 'VALUE' });
      // FS-29 S9: the name is trimmed and compared without regard to case
      const dupCase = await call('POST', '/api/v1/brands', {
        role: 'admin',
        body: { code: 'FG3', name: '  fIGARO ' },
      });
      expect(dupCase.status).toBe(400);
      expect(dupCase.body.error.fields[0]).toMatchObject({ path: 'name', code: 'VALUE' });
    });

    it('stores the trimmed name (FS-29 S9)', async () => {
      const r = await call('POST', '/api/v1/brands', {
        role: 'admin',
        body: { code: 'TRM', name: '  Trimmed Brand  ' },
      });
      expect(r.status).toBe(201);
      expect(r.body.data.name).toBe('Trimmed Brand');
    });
  });

  describe('list and get (session-only, every signed-in role)', () => {
    it.each(ROLES)('%s may list and get', async (role) => {
      const list = await call('GET', '/api/v1/brands', { role });
      expect(list.status).toBe(200);
      expect(list.body.data.length).toBeGreaterThan(0);
      const one = await call('GET', '/api/v1/brands/BRD-0001', { role });
      expect(one.status).toBe(200);
      expect(one.body.data).toMatchObject({ id: 'BRD-0001', code: 'FIG' });
    });

    it('no session gives AUTH_REQUIRED 401 on both reads', async () => {
      expect((await call('GET', '/api/v1/brands')).status).toBe(401);
      expect((await call('GET', '/api/v1/brands/BRD-0001')).status).toBe(401);
    });

    it('a user who must change the password is refused (FORBIDDEN)', async () => {
      await db.prisma
        .$executeRaw`update users set must_change_password = true where id = ${users.officer!.id}`;
      const r = await call('GET', '/api/v1/brands', { role: 'officer' });
      expect(r.status).toBe(403);
      await db.prisma
        .$executeRaw`update users set must_change_password = false where id = ${users.officer!.id}`;
    });

    it('pages by cursor with meta.page; next_cursor walks to the end', async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const q: string = `/api/v1/brands?page_size=2${cursor ? `&cursor=${cursor}` : ''}`;
        const r = await call('GET', q, { role: 'officer' });
        expect(r.status).toBe(200);
        expect(r.body.meta.page).toMatchObject({ mode: 'cursor', page_size: 2, total: null });
        seen.push(...r.body.data.map((b: { id: string }) => b.id));
        cursor = r.body.meta.page.next_cursor;
        expect(r.body.meta.page.has_more).toBe(cursor !== null);
        pages += 1;
      } while (cursor && pages < 10);
      expect(seen).toEqual([...seen].sort());
      expect(seen.length).toBe(await count(`brands where status = 'active'`));
    });

    it('a bad query gives VALIDATION 400', async () => {
      for (const q of ['page_size=0', 'page_size=51', 'status=closed', 'cursor=x', 'sort=name']) {
        const r = await call('GET', `/api/v1/brands?${q}`, { role: 'admin' });
        expect({ q, status: r.status }).toEqual({ q, status: 400 });
      }
    });
  });

  describe('update, deactivate, reactivate (PERM-061, row_version)', () => {
    it('Senior updates name and colour; the code cannot be sent', async () => {
      const r = await call('PATCH', '/api/v1/brands/BRD-0001', {
        role: 'senior',
        body: { row_version: 1, name: 'Figaro Coffee', colour: '' },
      });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ name: 'Figaro Coffee', colour: null, row_version: 2 });
      const code = await call('PATCH', '/api/v1/brands/BRD-0001', {
        role: 'senior',
        body: { row_version: 2, code: 'NEW' },
      });
      expect(code.status).toBe(400);
      expect(code.body.error.fields[0]).toMatchObject({ path: 'code', code: 'UNKNOWN_FIELD' });
    });

    it('a stale row_version gives CONFLICT 409 with current {row_version, updated_by_name, updated_at}', async () => {
      const r = await call('PATCH', '/api/v1/brands/BRD-0001', {
        role: 'admin',
        body: { row_version: 1, name: 'Stale' },
      });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('CONFLICT');
      expect(Object.keys(r.body.error.current).sort()).toEqual([
        'row_version',
        'updated_at',
        'updated_by_name',
      ]);
      expect(r.body.error.current).toMatchObject({
        row_version: 2,
        updated_by_name: 'Synthetic senior',
      });
    });

    it('a missing row_version gives VALIDATION 400', async () => {
      const r = await call('PATCH', '/api/v1/brands/BRD-0001', {
        role: 'admin',
        body: { name: 'No version' },
      });
      expect(r.status).toBe(400);
      expect(r.body.error.fields[0]).toMatchObject({ path: 'row_version', code: 'REQUIRED' });
      const d = await call('POST', '/api/v1/brands/BRD-0001/deactivate', {
        role: 'admin',
        body: {},
      });
      expect(d.status).toBe(400);
    });

    it.each(['officer', 'supervisor'] as const)(
      '%s is refused on update, deactivate and reactivate and nothing changes',
      async (role) => {
        const v = await version('BRD-0001');
        for (const [method, path] of [
          ['PATCH', '/api/v1/brands/BRD-0001'],
          ['POST', '/api/v1/brands/BRD-0001/deactivate'],
          ['POST', '/api/v1/brands/BRD-0001/reactivate'],
        ] as const) {
          const r = await call(method, path, { role, body: { row_version: v, name: 'X' } });
          expect({ path, status: r.status }).toEqual({ path, status: 403 });
        }
        expect(await version('BRD-0001')).toBe(v);
      },
    );

    it('no session gives 401 on update, deactivate and reactivate', async () => {
      for (const [method, path] of [
        ['PATCH', '/api/v1/brands/BRD-0001'],
        ['POST', '/api/v1/brands/BRD-0001/deactivate'],
        ['POST', '/api/v1/brands/BRD-0001/reactivate'],
      ] as const)
        expect((await call(method, path, { body: { row_version: 1 } })).status).toBe(401);
    });

    it('Admin deactivates with a reason, the list hides it, then reactivates; both are audited', async () => {
      const off = await call('POST', '/api/v1/brands/BRD-0001/deactivate', {
        role: 'admin',
        body: { row_version: 2, reason: 'Rebrand' },
      });
      expect(off.status).toBe(200);
      expect(off.body.data).toMatchObject({ status: 'inactive', row_version: 3 });
      expect(
        await count(
          `audit_log where action = 'MASTER.BRAND.DEACTIVATED' and record_id = 'BRD-0001' and reason = 'Rebrand'`,
        ),
      ).toBe(1);
      const active = await call('GET', '/api/v1/brands?page_size=50', { role: 'officer' });
      expect(active.body.data.map((b: { id: string }) => b.id)).not.toContain('BRD-0001');
      const inactive = await call('GET', '/api/v1/brands?status=inactive', { role: 'officer' });
      expect(inactive.body.data.map((b: { id: string }) => b.id)).toEqual(['BRD-0001']);
      const on = await call('POST', '/api/v1/brands/BRD-0001/reactivate', {
        role: 'manager',
        body: { row_version: 3 },
      });
      expect(on.status).toBe(200);
      expect(on.body.data).toMatchObject({ status: 'active', row_version: 4 });
      expect(
        await count(
          `audit_log where action = 'MASTER.BRAND.REACTIVATED' and record_id = 'BRD-0001'`,
        ),
      ).toBe(1);
    });

    it('an unknown brand id gives NOT_FOUND 404 in the envelope', async () => {
      const r = await call('GET', '/api/v1/brands/BRD-9999', { role: 'admin' });
      expect(r.status).toBe(404);
      expect(r.body.ok).toBe(false);
      expect(r.body.error.code).toBe('NOT_FOUND');
    });

    it('there is no delete route', async () => {
      const r = await call('DELETE', '/api/v1/brands/BRD-0001', { role: 'admin' });
      expect(r.status).toBe(404);
      expect(await count(`brands where id = 'BRD-0001'`)).toBe(1);
    });
  });
});
