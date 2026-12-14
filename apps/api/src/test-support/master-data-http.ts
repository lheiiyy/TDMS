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
import { setUpTestDatabase, type TestDatabase } from './test-database.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
export const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
export type Role = (typeof ROLES)[number];
/** PERM-061 in the FS-18 matrix: O and S deny (their V cell), M, Sr and A allow. */
export const WRITERS: readonly Role[] = ['manager', 'senior', 'admin'];
export const NON_WRITERS: readonly Role[] = ['officer', 'supervisor'];

export interface HttpResult {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

export interface MasterDataHttp {
  db: TestDatabase;
  app: INestApplication;
  base: string;
  users: Record<Role, { id: string; no: string }>;
  call: (
    method: string,
    path: string,
    opts?: { body?: unknown; role?: Role; csrf?: boolean },
  ) => Promise<HttpResult>;
  count: (sql: string) => Promise<number>;
  close: () => Promise<void>;
}

/**
 * FS-29: one running API over a fresh test database with one synthetic user per role, the FS-18 permission
 * matrix seed and a session cookie per role (as the FS-28 brands HTTP spec does inline). Test database
 * only; no real name, ID or password.
 */
export async function startMasterDataHttp(): Promise<MasterDataHttp> {
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  process.env.APP_ENV = 'test';
  process.env.WEB_ORIGIN = WEB;
  const db = await setUpTestDatabase();
  let n = 0;
  for (const [key, value] of [
    ['CFG-001', '30'],
    ['CFG-002', '3'],
    ['CFG-003', '10'],
  ] as const) {
    n += 1;
    await db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values (${'SET-90000' + n}, ${key}, ${value}, 'integer', 'security', '2026-01-01', null)`;
  }
  const hash = await new Argon2idHasher().hash(GOOD);
  const users = {} as Record<Role, { id: string; no: string }>;
  n = 0;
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
    .useValue(new FixedClock('2026-12-20'))
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  const base = await app.getUrl();

  const cookies = {} as Record<Role, string>;
  for (const role of ROLES) {
    const res = await fetch(`${base}/api/v1/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
      body: JSON.stringify({ hr_employee_no: users[role].no, password: GOOD }),
    });
    cookies[role] = res.headers.get('set-cookie')!.split(';')[0]!;
  }

  const call: MasterDataHttp['call'] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (method !== 'GET' && opts.csrf !== false) headers['x-tdms-csrf'] = '1';
    if (opts.role) headers.cookie = cookies[opts.role];
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const count = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;

  return {
    db,
    app,
    base,
    users,
    call,
    count,
    close: async () => {
      await app.close();
      await db.drop();
      if (saved.env === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = saved.env;
      if (saved.web === undefined) delete process.env.WEB_ORIGIN;
      else process.env.WEB_ORIGIN = saved.web;
    },
  };
}
