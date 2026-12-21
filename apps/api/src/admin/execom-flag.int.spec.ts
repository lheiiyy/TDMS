import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { matrixAdminRules } from '@tdms/shared';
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
const NOT_ADMIN: readonly Role[] = ['officer', 'supervisor', 'manager', 'senior'];
const REASON = 'Named by the EXECom in writing.';

// FS-22 T2 and T3: PUT /api/v1/admin/users/:id/execom-flag (PERM-117; D037, L3 A). Synthetic users only.
describe('EXECom flag (integration, real PostgreSQL; FS-22)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};
  const cookies: Partial<Record<Role, string>> = {};
  /** Users who never sign in: the flag targets. */
  const targets = ['USR-0101', 'USR-0102', 'USR-0103', 'USR-0104'];

  async function put(id: string, body: unknown, role: Role | null = 'admin') {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-tdms-csrf': '1',
    };
    if (role) headers.cookie = cookies[role]!;
    const res = await fetch(`${base}/api/v1/admin/users/${id}/execom-flag`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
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
  const q = <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
  const user = async (id: string) =>
    (
      await q<{ execom_officer: boolean; row_version: number; updated_by: string | null }>(
        `select execom_officer, row_version, updated_by from users where id = '${id}'`,
      )
    )[0]!;
  const audits = (id: string) =>
    q<{
      action: string;
      old_value: unknown;
      new_value: unknown;
      reason: string;
      user_id: string;
    }>(
      `select action, old_value, new_value, reason, user_id from audit_log
       where entity = 'users' and record_id = '${id}' order by id`,
    );
  const reset = async (): Promise<void> => {
    await db.prisma.$executeRawUnsafe(
      `update users set execom_officer = false, status = 'active', row_version = 1 where id like 'USR-01%'`,
    );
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
    const hash = await new Argon2idHasher().hash(GOOD);
    let n = 0;
    for (const role of ROLES) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `97${String(n).padStart(4, '0')}`;
      users[role] = { id, no };
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${no}, ${'Synthetic ' + role}, ${role}, ${hash})`;
    }
    for (const [i, id] of targets.entries())
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${'98' + String(i).padStart(4, '0')}, ${'Synthetic target ' + i}, 'officer', ${hash})`;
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
  beforeEach(reset);

  it('Admin sets the flag: 200, row_version plus 1, one USER.EXECOM_FLAG_SET audit row with old, new and reason', async () => {
    const [t] = targets;
    const r = await put(t!, { execom_officer: true, reason: REASON, row_version: 1 });
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ id: t, execom_officer: true, row_version: 2 });
    expect(await user(t!)).toEqual({
      execom_officer: true,
      row_version: 2,
      updated_by: users.admin!.id,
    });
    const a = (await audits(t!)).filter((x) => x.action.startsWith('USER.EXECOM'));
    expect(a).toEqual([
      {
        action: 'USER.EXECOM_FLAG_SET',
        old_value: { execom_officer: false },
        new_value: { execom_officer: true },
        reason: REASON,
        user_id: users.admin!.id,
      },
    ]);
  });

  it('clears a holder when another active holder remains: USER.EXECOM_FLAG_CLEARED', async () => {
    const [a, b] = targets;
    expect((await put(a!, { execom_officer: true, reason: REASON, row_version: 1 })).status).toBe(
      200,
    );
    expect((await put(b!, { execom_officer: true, reason: REASON, row_version: 1 })).status).toBe(
      200,
    );
    const r = await put(a!, { execom_officer: false, reason: 'Left the EXECom.', row_version: 2 });
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ id: a, execom_officer: false, row_version: 3 });
    const last = (await audits(a!)).at(-1)!;
    expect(last).toMatchObject({
      action: 'USER.EXECOM_FLAG_CLEARED',
      old_value: { execom_officer: true },
      new_value: { execom_officer: false },
      reason: 'Left the EXECom.',
    });
  });

  it('refuses clearing the last active holder: BLOCKED_BY_RULE (last-holder rule id), nothing written', async () => {
    const [a, b] = targets;
    await put(a!, { execom_officer: true, reason: REASON, row_version: 1 });
    // A deactivated holder does not count as an active holder.
    await put(b!, { execom_officer: true, reason: REASON, row_version: 1 });
    await db.prisma.$executeRaw`update users set status = 'deactivated' where id = ${b}`;
    const before = (await audits(a!)).length;
    const r = await put(a!, { execom_officer: false, reason: REASON, row_version: 2 });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatchObject({
      code: 'BLOCKED_BY_RULE',
      rule_id: matrixAdminRules.RULE_LAST_HOLDER,
    });
    expect(await user(a!)).toMatchObject({ execom_officer: true, row_version: 2 });
    expect((await audits(a!)).length).toBe(before);
  });

  it('a stale row_version answers CONFLICT with the current values', async () => {
    const [t] = targets;
    await put(t!, { execom_officer: true, reason: REASON, row_version: 1 });
    const r = await put(t!, { execom_officer: false, reason: REASON, row_version: 1 });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CONFLICT');
    expect(r.body.error.current).toEqual({ row_version: 2 });
  });

  it('setting the flag on a deactivated user is VALIDATION; nothing changes', async () => {
    const [t] = targets;
    await db.prisma.$executeRaw`update users set status = 'deactivated' where id = ${t}`;
    const r = await put(t!, { execom_officer: true, reason: REASON, row_version: 1 });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION');
    expect(await user(t!)).toMatchObject({ execom_officer: false, row_version: 1 });
  });

  it('a request that changes nothing, a bad body and an unknown user are refused', async () => {
    const [t] = targets;
    expect(
      (await put(t!, { execom_officer: false, reason: REASON, row_version: 1 })).body.error.code,
    ).toBe('VALIDATION');
    const bad = await put(t!, {
      execom_officer: true,
      reason: 'abc',
      row_version: 1,
      user_id: users.officer!.id,
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.map((f: { path: string }) => f.path).sort()).toEqual([
      'reason',
      'user_id',
    ]);
    expect(
      (await put('USR-9999', { execom_officer: true, reason: REASON, row_version: 1 })).status,
    ).toBe(404);
    expect(
      (await put('nope', { execom_officer: true, reason: REASON, row_version: 1 })).status,
    ).toBe(404);
  });

  it('every other role is refused (403) and no session is refused (401); nothing changes', async () => {
    const [t] = targets;
    for (const role of NOT_ADMIN) {
      const r = await put(t!, { execom_officer: true, reason: REASON, row_version: 1 }, role);
      expect({ role, status: r.status, code: r.body.error.code }).toEqual({
        role,
        status: 403,
        code: 'FORBIDDEN',
      });
    }
    expect(
      (await put(t!, { execom_officer: true, reason: REASON, row_version: 1 }, null)).status,
    ).toBe(401);
    expect(await user(t!)).toMatchObject({ execom_officer: false, row_version: 1 });
  });

  it('Admin with a scope narrower than all is refused (403)', async () => {
    const [t] = targets;
    clock.at(new Date('2026-12-20T01:00:00Z'));
    cookies.admin = await signIn('admin');
    const id = 'RPM-900001';
    await db.prisma.$executeRaw`
      insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from)
      values (${id}, 'admin', 'PERM-117', 'own', 'allow', '2026-12-20T00:30:00Z')`;
    const r = await put(t!, { execom_officer: true, reason: REASON, row_version: 1 });
    expect(r.status).toBe(403);
    await db.prisma.$executeRaw`
      insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from, supersedes_id)
      values ('RPM-900002', 'admin', 'PERM-117', 'all', 'allow', '2026-12-20T00:45:00Z', ${id})`;
    expect((await put(t!, { execom_officer: true, reason: REASON, row_version: 1 })).status).toBe(
      200,
    );
  });
});
