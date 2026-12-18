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
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { AdminDeletableRegistry, type AdminDeletable } from './admin-delete.registry.js';
import { pgCodeOf } from './recycle.service.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];
const NOT_ADMIN: readonly Role[] = ['officer', 'supervisor', 'manager', 'senior'];

/**
 * A test-only entity (plan L2: FS-24 registers no production entity). `fs24_things` has a unique name and a
 * parent; `fs24_refs` rows point to a thing, which makes it referenced.
 */
const things: AdminDeletable = {
  entity: 'fs24_things',
  async load(tx: Transaction, id: string) {
    const r = await tx.$queryRawUnsafe<{ row: Record<string, unknown> }[]>(
      `select row_to_json(t) as row from fs24_things t where id = $1`,
      id,
    );
    const row = r[0]?.row;
    return row ? { row, rowVersion: Number(row.row_version) } : null;
  },
  async isReferenced(tx: Transaction, id: string) {
    const r = await tx.$queryRawUnsafe<{ n: number }[]>(
      `select count(*)::int as n from fs24_refs where thing_id = $1`,
      id,
    );
    return r[0]!.n > 0;
  },
  async remove(tx: Transaction, id: string, rowVersion: number) {
    const n = await tx.$executeRawUnsafe(
      `delete from fs24_things where id = $1 and row_version = $2`,
      id,
      rowVersion,
    );
    return n === 1;
  },
  async reinsert(tx: Transaction, snapshot: Record<string, unknown>) {
    await tx.$executeRawUnsafe(
      `insert into fs24_things select * from jsonb_populate_record(null::fs24_things, $1::jsonb)`,
      JSON.stringify(snapshot),
    );
  },
};

// FS-24 T5: admin.delete, admin.restore and the Recycle bin reads (PERM-114).
describe('Recycle bin HTTP API (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};
  const cookies: Partial<Record<Role, string>> = {};

  async function call(method: string, path: string, body?: unknown, role: Role = 'admin') {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1', cookie: cookies[role]! },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  }
  const del = (body: unknown, role: Role = 'admin') =>
    call('POST', '/api/v1/admin/delete', body, role);
  const restore = (body: unknown, role: Role = 'admin') =>
    call('POST', '/api/v1/admin/restore', body, role);
  const signIn = async (role: Role): Promise<string> => {
    const res = await fetch(`${base}/api/v1/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
      body: JSON.stringify({ hr_employee_no: users[role]!.no, password: GOOD }),
    });
    return res.headers.get('set-cookie')!.split(';')[0]!;
  };
  const q = <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
  const count = async (sql: string): Promise<number> =>
    (await q<{ n: number }>(`select count(*)::int as n from ${sql}`))[0]!.n;
  const thing = async (id: string) =>
    (await q<Record<string, unknown>>(`select * from fs24_things where id = '${id}'`))[0];
  const newThing = async (id: string, name = id, parent = 'P-1', note: string | null = null) => {
    await db.prisma.$executeRawUnsafe(
      `insert into fs24_things (id, name, parent_id, note) values ('${id}', '${name}', '${parent}', ${
        note === null ? 'null' : `'${note}'`
      })`,
    );
  };
  const good = (id: string, over: Record<string, unknown> = {}) => ({
    entity: 'fs24_things',
    id,
    row_version: 1,
    reason: 'Entered twice by mistake.',
    ...over,
  });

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
    await db.prisma.$executeRawUnsafe(`create table fs24_parents (id text primary key)`);
    await db.prisma.$executeRawUnsafe(`insert into fs24_parents values ('P-1'), ('P-2')`);
    await db.prisma.$executeRawUnsafe(
      `create table fs24_things (id text primary key, name text not null unique,
         parent_id text not null references fs24_parents (id), note text,
         row_version integer not null default 1)`,
    );
    await db.prisma.$executeRawUnsafe(
      `create table fs24_refs (id serial primary key, thing_id text not null references fs24_things (id))`,
    );
    // A test-only failure switch: an audit row for this record id cannot be written.
    await db.prisma.$executeRawUnsafe(`
      create function fs24_fail_audit() returns trigger language plpgsql as $$
      begin
        if new.record_id = 'T-FAILAUDIT' then raise exception 'forced audit failure'; end if;
        return new;
      end $$`);
    await db.prisma.$executeRawUnsafe(
      `create trigger fs24_fail_audit before insert on audit_log for each row execute function fs24_fail_audit()`,
    );
    const hash = await new Argon2idHasher().hash(GOOD);
    let n = 0;
    for (const role of ROLES) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `94${String(n).padStart(4, '0')}`;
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
    app.get(AdminDeletableRegistry).register(things);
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

  describe('delete', () => {
    it('Admin with a reason: the full row goes to the bin, the row is gone, one audit row, one transaction', async () => {
      await newThing('T-1', 'One', 'P-1', 'a note');
      const r = await del(good('T-1'));
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ entity: 'fs24_things', id: 'T-1' });
      expect(r.body.data.recycle_id).toMatch(/^RCB-[0-9]{6}$/);
      expect(await thing('T-1')).toBeUndefined();
      const bin = (
        await q<{
          id: string;
          table_name: string;
          record_id: string;
          snapshot: unknown;
          reason: string;
          deleted_by: string;
          restored_at: string | null;
        }>(`select * from recycle_bin where record_id = 'T-1'`)
      )[0]!;
      expect(bin).toMatchObject({
        id: r.body.data.recycle_id,
        table_name: 'fs24_things',
        reason: 'Entered twice by mistake.',
        deleted_by: users.admin!.id,
        restored_at: null,
      });
      expect(bin.snapshot).toEqual({
        id: 'T-1',
        name: 'One',
        parent_id: 'P-1',
        note: 'a note',
        row_version: 1,
      });
      const audit = await q<{ reason: string; user_id: string; hr_employee_no: string }>(
        `select reason, user_id, hr_employee_no from audit_log where action = 'ADMIN.DELETED' and record_id = 'T-1'`,
      );
      expect(audit).toEqual([
        {
          reason: 'Entered twice by mistake.',
          user_id: users.admin!.id,
          hr_employee_no: users.admin!.no,
        },
      ]);
    });

    it.each([undefined, null, '', '   '])(
      'reason %p: VALIDATION, the row stays, no bin row, no audit row',
      async (reason) => {
        await newThing('T-2');
        const body: Record<string, unknown> = good('T-2');
        if (reason === undefined) delete body.reason;
        else body.reason = reason;
        const r = await del(body);
        expect(r.status).toBe(400);
        expect(r.body.error.code).toBe('VALIDATION');
        expect(r.body.error.fields).toEqual([
          expect.objectContaining({ path: 'reason', code: 'REQUIRED' }),
        ]);
        expect(await thing('T-2')).toBeDefined();
        expect(await count(`recycle_bin where record_id = 'T-2'`)).toBe(0);
        expect(await count(`audit_log where action = 'ADMIN.DELETED' and record_id = 'T-2'`)).toBe(
          0,
        );
        await db.prisma.$executeRawUnsafe(`delete from fs24_things where id = 'T-2'`);
      },
    );

    it('a referenced record answers 409 BLOCKED_BY_RULE and is kept, with no bin row and no audit row', async () => {
      await newThing('T-3');
      await db.prisma.$executeRawUnsafe(`insert into fs24_refs (thing_id) values ('T-3')`);
      const r = await del(good('T-3'));
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('BLOCKED_BY_RULE');
      expect(r.body.error.rule_id ?? r.body.error.details?.rule_id).toBe('RULE-022');
      expect(await thing('T-3')).toBeDefined();
      expect(await count(`recycle_bin where record_id = 'T-3'`)).toBe(0);
      expect(await count(`audit_log where record_id = 'T-3'`)).toBe(0);
    });

    it('an entity that is not registered is VALIDATION on entity', async () => {
      const r = await del(good('U-1', { entity: 'users' }));
      expect(r.status).toBe(400);
      expect(r.body.error.fields).toEqual([expect.objectContaining({ path: 'entity' })]);
    });

    it('an unknown id is NOT_FOUND; a stale row_version is CONFLICT and the row stays', async () => {
      expect((await del(good('T-NONE'))).status).toBe(404);
      await newThing('T-4');
      const r = await del(good('T-4', { row_version: 5 }));
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('CONFLICT');
      expect(await thing('T-4')).toBeDefined();
    });

    it('a role or user id in the body is an unknown field (the actor comes from the session)', async () => {
      await newThing('T-5');
      for (const extra of [{ role: 'admin' }, { user_id: 'USR-0001' }]) {
        const r = await del(good('T-5', extra));
        expect(r.status).toBe(400);
      }
      expect(await thing('T-5')).toBeDefined();
    });

    it('a snapshot over 50,000 characters is refused with VALIDATION and the row stays', async () => {
      await newThing('T-6', 'Big', 'P-1', 'x'.repeat(50500));
      const r = await del(good('T-6'));
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION');
      expect(await thing('T-6')).toBeDefined();
      expect(await count(`recycle_bin where record_id = 'T-6'`)).toBe(0);
    });

    it('a failed audit write rolls back the whole delete: the row stays and there is no bin row', async () => {
      await newThing('T-FAILAUDIT');
      const r = await del(good('T-FAILAUDIT'));
      expect(r.status).toBeGreaterThanOrEqual(500);
      expect(await thing('T-FAILAUDIT')).toBeDefined();
      expect(await count(`recycle_bin where record_id = 'T-FAILAUDIT'`)).toBe(0);
    });
  });

  describe('restore', () => {
    const deleteAndGet = async (id: string, name = id, parent = 'P-1'): Promise<string> => {
      await newThing(id, name, parent, 'kept');
      const r = await del(good(id));
      expect(r.status).toBe(200);
      return r.body.data.recycle_id as string;
    };

    it('puts the row back exactly as it was, marks the bin row restored and audits it with the reason', async () => {
      const rcb = await deleteAndGet('R-1');
      const r = await restore({ recycle_id: rcb, reason: 'Deleted by mistake.' });
      expect(r.status).toBe(200);
      expect(r.body.data).toEqual({ recycle_id: rcb, entity: 'fs24_things', id: 'R-1' });
      expect(await thing('R-1')).toEqual({
        id: 'R-1',
        name: 'R-1',
        parent_id: 'P-1',
        note: 'kept',
        row_version: 1,
      });
      const bin = (
        await q<{ restored_by: string; restored_at: string }>(
          `select restored_by, restored_at from recycle_bin where id = '${rcb}'`,
        )
      )[0]!;
      expect(bin.restored_by).toBe(users.admin!.id);
      expect(bin.restored_at).not.toBeNull();
      const audit = await q<{ reason: string; user_id: string }>(
        `select reason, user_id from audit_log where action = 'ADMIN.RESTORED' and record_id = 'R-1'`,
      );
      expect(audit).toEqual([{ reason: 'Deleted by mistake.', user_id: users.admin!.id }]);
    });

    it('a second restore of the same bin row is CONFLICT and changes nothing', async () => {
      const rcb = await deleteAndGet('R-2');
      expect((await restore({ recycle_id: rcb, reason: 'Back.' })).status).toBe(200);
      const again = await restore({ recycle_id: rcb, reason: 'Back again.' });
      expect(again.status).toBe(409);
      expect(await count(`audit_log where action = 'ADMIN.RESTORED' and record_id = 'R-2'`)).toBe(
        1,
      );
    });

    it('a unique-key conflict is CONFLICT, the bin row stays unrestored and nothing is half done', async () => {
      const rcb = await deleteAndGet('R-3', 'Shared name');
      await newThing('R-3b', 'Shared name');
      const r = await restore({ recycle_id: rcb, reason: 'Back.' });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('CONFLICT');
      expect(r.body.error.message).toBe('A record with the same unique key already exists.');
      expect(await thing('R-3')).toBeUndefined();
      expect(
        (
          await q<{ restored_at: string | null }>(
            `select restored_at from recycle_bin where id = '${rcb}'`,
          )
        )[0]!.restored_at,
      ).toBeNull();
      expect(await count(`audit_log where action = 'ADMIN.RESTORED' and record_id = 'R-3'`)).toBe(
        0,
      );
    });

    it('a missing parent is CONFLICT with the clear cause, and nothing changes', async () => {
      const rcb = await deleteAndGet('R-4', 'R-4', 'P-2');
      await db.prisma.$executeRawUnsafe(`delete from fs24_parents where id = 'P-2'`);
      const r = await restore({ recycle_id: rcb, reason: 'Back.' });
      expect(r.status).toBe(409);
      expect(r.body.error.message).toBe('A parent record of this row no longer exists.');
      expect(await thing('R-4')).toBeUndefined();
      expect(await count(`recycle_bin where id = '${rcb}' and restored_at is null`)).toBe(1);
      await db.prisma.$executeRawUnsafe(`insert into fs24_parents values ('P-2')`);
      expect((await restore({ recycle_id: rcb, reason: 'Back now.' })).status).toBe(200);
    });

    it('needs a reason; an unknown or malformed bin id is refused', async () => {
      const rcb = await deleteAndGet('R-5');
      const noReason = await restore({ recycle_id: rcb });
      expect(noReason.status).toBe(400);
      expect(noReason.body.error.fields).toEqual([
        expect.objectContaining({ path: 'reason', code: 'REQUIRED' }),
      ]);
      expect(await thing('R-5')).toBeUndefined();
      expect((await restore({ recycle_id: 'RCB-999999', reason: 'x' })).status).toBe(404);
      expect((await restore({ recycle_id: 'nope', reason: 'x' })).status).toBe(400);
    });
  });

  describe('database guard on recycle_bin', () => {
    it('rejects DELETE, TRUNCATE and any UPDATE other than the one-time restored columns', async () => {
      const deleted = (await q<{ id: string }>('select id from recycle_bin limit 1'))[0];
      expect(deleted).toBeDefined();
      const id = deleted!.id;
      await expect(q(`delete from recycle_bin where id = '${id}'`)).rejects.toThrow(/append-only/);
      await expect(q('truncate recycle_bin')).rejects.toThrow(/append-only/);
      await expect(
        q(`update recycle_bin set reason = 'edited' where id = '${id}'`),
      ).rejects.toThrow(/append-only/);
    });
  });

  describe('reads', () => {
    it('list pages newest first with no gap or duplicate, and get returns the snapshot', async () => {
      for (const n of [1, 2, 3, 4, 5]) {
        await newThing(`L-${n}`);
        expect((await del(good(`L-${n}`))).status).toBe(200);
      }
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i += 1) {
        const r = await call('GET', `/api/v1/recycle?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        expect(r.status).toBe(200);
        expect(r.body.data.length).toBeLessThanOrEqual(2);
        for (const row of r.body.data) {
          expect(row).not.toHaveProperty('snapshot');
          seen.push(row.id);
        }
        if (!r.body.meta.page.has_more) break;
        cursor = r.body.meta.page.next_cursor;
      }
      const all = (
        await q<{ id: string }>(`select id from recycle_bin order by deleted_at desc, id desc`)
      ).map((x) => x.id);
      expect(seen).toEqual(all);
      expect(new Set(seen).size).toBe(seen.length);
      const one = await call('GET', `/api/v1/recycle/${seen[0]}`);
      expect(one.status).toBe(200);
      expect(one.body.data.snapshot).toMatchObject({ id: expect.any(String) });
      expect((await call('GET', '/api/v1/recycle/RCB-999999')).status).toBe(404);
      expect((await call('GET', '/api/v1/recycle?limit=51')).status).toBe(400);
      expect((await call('GET', '/api/v1/recycle?owner=x')).status).toBe(400);
    });
  });

  describe('who may use the bin (PERM-114: Admin only)', () => {
    it.each(NOT_ADMIN)(
      '%s gets FORBIDDEN on every route and the denied attempt is audited',
      async (role) => {
        await newThing(`F-${role}`);
        const rcb = 'RCB-000001';
        const routes: [string, string, unknown][] = [
          ['POST', '/api/v1/admin/delete', good(`F-${role}`)],
          ['POST', '/api/v1/admin/restore', { recycle_id: rcb, reason: 'x' }],
          ['GET', '/api/v1/recycle', undefined],
          ['GET', `/api/v1/recycle/${rcb}`, undefined],
        ];
        for (const [method, path, body] of routes) {
          const before = await count(
            `audit_log where action = 'PERMISSION.DENIED' and user_id = '${users[role]!.id}'`,
          );
          const r = await call(method, path, body, role);
          expect(r.status).toBe(403);
          expect(r.body.error.code).toBe('FORBIDDEN');
          expect(
            await count(
              `audit_log where action = 'PERMISSION.DENIED' and user_id = '${users[role]!.id}'`,
            ),
          ).toBe(before + 1);
        }
        expect(await thing(`F-${role}`)).toBeDefined();
      },
    );

    it('no session gives 401', async () => {
      const res = await fetch(`${base}/api/v1/recycle`);
      expect(res.status).toBe(401);
    });
  });

  describe('pgCodeOf', () => {
    it('finds the SQLSTATE in the places a database client puts it', () => {
      expect(pgCodeOf({ meta: { code: '23505' } })).toBe('23505');
      expect(pgCodeOf({ cause: { originalCode: '23503' } })).toBe('23503');
      expect(pgCodeOf(new Error('x'))).toBeUndefined();
      expect(pgCodeOf(null)).toBeUndefined();
    });
  });
});
