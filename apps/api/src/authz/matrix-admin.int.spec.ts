import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { matrixAdminRules, permissionMatrix } from '@tdms/shared';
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
import { DelegatedRolesRegistry } from './delegated-roles.js';
import { permissionMatrixSeed } from './permission-matrix.seed.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];
const NOT_ADMIN: readonly Role[] = ['officer', 'supervisor', 'manager', 'senior'];
const REASON = 'Matrix correction approved in writing.';
const MATRIX = '/api/v1/admin/permission-matrix';
const cell = (
  permission_code: string,
  role_code: string,
  decision = 'allow',
  scope_kind = 'all',
) => ({
  permission_code,
  role_code,
  decision,
  scope_kind,
});

// FS-22 T2 to T4: the permission matrix editor (PERM-118; D094 (a), plan L1 A and L2 A), the effect on the next
// request (AR-08), a delegated role, and FLAG-001 kept out of delegation and effective roles (AMB-14).
describe('Permission matrix admin (integration, real PostgreSQL; FS-22)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};
  const cookies: Record<string, string> = {};

  async function call(method: string, path: string, body?: unknown, as: string | null = 'admin') {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-tdms-csrf': '1',
    };
    if (as) headers.cookie = cookies[as]!;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  }
  const edit = (edits: unknown[], as: string | null = 'admin', reason: unknown = REASON) =>
    call('PUT', MATRIX, { reason, edits }, as);
  const signIn = async (who: string): Promise<string> => {
    const res = await fetch(`${base}/api/v1/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
      body: JSON.stringify({ hr_employee_no: users[who]!.no, password: GOOD }),
    });
    return res.headers.get('set-cookie')!.split(';')[0]!;
  };
  /** Moves the clock one second on, so each test edits at its own instant. */
  const tick = (): void => clock.at(new Date(clock.now().getTime() + 1000));
  const q = <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
  const count = async (sql: string): Promise<number> =>
    (await q<{ n: number }>(`select count(*)::int as n from ${sql}`))[0]!.n;
  const matrixAudits = () => count(`audit_log where action = 'PERMISSION_MATRIX.EDITED'`);
  const rowsOf = (perm: string, role: string) =>
    q<{
      id: string;
      decision: string;
      scope_kind: string;
      supersedes_id: string | null;
      created_by: string | null;
    }>(
      `select id, decision, scope_kind, supersedes_id, created_by from role_permissions
       where permission_code = '${perm}' and role_code = '${role}' order by effective_from`,
    );

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    for (const [n, key, val] of [
      [1, 'CFG-001', '30'],
      [2, 'CFG-002', '3'],
      [3, 'CFG-003', '10'],
      [4, 'CFG-105', '30'],
    ] as const)
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + n}, ${key}, ${val}, 'integer', 'security', '2026-01-01', null)`;
    const hash = await new Argon2idHasher().hash(GOOD);
    let n = 0;
    for (const role of ROLES) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `95${String(n).padStart(4, '0')}`;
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
  beforeEach(tick);

  describe('read (GET, item 2)', () => {
    it('Admin: every PERM id for each of the five roles, with the cell in force now', async () => {
      const r = await call('GET', MATRIX);
      expect(r.status).toBe(200);
      const cells = r.body.data.cells as {
        permission_code: string;
        role_code: string;
        decision: string;
        scope_kind: string;
        effective_from: string | null;
      }[];
      expect(cells).toHaveLength(permissionMatrix.PERM_IDS.length * 5);
      expect(new Set(cells.map((c) => c.role_code))).toEqual(new Set(ROLES));
      expect(
        cells.find((c) => c.permission_code === 'PERM-118' && c.role_code === 'admin'),
      ).toEqual({
        permission_code: 'PERM-118',
        role_code: 'admin',
        decision: 'allow',
        scope_kind: 'all',
        effective_from: '2026-12-12T00:00:00.000Z',
      });
      expect(Object.keys(cells[0]!).sort()).toEqual(
        ['decision', 'effective_from', 'permission_code', 'role_code', 'scope_kind'].sort(),
      );
    });

    it('is read from the database on the request, not from the seed file', async () => {
      const [old] = await rowsOf('PERM-014', 'officer');
      await db.prisma.$executeRawUnsafe(
        `insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from, supersedes_id)
         values ('RPM-900001', 'officer', 'PERM-014', 'own', 'allow', '${clock.now().toISOString()}', '${old!.id}')`,
      );
      const r = await call('GET', MATRIX);
      expect(
        r.body.data.cells.find(
          (c: { permission_code: string; role_code: string }) =>
            c.permission_code === 'PERM-014' && c.role_code === 'officer',
        ),
      ).toMatchObject({ decision: 'allow', scope_kind: 'own' });
    });
  });

  describe('edit (PUT, item 3)', () => {
    it('inserts a superseding row, keeps the old one, and writes one audit row with old, new and reason', async () => {
      const before = await rowsOf('PERM-082', 'officer');
      const audits = await matrixAudits();
      const r = await edit([cell('PERM-082', 'officer')]);
      expect(r.status).toBe(200);
      const [out] = r.body.data.cells;
      expect(out).toMatchObject({
        permission_code: 'PERM-082',
        role_code: 'officer',
        decision: 'allow',
        scope_kind: 'all',
        supersedes_id: before.at(-1)!.id,
        effective_from: clock.now().toISOString(),
      });
      const after = await rowsOf('PERM-082', 'officer');
      expect(after).toHaveLength(before.length + 1);
      expect(after.slice(0, before.length)).toEqual(before);
      expect(after.at(-1)).toEqual({
        id: out.id,
        decision: 'allow',
        scope_kind: 'all',
        supersedes_id: before.at(-1)!.id,
        created_by: users.admin!.id,
      });
      expect(await matrixAudits()).toBe(audits + 1);
      const [a] = await q<{
        old_value: { cells: unknown[] };
        new_value: { cells: unknown[] };
        reason: string;
        user_id: string;
      }>(
        `select old_value, new_value, reason, user_id from audit_log
         where action = 'PERMISSION_MATRIX.EDITED' order by id desc limit 1`,
      );
      expect(a!.reason).toBe(REASON);
      expect(a!.user_id).toBe(users.admin!.id);
      expect(a!.old_value.cells).toEqual([
        expect.objectContaining({
          permission_code: 'PERM-082',
          role_code: 'officer',
          decision: 'deny',
        }),
      ]);
      expect(a!.new_value.cells).toEqual([
        expect.objectContaining({ id: out.id, decision: 'allow', scope_kind: 'all' }),
      ]);
    });

    it('two edits of the same cell inside one clock tick answer CONFLICT, not a silent overwrite', async () => {
      expect((await edit([cell('PERM-082', 'supervisor', 'deny')])).status).toBe(200);
      const r = await edit([cell('PERM-082', 'supervisor', 'allow', 'own')]);
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('CONFLICT');
      expect((await rowsOf('PERM-082', 'supervisor')).at(-1)).toMatchObject({ decision: 'deny' });
    });

    it('an edit that fails mid-batch rolls back every cell and its audit row', async () => {
      expect((await edit([cell('PERM-083', 'officer')])).status).toBe(200);
      const fresh = await rowsOf('PERM-084', 'admin');
      const audits = await matrixAudits();
      // PERM-084 admin is `?` (locked); use an open cell first, then the cell already edited in this tick.
      const r = await edit([cell('PERM-014', 'admin'), cell('PERM-083', 'officer', 'deny')]);
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('CONFLICT');
      expect(await rowsOf('PERM-014', 'admin')).toHaveLength(1);
      expect(await rowsOf('PERM-084', 'admin')).toEqual(fresh);
      expect(await matrixAudits()).toBe(audits);
    });

    it('refuses the protected Admin cells (lock-out), Admin-only PERM ids for other roles, `?` and refine cells', async () => {
      const audits = await matrixAudits();
      const rows = await count('role_permissions');
      const refused = async (e: unknown, rule: string) => {
        const r = await edit([e]);
        expect({ status: r.status, code: r.body.error.code, rule: r.body.error.rule_id }).toEqual({
          status: 409,
          code: 'BLOCKED_BY_RULE',
          rule,
        });
      };
      for (const p of ['PERM-118', 'PERM-117', 'PERM-113']) {
        await refused(cell(p, 'admin', 'deny'), matrixAdminRules.RULE_ADMIN_LOCKOUT);
        await refused(cell(p, 'admin', 'allow', 'own'), matrixAdminRules.RULE_ADMIN_LOCKOUT);
      }
      await refused(cell('PERM-117', 'senior'), matrixAdminRules.RULE_LOCKED_CELL);
      await refused(cell('PERM-118', 'manager'), matrixAdminRules.RULE_LOCKED_CELL);
      await refused(cell('PERM-112', 'manager'), matrixAdminRules.RULE_LOCKED_CELL); // `?`
      await refused(cell('PERM-045', 'officer'), matrixAdminRules.RULE_LOCKED_CELL); // FLAG-001 only
      expect(await matrixAudits()).toBe(audits);
      expect(await count('role_permissions')).toBe(rows);
    });

    it('re-checks the lock-out on the result before commit and rolls back', async () => {
      // A protected Admin cell broken outside the editor (raw SQL): the editor refuses every edit until it is fixed.
      const [old] = (await rowsOf('PERM-113', 'admin')).slice(-1);
      await db.prisma.$executeRawUnsafe(
        `insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from, supersedes_id)
         values ('RPM-900002', 'admin', 'PERM-113', 'all', 'deny', '${clock.now().toISOString()}', '${old!.id}')`,
      );
      tick();
      const audits = await matrixAudits();
      const r = await edit([cell('PERM-014', 'officer', 'deny')]);
      expect(r.status).toBe(409);
      expect(r.body.error.rule_id).toBe(matrixAdminRules.RULE_ADMIN_LOCKOUT);
      expect(await matrixAudits()).toBe(audits);
      await db.prisma.$executeRawUnsafe(
        `insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from, supersedes_id)
         values ('RPM-900003', 'admin', 'PERM-113', 'all', 'allow', '${clock.now().toISOString()}', 'RPM-900002')`,
      );
    });

    it('VALIDATION: no reason, a short reason, an unknown role or PERM id, eleven edits, a duplicate, nothing to change', async () => {
      const audits = await matrixAudits();
      const bad = async (edits: unknown[], reason: unknown = REASON) => {
        const r = await edit(edits, 'admin', reason);
        expect({ status: r.status, code: r.body.error.code }).toEqual({
          status: 400,
          code: 'VALIDATION',
        });
      };
      await bad([cell('PERM-014', 'officer')], null);
      await bad([cell('PERM-014', 'officer')], 'abc');
      await bad([cell('PERM-014', 'store')]);
      await bad([cell('PERM-999', 'officer')]);
      await bad(permissionMatrix.PERM_IDS.slice(0, 11).map((p) => cell(p, 'manager')));
      await bad([cell('PERM-014', 'officer'), cell('PERM-014', 'officer', 'deny')]);
      await bad([cell('PERM-010', 'officer', 'allow', 'all')]); // already in force
      const actor = await call('PUT', MATRIX, {
        reason: REASON,
        edits: [cell('PERM-014', 'manager')],
        user_id: 'USR-0001',
      });
      expect(actor.status).toBe(400);
      expect(await matrixAudits()).toBe(audits);
    });
  });

  describe('roles (T3, item 5)', () => {
    it('every other role is refused GET and PUT (403); no session is refused (401)', async () => {
      for (const role of NOT_ADMIN) {
        expect({ role, s: (await call('GET', MATRIX, undefined, role)).status }).toEqual({
          role,
          s: 403,
        });
        expect({ role, s: (await edit([cell('PERM-014', 'officer')], role)).status }).toEqual({
          role,
          s: 403,
        });
      }
      expect((await call('GET', MATRIX, undefined, null)).status).toBe(401);
      expect((await edit([cell('PERM-014', 'officer')], null)).status).toBe(401);
    });
  });

  describe('the next request (T4, AR-08)', () => {
    it('an allow is honoured by the next request and a revoke by the one after', async () => {
      // PERM-113 (view audit log) is denied to the manager by the seed.
      expect((await call('GET', '/api/v1/audit', undefined, 'manager')).status).toBe(403);
      expect((await edit([cell('PERM-113', 'manager')])).status).toBe(200);
      expect((await call('GET', '/api/v1/audit', undefined, 'manager')).status).toBe(200);
      tick();
      expect((await edit([cell('PERM-113', 'manager', 'deny')])).status).toBe(200);
      expect((await call('GET', '/api/v1/audit', undefined, 'manager')).status).toBe(403);
    });
  });

  describe('delegation and FLAG-001 (T4, AMB-14)', () => {
    it('a delegated Senior role cannot call the matrix or flag routes; FLAG-001 is refused and absent from effective roles', async () => {
      // Senior delegates the senior role to the manager; Admin approves (DL-02).
      const today = clock.today();
      const req = await call(
        'POST',
        '/api/v1/delegations',
        {
          to_user_id: users.manager!.id,
          start_date: today,
          end_date: today,
          reason: 'Leave cover',
        },
        'senior',
      );
      expect(req.status).toBe(201);
      const d = await call(
        'POST',
        `/api/v1/approvals/${req.body.data.approval_id}/decision`,
        { row_version: 1, decision: 'approved' },
        'admin',
      );
      expect(d.status).toBe(200);
      const registry = app.get(DelegatedRolesRegistry);
      expect(await registry.rolesOf(users.manager!.id)).toEqual(['senior']);
      // The delegation is in force: PERM-113 is a senior allow.
      expect((await call('GET', '/api/v1/audit', undefined, 'manager')).status).toBe(200);
      // The delegated role still cannot reach PERM-118 or PERM-117.
      expect((await call('GET', MATRIX, undefined, 'manager')).status).toBe(403);
      expect((await edit([cell('PERM-014', 'officer')], 'manager')).status).toBe(403);
      const flag = await call(
        'PUT',
        `/api/v1/admin/users/${users.manager!.id}/execom-flag`,
        { execom_officer: true, reason: REASON, row_version: 1 },
        'manager',
      );
      expect(flag.status).toBe(403);
      // FLAG-001 cannot be delegated.
      const f = await call(
        'POST',
        '/api/v1/delegations',
        {
          to_user_id: users.supervisor!.id,
          start_date: today,
          end_date: today,
          reason: 'x',
          role_code: 'FLAG-001',
        },
        'manager',
      );
      expect(f.status).toBe(400);
      // An EXECom officer's effective roles carry no flag value.
      const set = await call('PUT', `/api/v1/admin/users/${users.senior!.id}/execom-flag`, {
        execom_officer: true,
        reason: REASON,
        row_version: 1,
      });
      expect(set.status).toBe(200);
      expect(await registry.rolesOf(users.senior!.id)).toEqual([]);
      expect(await registry.rolesOf(users.manager!.id)).toEqual(['senior']);
      const me = await call('GET', '/api/v1/auth/me', undefined, 'senior');
      expect(JSON.stringify(me.body.data)).not.toContain('FLAG-001');
    });
  });
});
