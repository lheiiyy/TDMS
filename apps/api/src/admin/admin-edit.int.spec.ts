import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { errors } from '@tdms/shared';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';
import type { Transaction } from '../database/transaction.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { AdminEditRegistry, type AdminEditable } from './admin-edit.registry.js';
import { AdminEditService } from './admin-edit.service.js';
import { ClosedMonthPort } from './closed-month.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];
const NOT_ADMIN: readonly Role[] = ['officer', 'supervisor', 'manager', 'senior'];

/**
 * A test-only entity (plan L2: FS-23 registers no production entity). `fs23_widgets` has a business date that
 * puts a row in a month; `fs23_snapshots` stands for a closed month's stored result.
 */
const widgets: AdminEditable = {
  entity: 'fs23_widgets',
  check(changes) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(changes)) {
      if (k === 'name' && typeof v === 'string' && v.trim().length >= 1 && v.length <= 80)
        out[k] = v;
      else if (k === 'note' && (v === null || typeof v === 'string')) out[k] = v;
      else
        throw errors.validation([{ path: `changes.${k}`, code: 'VALUE', message: 'Not allowed.' }]);
    }
    return out;
  },
  async load(tx: Transaction, id: string) {
    const r = await tx.$queryRawUnsafe<
      { name: string; note: string | null; event_date: string; row_version: number }[]
    >(
      `select name, note, to_char(event_date, 'YYYY-MM-DD') as event_date, row_version
       from fs23_widgets where id = $1`,
      id,
    );
    const w = r[0];
    return w
      ? {
          values: { name: w.name, note: w.note },
          rowVersion: w.row_version,
          businessDate: w.event_date,
        }
      : null;
  },
  async save(tx: Transaction, id: string, rowVersion: number, changes: Record<string, unknown>) {
    const r = await tx.$queryRawUnsafe<{ row_version: number }[]>(
      `update fs23_widgets set name = coalesce($3, name), note = case when $4::boolean then $5 else note end,
         row_version = row_version + 1
       where id = $1 and row_version = $2 returning row_version`,
      id,
      rowVersion,
      'name' in changes ? (changes.name as string) : null,
      'note' in changes,
      'note' in changes ? (changes.note as string | null) : null,
    );
    return r[0]?.row_version ?? null;
  },
};

/** The fake month-close answer: every month before 2026-11 is closed; the next open month is 2026-11. */
class FakeMonths extends ClosedMonthPort {
  noOpenMonth = false;
  isClosed(date: string): Promise<boolean> {
    return Promise.resolve(date < '2026-11-01');
  }
  nextOpenMonth(): Promise<string | null> {
    return Promise.resolve(this.noOpenMonth ? null : '2026-11');
  }
}

// FS-23 T4: admin.edit (PERM-114) per role, reason, old and new values, version, rollback and AMB-16.
describe('Admin edit HTTP API (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const months = new FakeMonths();
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};
  const cookies: Partial<Record<Role, string>> = {};

  const setting = (key: string, value: string, n: number) =>
    db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values (${'SET-90000' + n}, ${key}, ${value}, 'integer', 'security', '2026-01-01', null)`;

  async function edit(body: unknown, role: Role = 'admin') {
    const res = await fetch(`${base}/api/v1/admin/edit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1', cookie: cookies[role]! },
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
  const count = async (where: string): Promise<number> =>
    (await q<{ n: number }>(`select count(*)::int as n from audit_log where ${where}`))[0]!.n;
  const widget = async (id: string) =>
    (
      await q<{ name: string; note: string | null; row_version: number }>(
        `select name, note, row_version from fs23_widgets where id = '${id}'`,
      )
    )[0]!;
  const newWidget = async (id: string, date: string, name = 'Original') => {
    await db.prisma.$executeRawUnsafe(
      `insert into fs23_widgets (id, name, event_date) values ('${id}', '${name}', '${date}')`,
    );
  };
  const good = (id: string, over: Record<string, unknown> = {}) => ({
    entity: 'fs23_widgets',
    id,
    row_version: 1,
    changes: { name: 'Corrected' },
    reason: 'Typing error found in review.',
    ...over,
  });

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    await setting('CFG-001', '30', 1);
    await setting('CFG-002', '3', 2);
    await setting('CFG-003', '10', 3);
    await db.prisma.$executeRawUnsafe(
      `create table fs23_widgets (id text primary key, name text not null, note text,
         event_date date not null, row_version integer not null default 1)`,
    );
    await db.prisma.$executeRawUnsafe(
      `create table fs23_snapshots (month text primary key, total integer not null)`,
    );
    await db.prisma.$executeRawUnsafe(`insert into fs23_snapshots values ('2026-10', 100)`);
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
      .overrideProvider(ClosedMonthPort)
      .useValue(months)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    base = await app.getUrl();
    app.get(AdminEditRegistry).register(widgets);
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

  describe('a normal correction', () => {
    it('Admin: 200, the new version, the old and new values and the reason in one audit row with the user', async () => {
      await newWidget('W-1', '2026-11-20');
      const r = await edit(good('W-1'));
      expect(r.status).toBe(200);
      expect(r.body.ok).toBe(true);
      expect(r.body.data).toEqual({
        entity: 'fs23_widgets',
        id: 'W-1',
        row_version: 2,
        changed_fields: ['name'],
        recorded_in_month: null,
      });
      expect(await widget('W-1')).toMatchObject({ name: 'Corrected', row_version: 2 });
      const rows = await q<{
        old_value: unknown;
        new_value: unknown;
        reason: string;
        user_id: string;
        hr_employee_no: string;
        entity: string;
      }>(`select old_value, new_value, reason, user_id, hr_employee_no, entity from audit_log
          where action = 'ADMIN.EDITED' and record_id = 'W-1'`);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toEqual({
        old_value: { name: 'Original' },
        new_value: { name: 'Corrected' },
        reason: 'Typing error found in review.',
        user_id: users.admin!.id,
        hr_employee_no: users.admin!.no,
        entity: 'fs23_widgets',
      });
    });

    it('a second edit with the new version works and the version goes up by exactly 1 each time', async () => {
      await newWidget('W-2', '2026-11-20');
      await edit(good('W-2'));
      const r = await edit(good('W-2', { row_version: 2, changes: { note: 'n' } }));
      expect(r.status).toBe(200);
      expect(r.body.data.row_version).toBe(3);
      expect(await widget('W-2')).toMatchObject({ note: 'n', row_version: 3 });
    });
  });

  describe('the reason is required', () => {
    it.each([undefined, null, '', '   '])(
      'reason %p: VALIDATION, nothing changes, no audit row',
      async (reason) => {
        await newWidget('W-3', '2026-11-20');
        const body: Record<string, unknown> = good('W-3');
        if (reason === undefined) delete body.reason;
        else body.reason = reason;
        const r = await edit(body);
        expect(r.status).toBe(400);
        expect(r.body.error.code).toBe('VALIDATION');
        expect(r.body.error.fields).toEqual([
          expect.objectContaining({ path: 'reason', code: 'REQUIRED' }),
        ]);
        expect(await widget('W-3')).toMatchObject({ name: 'Original', row_version: 1 });
        expect(await count(`action = 'ADMIN.EDITED' and record_id = 'W-3'`)).toBe(0);
        await db.prisma.$executeRawUnsafe(`delete from fs23_widgets where id = 'W-3'`);
      },
    );
  });

  describe('refusals', () => {
    it('a stale row_version is CONFLICT with the current record, and changes nothing', async () => {
      await newWidget('W-4', '2026-11-20');
      await edit(good('W-4'));
      const r = await edit(good('W-4', { changes: { name: 'Late' } }));
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('CONFLICT');
      expect(r.body.error.current).toMatchObject({ row_version: 2 });
      expect(await widget('W-4')).toMatchObject({ name: 'Corrected', row_version: 2 });
      expect(await count(`action = 'ADMIN.EDITED' and record_id = 'W-4'`)).toBe(1);
    });

    it('an entity that is not registered is VALIDATION on entity', async () => {
      const r = await edit(good('W-1', { entity: 'users' }));
      expect(r.status).toBe(400);
      expect(r.body.error.fields).toEqual([expect.objectContaining({ path: 'entity' })]);
    });

    it('an unknown id is NOT_FOUND', async () => {
      const r = await edit(good('W-NONE'));
      expect(r.status).toBe(404);
      expect(r.body.error.code).toBe('NOT_FOUND');
    });

    it('a field the owning schema refuses is VALIDATION and nothing changes', async () => {
      await newWidget('W-5', '2026-11-20');
      const r = await edit(good('W-5', { changes: { name: 'X', secret: 'y' } }));
      expect(r.status).toBe(400);
      expect(await widget('W-5')).toMatchObject({ name: 'Original', row_version: 1 });
    });

    it('a protected field, an unknown top-level field and a role in the body are VALIDATION', async () => {
      await newWidget('W-6', '2026-11-20');
      for (const body of [
        good('W-6', { changes: { row_version: 9 } }),
        good('W-6', { role: 'admin' }),
        good('W-6', { user_id: 'USR-0001' }),
      ]) {
        const r = await edit(body);
        expect(r.status).toBe(400);
        expect(r.body.error.code).toBe('VALIDATION');
      }
      expect(await widget('W-6')).toMatchObject({ row_version: 1 });
    });

    it('an edit that changes nothing is VALIDATION', async () => {
      await newWidget('W-7', '2026-11-20');
      const r = await edit(good('W-7', { changes: { name: 'Original' } }));
      expect(r.status).toBe(400);
      expect(await widget('W-7')).toMatchObject({ row_version: 1 });
    });

    it('a failure after the change rolls back the change and the audit row together', async () => {
      await newWidget('W-8', '2026-11-20');
      // 60,000 characters pass the owning schema but break the audit_log size check (50,000).
      const r = await edit(good('W-8', { changes: { note: 'x'.repeat(60000) } }));
      expect(r.status).toBeGreaterThanOrEqual(500);
      expect(await widget('W-8')).toMatchObject({ note: null, row_version: 1 });
      expect(await count(`action = 'ADMIN.EDITED' and record_id = 'W-8'`)).toBe(0);
    });
  });

  describe('who may edit (PERM-114: Admin only)', () => {
    it.each(NOT_ADMIN)(
      '%s gets FORBIDDEN, the record is unchanged and the attempt is audited',
      async (role) => {
        await newWidget(`W-D-${role}`, '2026-11-20');
        const before = await count(
          `action = 'PERMISSION.DENIED' and user_id = '${users[role]!.id}'`,
        );
        const r = await edit(good(`W-D-${role}`), role);
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe('FORBIDDEN');
        expect(await widget(`W-D-${role}`)).toMatchObject({ name: 'Original', row_version: 1 });
        expect(await count(`action = 'PERMISSION.DENIED' and user_id = '${users[role]!.id}'`)).toBe(
          before + 1,
        );
      },
    );

    it('a role claimed in the body does not lift an Officer (the role comes from the session)', async () => {
      await newWidget('W-D-claim', '2026-11-20');
      const r = await edit(good('W-D-claim', { role: 'admin' }), 'officer');
      expect(r.status).toBe(403);
      expect(await widget('W-D-claim')).toMatchObject({ name: 'Original' });
    });

    it('no session gives AUTH_REQUIRED', async () => {
      const res = await fetch(`${base}/api/v1/admin/edit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
        body: JSON.stringify(good('W-1')),
      });
      expect(res.status).toBe(401);
    });
  });

  describe('AMB-16: a correction inside a closed month (RULE-145)', () => {
    const snapshot = async () => q(`select month, total from fs23_snapshots`);

    it('with a reason it is stored, recorded in the next open month, and the closed month stays as it was', async () => {
      await newWidget('W-C-1', '2026-10-15');
      const before = await snapshot();
      const r = await edit(good('W-C-1'));
      expect(r.status).toBe(200);
      expect(r.body.data.recorded_in_month).toBe('2026-11');
      expect(await widget('W-C-1')).toMatchObject({ name: 'Corrected', row_version: 2 });
      const row = (
        await q<{ old_value: unknown; new_value: unknown; reason: string }>(
          `select old_value, new_value, reason from audit_log where action = 'ADMIN.EDITED' and record_id = 'W-C-1'`,
        )
      )[0]!;
      expect(row.old_value).toEqual({ name: 'Original' });
      expect(row.new_value).toEqual({ name: 'Corrected', _recorded_in_month: '2026-11' });
      expect(row.reason).toBe('Typing error found in review.');
      expect(await snapshot()).toEqual(before);
    });

    it('without a reason it is refused and nothing is stored', async () => {
      await newWidget('W-C-2', '2026-10-15');
      const body: Record<string, unknown> = good('W-C-2');
      delete body.reason;
      const r = await edit(body);
      expect(r.status).toBe(400);
      expect(await widget('W-C-2')).toMatchObject({ name: 'Original', row_version: 1 });
      expect(await count(`record_id = 'W-C-2'`)).toBe(0);
    });

    it('a record in an open month has no month note', async () => {
      await newWidget('W-C-3', '2026-11-02');
      const r = await edit(good('W-C-3'));
      expect(r.body.data.recorded_in_month).toBeNull();
      const row = (
        await q<{ new_value: Record<string, unknown> }>(
          `select new_value from audit_log where record_id = 'W-C-3'`,
        )
      )[0]!;
      expect(Object.keys(row.new_value)).toEqual(['name']);
    });

    it('a closed month with no open month after it is refused by RULE-145 and nothing is stored', async () => {
      await newWidget('W-C-4', '2026-10-15');
      months.noOpenMonth = true;
      try {
        // Through the service: the AppError code is RULE-145's BLOCKED_BY_RULE (the HTTP mapping of that
        // code is not part of FS-23; see the result).
        await expect(
          app
            .get(AdminEditService)
            .edit(good('W-C-4'), { userId: users.admin!.id, hrEmployeeNo: users.admin!.no }),
        ).rejects.toMatchObject({ code: 'BLOCKED_BY_RULE', details: { rule_id: 'RULE-145' } });
      } finally {
        months.noOpenMonth = false;
      }
      expect(await widget('W-C-4')).toMatchObject({ name: 'Original', row_version: 1 });
      expect(await count(`record_id = 'W-C-4'`)).toBe(0);
    });
  });
});
