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
import { DeactivationHookRegistry } from './deactivation-hook.registry.js';
import { QueueService } from './queue.service.js';

const GOOD = 'Synthetic-pass-1';
const WEB = 'https://web.example.test';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];
const RESOLVERS: readonly Role[] = ['supervisor', 'manager', 'senior'];
const DENIED: readonly Role[] = ['officer', 'admin'];

const openItems: Record<string, string[]> = {};
const applied: string[] = [];

// FS-24 T5: the deactivation hook registry and the reassignment queue (PERM-116).
describe('Reassignment queue HTTP API (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-20');
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  const users: Record<string, { id: string; no: string }> = {};
  const cookies: Partial<Record<Role, string>> = {};

  async function call(method: string, path: string, body?: unknown, role: Role = 'supervisor') {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1', cookie: cookies[role]! },
      body: body === undefined ? undefined : JSON.stringify(body),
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
  const count = async (sql: string): Promise<number> =>
    (await q<{ n: number }>(`select count(*)::int as n from ${sql}`))[0]!.n;
  const enqueue = async (person: string, items: string[], cause = 'Deactivated: resigned.') => {
    openItems[person] = items;
    const uow = app.get(UnitOfWork);
    return uow.run((tx) => app.get(QueueService).enqueueForDeactivation(tx, { id: person }, cause));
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
    app.get(DeactivationHookRegistry).register({
      sourceType: 'fs24_items',
      async findOpenItems(_tx, personId) {
        return openItems[personId] ?? [];
      },
      async onReassign(_tx, sourceId, newAssignee) {
        applied.push(`reassign:${sourceId}:${newAssignee}`);
      },
      async onClose(_tx, sourceId, reason) {
        applied.push(`close:${sourceId}:${reason}`);
      },
    });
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

  describe('enqueue through the registry', () => {
    it('queues each open item with the previous owner and the cause, and skips an item already open', async () => {
      const ids = await enqueue('PERSON-1', ['I-1', 'I-2']);
      expect(ids).toHaveLength(2);
      const rows = await q<Record<string, unknown>>(
        `select * from reassignment_queue where source_id in ('I-1','I-2') order by source_id`,
      );
      expect(rows[0]).toMatchObject({
        source_type: 'fs24_items',
        previous_owner: 'PERSON-1',
        reason: 'Deactivated: resigned.',
        status: 'Queued',
        row_version: 1,
      });
      expect(await enqueue('PERSON-1', ['I-1', 'I-2'])).toHaveLength(0);
      expect(await count(`reassignment_queue where source_id in ('I-1','I-2')`)).toBe(2);
    });

    it('a registry refuses a second hook for the same source type', () => {
      expect(() =>
        app.get(DeactivationHookRegistry).register({
          sourceType: 'fs24_items',
          async findOpenItems() {
            return [];
          },
        }),
      ).toThrow();
    });
  });

  describe('list', () => {
    it('pages newest first with no gap or duplicate, and filters by status', async () => {
      await enqueue('PERSON-2', ['L-1', 'L-2', 'L-3', 'L-4', 'L-5']);
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 10; i++) {
        const r = await call(
          'GET',
          `/api/v1/queue?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        );
        expect(r.status).toBe(200);
        for (const it of r.body.data) seen.push(it.id);
        cursor = r.body.meta.page.next_cursor;
        if (!r.body.meta.page.has_more) break;
      }
      const total = await count(`reassignment_queue`);
      expect(seen).toHaveLength(total);
      expect(new Set(seen).size).toBe(total);
      const closed = await call('GET', '/api/v1/queue?status=Closed');
      expect(closed.status).toBe(200);
      expect(closed.body.data.every((x: { status: string }) => x.status === 'Closed')).toBe(true);
    });

    it('a bad limit is VALIDATION', async () => {
      expect((await call('GET', '/api/v1/queue?limit=51')).status).toBe(400);
    });
  });

  describe('reassign and close', () => {
    const itemId = async (src: string) =>
      (
        await q<{ id: string; row_version: number }>(
          `select id, row_version from reassignment_queue where source_id = '${src}'`,
        )
      )[0]!;

    it('reassign: status history, audit row, the hook handler and the resolver are recorded', async () => {
      await enqueue('PERSON-3', ['R-1']);
      const it = await itemId('R-1');
      const r = await call('POST', `/api/v1/queue/${it.id}/reassign`, {
        row_version: it.row_version,
        new_assignee: users.officer!.id,
        remark: 'Covering.',
      });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        status: 'Reassigned',
        new_assignee: users.officer!.id,
        row_version: 2,
      });
      expect(applied).toContain(`reassign:R-1:${users.officer!.id}`);
      expect(
        await count(
          `status_history where entity = 'reassignment_queue' and record_id = '${it.id}' and to_status = 'Reassigned'`,
        ),
      ).toBe(1);
      expect(
        await count(
          `audit_log where action = 'QUEUE.REASSIGNED' and record_id = '${it.id}' and user_id = '${users.supervisor!.id}'`,
        ),
      ).toBe(1);
    });

    it('reassign to an unknown user is VALIDATION and nothing changes', async () => {
      await enqueue('PERSON-4', ['R-2']);
      const it = await itemId('R-2');
      const r = await call('POST', `/api/v1/queue/${it.id}/reassign`, {
        row_version: it.row_version,
        new_assignee: 'USR-9999',
      });
      expect(r.status).toBe(400);
      expect((await itemId('R-2')).row_version).toBe(1);
      expect(
        await count(`audit_log where action = 'QUEUE.REASSIGNED' and record_id = '${it.id}'`),
      ).toBe(0);
    });

    it('close needs a reason, then writes history and audit with that reason', async () => {
      await enqueue('PERSON-5', ['C-1']);
      const it = await itemId('C-1');
      const bad = await call('POST', `/api/v1/queue/${it.id}/close`, {
        row_version: it.row_version,
      });
      expect(bad.status).toBe(400);
      const blank = await call('POST', `/api/v1/queue/${it.id}/close`, {
        row_version: it.row_version,
        reason: '   ',
      });
      expect(blank.status).toBe(400);
      expect((await itemId('C-1')).row_version).toBe(1);
      const ok = await call(
        'POST',
        `/api/v1/queue/${it.id}/close`,
        { row_version: it.row_version, reason: 'No longer needed.' },
        'manager',
      );
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({ status: 'Closed', resolution: 'closed' });
      expect(applied).toContain('close:C-1:No longer needed.');
      expect(
        await count(`status_history where record_id = '${it.id}' and to_status = 'Closed'`),
      ).toBe(1);
      expect(
        await count(
          `audit_log where action = 'QUEUE.CLOSED' and record_id = '${it.id}' and reason = 'No longer needed.'`,
        ),
      ).toBe(1);
    });

    it('a second resolve is CONFLICT and a stale row_version is CONFLICT', async () => {
      await enqueue('PERSON-6', ['S-1', 'S-2']);
      const a = await itemId('S-1');
      const body = { row_version: a.row_version, reason: 'Done.' };
      expect((await call('POST', `/api/v1/queue/${a.id}/close`, body)).status).toBe(200);
      expect((await call('POST', `/api/v1/queue/${a.id}/close`, body)).status).toBe(409);
      const b = await itemId('S-2');
      expect(
        (await call('POST', `/api/v1/queue/${b.id}/close`, { row_version: 7, reason: 'Done.' }))
          .status,
      ).toBe(409);
    });

    it('an unknown id is NOT_FOUND', async () => {
      expect(
        (await call('POST', '/api/v1/queue/RAQ-999999/close', { row_version: 1, reason: 'x' }))
          .status,
      ).toBe(404);
    });

    it('a failed audit write rolls the resolve back', async () => {
      await enqueue('PERSON-7', ['F-1']);
      const it = await itemId('F-1');
      await db.prisma.$executeRawUnsafe(
        `create or replace function fs24_q_fail() returns trigger language plpgsql as $$ begin if new.action = 'QUEUE.CLOSED' then raise exception 'forced'; end if; return new; end $$`,
      );
      await db.prisma.$executeRawUnsafe(
        `create trigger fs24_q_fail before insert on audit_log for each row execute function fs24_q_fail()`,
      );
      try {
        const r = await call('POST', `/api/v1/queue/${it.id}/close`, {
          row_version: it.row_version,
          reason: 'Fail.',
        });
        expect(r.status).toBeGreaterThanOrEqual(500);
      } finally {
        await db.prisma.$executeRawUnsafe(`drop trigger fs24_q_fail on audit_log`);
      }
      const after = (
        await q<{ status: string; row_version: number }>(
          `select status, row_version from reassignment_queue where id = '${it.id}'`,
        )
      )[0]!;
      expect(after).toMatchObject({ status: 'Queued', row_version: 1 });
      expect(await count(`status_history where record_id = '${it.id}'`)).toBe(0);
    });
  });

  describe('who may use the queue (PERM-116: Supervisor, Manager, Senior Training Manager)', () => {
    it.each(RESOLVERS)('%s may list', async (role) => {
      expect((await call('GET', '/api/v1/queue', undefined, role)).status).toBe(200);
    });
    it.each(RESOLVERS)('%s may reassign and close', async (role) => {
      await enqueue('PERSON-9', ['A-' + role, 'C-' + role]);
      const row = async (src: string) =>
        (
          await q<{ id: string; row_version: number }>(
            `select id, row_version from reassignment_queue where source_id = '${src}'`,
          )
        )[0]!;
      const a = await row('A-' + role);
      const re = await call(
        'POST',
        `/api/v1/queue/${a.id}/reassign`,
        { row_version: a.row_version, new_assignee: users.officer!.id },
        role,
      );
      expect(re.status).toBe(200);
      const c = await row('C-' + role);
      const cl = await call(
        'POST',
        `/api/v1/queue/${c.id}/close`,
        { row_version: c.row_version, reason: 'No longer needed.' },
        role,
      );
      expect(cl.status).toBe(200);
    });
    it.each(DENIED)('%s gets FORBIDDEN on every route and no row changes', async (role) => {
      await enqueue('PERSON-8', ['D-' + role]);
      const it = (
        await q<{ id: string; row_version: number }>(
          `select id, row_version from reassignment_queue where source_id = 'D-${role}'`,
        )
      )[0]!;
      expect((await call('GET', '/api/v1/queue', undefined, role)).status).toBe(403);
      expect(
        (
          await call(
            'POST',
            `/api/v1/queue/${it.id}/close`,
            { row_version: it.row_version, reason: 'x' },
            role,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await call(
            'POST',
            `/api/v1/queue/${it.id}/reassign`,
            { row_version: it.row_version, new_assignee: users.officer!.id },
            role,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await q<{ status: string }>(`select status from reassignment_queue where id = '${it.id}'`)
        )[0]!.status,
      ).toBe('Queued');
    });
  });
});
