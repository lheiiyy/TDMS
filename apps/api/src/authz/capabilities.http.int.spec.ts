import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { permissionMatrix } from '@tdms/shared';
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
import { permissionMatrixSeed } from './permission-matrix.seed.js';
import { PermissionService } from './permission.service.js';

// Synthetic values only.
const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin', 'storehead'] as const;
const CORE_KEYS = ['user', 'must_change_password'];

// FS-27a T2: the additive capability block of sign-in and me.
describe('auth.me and sign-in capability block (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const hasher = new Argon2idHasher();
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};
  let extra = 0;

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
  const me = async (role: string) => {
    const s = await signIn(users[role]!.no);
    return { signIn: s, me: await call('GET', '/api/v1/auth/me', { cookie: cookieOf(s) }) };
  };

  /** One approved delegation from `from` to `to` (a direct insert, as the FS-20 tests do). */
  async function delegate(
    from: string,
    to: string,
    role: string,
    start: string,
    end: string,
    over: { decision?: string; stored?: string } = {},
  ): Promise<string> {
    extra += 1;
    const id = `DLG-${String(2000 + extra)}`;
    await db.prisma.$executeRaw`
      insert into delegations (id, from_user_id, to_user_id, role_code, start_date, end_date, reason, status)
      values (${id}, ${users[from]!.id}, ${users[to]!.id}, ${role}, ${start}::date, ${end}::date, 'Synthetic cover', ${over.stored ?? 'requested'})`;
    const decided = (over.decision ?? 'approved') !== 'pending';
    await db.prisma.$executeRawUnsafe(
      `insert into approval_requests (id, kind, subject_type, subject_id, requested_by, status, decided_by, decided_at, remark)
       values ('APR-${String(900000 + extra)}', 'DELEGATION', 'delegation', '${id}', '${users[from]!.id}',
               '${over.decision ?? 'approved'}', ${decided ? `'${users.admin!.id}'` : 'null'},
               ${decided ? 'now()' : 'null'}, ${over.decision === 'rejected' ? `'Synthetic'` : 'null'})`,
    );
    return id;
  }
  const clearDelegations = async (): Promise<void> => {
    await db.prisma.$executeRawUnsafe(`delete from approval_requests where kind = 'DELEGATION'`);
    await db.prisma.$executeRawUnsafe(`delete from delegations`);
  };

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
  beforeEach(clearDelegations);

  it('keeps the old keys and adds the new ones on both routes; no secret appears', async () => {
    const r = await me('officer');
    for (const reply of [r.signIn, r.me]) {
      expect(reply.status).toBe(200);
      const data = reply.body.data;
      expect(Object.keys(data)).toEqual(expect.arrayContaining(CORE_KEYS));
      expect(Object.keys(data.user).sort()).toEqual(
        ['hr_employee_no', 'role_code', 'short_name', 'user_id'].sort(),
      );
      expect(data.must_change_password).toBe(false);
      expect(Object.keys(data).sort()).toEqual(
        ['capabilities', 'flags', 'must_change_password', 'scope', 'user'].sort(),
      );
      expect(data.flags).toEqual({ execom_officer: false });
      expect(data).not.toHaveProperty('acting_as');
      const text = JSON.stringify(reply.body);
      expect(text).not.toMatch(/password_hash|token_hash|argon2|"email"/);
    }
    expect(r.signIn.body.data.capabilities).toEqual(r.me.body.data.capabilities);
  });

  it('the capability list equals what the guard decides, for every PERM id and each role', async () => {
    const permissions = app.get(PermissionService);
    const rank = { own: 1, stores: 2, brand: 3, all: 4 } as const;
    for (const role of ROLES) {
      const body = (await me(role)).me.body.data;
      const listed = new Map<string, string>(
        body.capabilities.map((c: { perm: string; scope: string }) => [c.perm, c.scope]),
      );
      let widest: keyof typeof rank | null = null;
      for (const perm of permissionMatrix.PERM_IDS) {
        const v = await permissions.checkUser(users[role]!.id, role, perm);
        if (v.allowed) {
          expect(listed.get(perm)).toBe(v.scopeKind);
          if (widest === null || rank[v.scopeKind] > rank[widest]) widest = v.scopeKind;
        } else expect(listed.has(perm)).toBe(false);
      }
      expect(listed.size).toBe(permissionMatrix.PERM_IDS.filter((p) => listed.has(p)).length);
      expect(body.scope).toBe(widest);
    }
    const none = (await me('storehead')).me.body.data;
    expect(none.capabilities).toEqual([]);
    expect(none.scope).toBeNull();
  });

  it('a delegated role widens the list and acting_as names the delegator and end date; an ended one does not', async () => {
    const before = (await me('officer')).me.body.data;
    expect(before.capabilities.some((c: { perm: string }) => c.perm === 'PERM-014')).toBe(false);
    const id = await delegate('manager', 'officer', 'manager', '2026-12-18', '2026-12-22');
    const during = (await me('officer')).me.body.data;
    expect(during.capabilities.length).toBeGreaterThan(before.capabilities.length);
    expect(during.acting_as).toEqual({
      delegation_id: id,
      role: 'manager',
      delegator: { user_id: users.manager!.id, short_name: 'Synthetic ' + users.manager!.id },
      until: '2026-12-22',
    });
    expect(during.user.role_code).toBe('officer');
    clock.set('2026-12-23');
    try {
      const ended = (await me('officer')).me.body.data;
      expect(ended.capabilities).toEqual(before.capabilities);
      expect(ended).not.toHaveProperty('acting_as');
    } finally {
      clock.set('2026-12-20');
    }
  });

  it('ended, future, cancelled, pending and rejected delegations give nothing', async () => {
    const before = (await me('officer')).me.body.data.capabilities;
    await delegate('manager', 'officer', 'manager', '2026-12-01', '2026-12-10');
    await delegate('manager', 'officer', 'manager', '2026-12-25', '2026-12-30');
    await delegate('manager', 'officer', 'manager', '2026-12-18', '2026-12-22', {
      stored: 'cancelled',
    });
    await delegate('manager', 'officer', 'manager', '2026-12-18', '2026-12-22', {
      decision: 'pending',
    });
    await delegate('manager', 'officer', 'manager', '2026-12-18', '2026-12-22', {
      decision: 'rejected',
    });
    const after = (await me('officer')).me.body.data;
    expect(after.capabilities).toEqual(before);
    expect(after).not.toHaveProperty('acting_as');
  });

  it('flags carry only the caller own FLAG-001', async () => {
    await db.prisma
      .$executeRaw`update users set execom_officer = true where id = ${users.senior!.id}`;
    expect((await me('senior')).me.body.data.flags).toEqual({ execom_officer: true });
    expect((await me('officer')).me.body.data.flags).toEqual({ execom_officer: false });
    await delegate('senior', 'officer', 'senior', '2026-12-18', '2026-12-22');
    const d = (await me('officer')).me.body.data;
    expect(d.flags).toEqual({ execom_officer: false });
    expect(d.acting_as.role).toBe('senior');
  });
});
