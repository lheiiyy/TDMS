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

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];
const VIEWERS: readonly Role[] = ['senior', 'admin'];
const DENIED: readonly Role[] = ['officer', 'supervisor', 'manager'];

// FS-23 T4: the audit viewer GET /api/v1/audit (PERM-113) per role, paging, filters and AUDIT.VIEWED.
describe('Audit viewer HTTP API (integration, real PostgreSQL)', () => {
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

  async function get(path: string, role?: Role) {
    const headers: Record<string, string> = {};
    if (role) headers.cookie = cookies[role]!;
    const res = await fetch(`${base}${path}`, { headers });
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
  const count = async (where: string): Promise<number> =>
    (
      await db.prisma.$queryRawUnsafe<{ n: number }[]>(
        `select count(*)::int as n from audit_log where ${where}`,
      )
    )[0]!.n;
  /** Synthetic rows with known ids and times (explicit ids stay clear of the allocated AUD-000001 range). */
  const seedRows = async () => {
    const rows: [string, string, string, string, string, string][] = [
      // id, created_at, action, entity, record_id, user
      ['AUD-800001', '2026-12-01T00:00:00.000001Z', 'BRAND.A', 'brands', 'BRD-0001', 'admin'],
      ['AUD-800002', '2026-12-02T00:00:00.000000Z', 'BRAND.B', 'brands', 'BRD-0002', 'admin'],
      // three rows with the same instant: the id is the tiebreak
      ['AUD-800003', '2026-12-03T00:00:00.000000Z', 'REGION.A', 'regions', 'REG-0001', 'manager'],
      ['AUD-800004', '2026-12-03T00:00:00.000000Z', 'REGION.B', 'regions', 'REG-0002', 'manager'],
      ['AUD-800005', '2026-12-03T00:00:00.000000Z', 'REGION.C', 'regions', 'REG-0003', 'manager'],
      ['AUD-800006', '2026-12-04T00:00:00.000000Z', 'BRAND.A', 'brands', 'BRD-0001', 'senior'],
    ];
    for (const [id, at, action, entity, rec, who] of rows)
      await db.prisma.$executeRaw`
        insert into audit_log (id, action, entity, record_id, user_id, created_at)
        values (${id}, ${action}, ${entity}, ${rec}, ${users[who]!.id}, ${at}::timestamptz)`;
  };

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
    await seedRows();
  });
  afterAll(async () => {
    await app.close();
    await db.drop();
    if (saved.env === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = saved.env;
    if (saved.web === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = saved.web;
  });

  describe('who may read (PERM-113)', () => {
    it.each(VIEWERS)('%s gets the list in the envelope with the cursor page meta', async (role) => {
      const r = await get('/api/v1/audit?limit=2', role);
      expect(r.status).toBe(200);
      expect(r.body.ok).toBe(true);
      expect(r.body.data).toHaveLength(2);
      expect(r.body.meta.page).toMatchObject({
        mode: 'cursor',
        page_size: 2,
        has_more: true,
        total: null,
      });
      expect(Object.keys(r.body.data[0]).sort()).toEqual(
        [
          'action',
          'created_at',
          'entity',
          'hr_employee_no',
          'id',
          'new_value',
          'old_value',
          'reason',
          'record_id',
          'user_id',
        ].sort(),
      );
    });

    it.each(DENIED)(
      '%s gets FORBIDDEN, no rows, and a PERMISSION.DENIED audit row',
      async (role) => {
        const before = await count(
          `action = 'PERMISSION.DENIED' and user_id = '${users[role]!.id}'`,
        );
        const r = await get('/api/v1/audit', role);
        expect(r.status).toBe(403);
        expect(r.body.ok).toBe(false);
        expect(r.body.error.code).toBe('FORBIDDEN');
        expect(r.body.data).toBeUndefined();
        expect(await count(`action = 'PERMISSION.DENIED' and user_id = '${users[role]!.id}'`)).toBe(
          before + 1,
        );
      },
    );

    it('no session gives AUTH_REQUIRED', async () => {
      const r = await get('/api/v1/audit');
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('a role in the query is an unknown field, not a way to read', async () => {
      const r = await get('/api/v1/audit?role=admin', 'officer');
      expect(r.status).toBe(403);
    });
  });

  describe('paging', () => {
    it('newest first; pages by cursor have no gap and no duplicate, including equal instants', async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 10; i++) {
        const q: string = `/api/v1/audit?limit=2&from=2026-12-01T00:00:00.000Z&to=2026-12-10T00:00:00.000Z${
          cursor ? `&cursor=${cursor}` : ''
        }`;
        const r = await get(q, 'admin');
        expect(r.status).toBe(200);
        for (const row of r.body.data) seen.push(row.id);
        cursor = r.body.meta.page.next_cursor;
        if (!r.body.meta.page.has_more) break;
      }
      expect(seen).toEqual([
        'AUD-800006',
        'AUD-800005',
        'AUD-800004',
        'AUD-800003',
        'AUD-800002',
        'AUD-800001',
      ]);
      expect(new Set(seen).size).toBe(seen.length);
    });

    it('the last page has no next cursor', async () => {
      const r = await get('/api/v1/audit?limit=50&entity=brands', 'admin');
      expect(r.body.meta.page).toMatchObject({ has_more: false, next_cursor: null });
    });

    it('limit above 50 or a garbage cursor is VALIDATION', async () => {
      for (const q of ['limit=51', 'limit=0', 'cursor=garbage!', 'cursor=e30']) {
        const r = await get(`/api/v1/audit?${q}`, 'admin');
        expect(r.status).toBe(400);
        expect(r.body.error.code).toBe('VALIDATION');
      }
    });
  });

  describe('filters', () => {
    const ids = async (q: string): Promise<string[]> =>
      (await get(`/api/v1/audit?limit=50&${q}`, 'admin')).body.data.map(
        (x: { id: string }) => x.id,
      );
    it('entity', async () => {
      expect(await ids('entity=regions')).toEqual(['AUD-800005', 'AUD-800004', 'AUD-800003']);
    });
    it('record_id', async () => {
      expect(await ids('record_id=BRD-0001')).toEqual(['AUD-800006', 'AUD-800001']);
    });
    it('action', async () => {
      expect(await ids('action=REGION.B')).toEqual(['AUD-800004']);
    });
    it('user_id', async () => {
      expect(await ids(`user_id=${users.senior!.id}&entity=brands`)).toEqual(['AUD-800006']);
    });
    it('from and to', async () => {
      expect(
        await ids('from=2026-12-02T00:00:00.000Z&to=2026-12-03T00:00:00.000Z&entity=brands'),
      ).toEqual(['AUD-800002']);
      expect(
        await ids('from=2026-12-02T00:00:00.000Z&to=2026-12-03T00:00:00.000Z&entity=regions'),
      ).toEqual(['AUD-800005', 'AUD-800004', 'AUD-800003']);
    });
    it('two filters narrow together', async () => {
      expect(await ids('entity=brands&action=BRAND.A')).toEqual(['AUD-800006', 'AUD-800001']);
    });
    it('an unknown filter or a bad value is VALIDATION', async () => {
      for (const q of ['colour=red', 'from=yesterday', 'action=lower', 'entity=Bad%20One']) {
        const r = await get(`/api/v1/audit?${q}`, 'admin');
        expect(r.status).toBe(400);
        expect(r.body.error.code).toBe('VALIDATION');
      }
    });
    it('a value that looks like SQL is only a value', async () => {
      const r = await get(`/api/v1/audit?record_id=${encodeURIComponent("x' or '1'='1")}`, 'admin');
      expect(r.status).toBe(200);
      expect(r.body.data).toEqual([]);
    });
  });

  describe('viewing audit is itself audited (API-CONTRACT 6.11)', () => {
    it.each(VIEWERS)(
      '%s: each read writes one AUDIT.VIEWED row with filters and count only',
      async (role) => {
        const who = users[role]!;
        const before = await count(`action = 'AUDIT.VIEWED' and user_id = '${who.id}'`);
        const r = await get('/api/v1/audit?entity=regions&limit=2', role);
        expect(r.status).toBe(200);
        expect(await count(`action = 'AUDIT.VIEWED' and user_id = '${who.id}'`)).toBe(before + 1);
        const row = (
          await db.prisma.$queryRawUnsafe<
            { new_value: Record<string, unknown>; hr_employee_no: string; entity: string }[]
          >(
            `select new_value, hr_employee_no, entity from audit_log
           where action = 'AUDIT.VIEWED' and user_id = '${who.id}' order by id desc limit 1`,
          )
        )[0]!;
        expect(row.hr_employee_no).toBe(who.no);
        expect(row.entity).toBe('audit_log');
        expect(row.new_value).toEqual({
          filters: { entity: 'regions', limit: 2, paged: false },
          count: 2,
        });
      },
    );

    it('a refused read (VALIDATION or FORBIDDEN) writes no AUDIT.VIEWED row', async () => {
      const before = await count(`action = 'AUDIT.VIEWED'`);
      await get('/api/v1/audit?colour=red', 'admin');
      await get('/api/v1/audit', 'officer');
      expect(await count(`action = 'AUDIT.VIEWED'`)).toBe(before);
    });

    it('the audit rows of the viewer appear in later reads', async () => {
      await get('/api/v1/audit?limit=1', 'admin');
      const r = await get('/api/v1/audit?action=AUDIT.VIEWED&limit=1', 'admin');
      expect(r.body.data[0].action).toBe('AUDIT.VIEWED');
    });
  });
});
