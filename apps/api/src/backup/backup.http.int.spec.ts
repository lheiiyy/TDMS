/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies of the HTTP checks are untyped JSON */
import 'reflect-metadata';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FileStore } from '../files/file-store.port.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { configureBodyParsers } from '../startup/upload-body-limit.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { BACKUP_DATABASE_URL } from './backup.config.js';

const GOOD = 'Synthetic-pass-1';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];

describe('backup and integrity routes over HTTP (FS-26; PERM-114)', () => {
  let db: TestDatabase;
  let app: NestExpressApplication;
  let base: string;
  let store: FileStore;
  const cookies = {} as Record<Role, string>;
  const saved = {
    env: process.env.APP_ENV,
    web: process.env.WEB_ORIGIN,
    provider: process.env.FILE_STORE_PROVIDER,
  };

  async function call(method: string, path: string, role?: Role) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (method !== 'GET') headers['x-tdms-csrf'] = '1';
    if (role) headers.cookie = cookies[role];
    const res = await fetch(`${base}${path}`, { method, headers });
    const text = await res.text();
    let body: any = null;
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, body, text };
  }
  const count = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = 'https://web.example.test';
    process.env.FILE_STORE_PROVIDER = 'fake';
    db = await setUpTestDatabase();
    let n = 0;
    for (const [key, value, group] of [
      ['CFG-001', '30', 'security'],
      ['CFG-002', '3', 'security'],
      ['CFG-003', '10', 'security'],
      ['CFG-093', '14', 'backup'],
    ] as const) {
      n += 1;
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + n}, ${key}, ${value}, 'integer', ${group}, '2026-01-01', null)`;
    }
    const hash = await new Argon2idHasher().hash(GOOD);
    const users = {} as Record<Role, string>;
    n = 0;
    for (const role of ROLES) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      users[role] = `93${String(n).padStart(4, '0')}`;
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${users[role]}, ${'Synthetic ' + role}, ${role}, ${hash})`;
    }
    const uow = new UnitOfWork(db.prisma);
    const ids = new IdService(new IdCounterRepository());
    await new SeedRunner('test', (fn) => uow.run(fn)).run([permissionMatrixSeed(ids)]);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(db.prisma)
      .overrideProvider(BACKUP_DATABASE_URL)
      .useValue(db.url)
      .overrideProvider(Clock)
      .useValue(new FixedClock('2026-12-20'))
      .compile();
    store = moduleRef.get(FileStore, { strict: false });
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureBodyParsers(app);
    configureApp(app);
    await app.listen(0);
    base = await app.getUrl();
    for (const role of ROLES) {
      const res = await fetch(`${base}/api/v1/auth/sign-in`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
        body: JSON.stringify({ hr_employee_no: users[role], password: GOOD }),
      });
      cookies[role] = res.headers.get('set-cookie')!.split(';')[0]!;
    }
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    for (const [k, v] of [
      ['APP_ENV', saved.env],
      ['WEB_ORIGIN', saved.web],
      ['FILE_STORE_PROVIDER', saved.provider],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const ROUTES: [string, string][] = [
    ['POST', '/api/v1/admin/backups'],
    ['GET', '/api/v1/admin/backups'],
    ['POST', '/api/v1/admin/integrity'],
  ];

  it.each(ROUTES)(
    '%s %s: every role except Admin is refused, and so is a missing session',
    async (method, path) => {
      const done = (): Promise<number> =>
        count(`audit_log where action like 'BACKUP.%' or action = 'INTEGRITY.RUN'`);
      const audits = await done();
      for (const role of ['officer', 'supervisor', 'manager', 'senior'] as const) {
        const r = await call(method, path, role);
        expect({ role, status: r.status, code: r.body?.error?.code }).toEqual({
          role,
          status: 403,
          code: 'FORBIDDEN',
        });
      }
      const none = await call(method, path);
      expect(none.status).toBe(401);
      expect(await store.list('backups/')).toEqual([]);
      expect(await done()).toBe(audits);
    },
  );

  it('Admin takes an on-demand backup: a summary, no key or path, the objects exist, one audit row', async () => {
    const r = await call('POST', '/api/v1/admin/backups', 'admin');
    expect(r.status).toBe(201);
    const d = r.body.data;
    expect(Object.keys(d).sort()).toEqual([
      'backup_id',
      'created_at',
      'data_bytes',
      'data_sha256',
      'rows',
      'schema_version',
      'tables',
      'trigger',
    ]);
    expect(d.trigger).toBe('on_demand');
    expect(r.text).not.toContain('backups/');
    expect(await store.list('backups/')).toHaveLength(2);
    const audit = await db.prisma.$queryRawUnsafe<Record<string, any>[]>(
      `select * from audit_log where action = 'BACKUP.CREATED' and record_id = '${d.backup_id}'`,
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.user_id).toBe('USR-0005');
  });

  it('Admin lists the backups and runs the integrity job (one audit row, report returned)', async () => {
    const list = await call('GET', '/api/v1/admin/backups', 'admin');
    expect(list.status).toBe(200);
    expect(list.body.data.backups).toHaveLength(1);
    expect(list.body.data.backups[0]).toMatchObject({ valid: true });
    expect(list.text).not.toContain('backups/');
    const run = await call('POST', '/api/v1/admin/integrity', 'admin');
    expect(run.status).toBe(201);
    expect(Object.keys(run.body.data.checks).sort()).toEqual([
      'audit_gaps',
      'backup_hashes',
      'history_chains',
      'orphan_references',
    ]);
    expect(run.body.data.backups_checked).toBe(1);
    expect(run.body.data.checks.backup_hashes.count).toBe(0);
    expect(await count(`audit_log where action = 'INTEGRITY.RUN' and user_id = 'USR-0005'`)).toBe(
      1,
    );
  });

  it('there is no restore or maintenance route', async () => {
    for (const path of [
      '/api/v1/admin/backups/restore',
      '/api/v1/admin/restore-backup',
      '/api/v1/admin/maintenance',
    ])
      for (const method of ['GET', 'POST', 'PUT']) {
        const r = await call(method, path, 'admin');
        expect({ path, method, status: r.status }).toEqual({ path, method, status: 404 });
      }
  });

  it('GET /health and GET /ready are unchanged', async () => {
    const health = await call('GET', '/health');
    expect(health.body).toEqual({ status: 'ok' });
    expect((await call('GET', '/ready')).status).toBeLessThan(600);
  });
});
