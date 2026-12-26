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

/** A clearly fake person: synthetic values only (D096, D097). */
const person = (n: number, extra: Record<string, unknown> = {}) => ({
  first_name: 'Test',
  last_name: `Person ${String(n).padStart(3, '0')}`,
  mobile: `0900000${String(n).padStart(4, '0')}`,
  ...extra,
});

// FS-34 T3 and T4: the persons HTTP API per endpoint and per role from the FS-18 seed, on synthetic data.
describe('Persons HTTP API (integration, real PostgreSQL)', () => {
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

  async function call(method: string, path: string, opts: { body?: unknown; role?: Role } = {}) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (method !== 'GET') headers['x-tdms-csrf'] = '1';
    const cookie = opts.role ? cookies[opts.role] : undefined;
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
  const create = async (n: number, extra: Record<string, unknown> = {}) => {
    const r = await call('POST', '/api/v1/persons', { role: 'admin', body: person(n, extra) });
    expect(r.status).toBe(201);
    return r.body.data as { id: string; row_version: number };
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
    await db.prisma.$executeRawUnsafe(
      `insert into brands (id, code, name) values ('BRD-0001', 'TST', 'Test Brand')`,
    );
    await db.prisma.$executeRawUnsafe(
      `insert into locations (id, location_type, name, brand_id) values ('LOC-0001', 'Store', 'Test Store 1', 'BRD-0001')`,
    );
    await db.prisma.$executeRawUnsafe(
      `insert into positions (id, name, level, requires_ho_techval) values ('POS-0001', 'Test Position 1', 'staff', false)`,
    );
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

  describe('create and read', () => {
    it('Admin creates a person: 201, the DTO, a normalised mobile, history none, one audit row of ids only', async () => {
      const r = await call('POST', '/api/v1/persons', {
        role: 'admin',
        body: {
          ...person(1),
          mobile: '+63 900 000 0001',
          middle_name: ' ',
          birth_date: '2000-01-31',
        },
      });
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({
        id: 'PER-000001',
        first_name: 'Test',
        middle_name: null,
        last_name: 'Person 001',
        mobile: '09000000001',
        birth_date: '2000-01-31',
        is_active: true,
        merged_into_id: null,
        row_version: 1,
      });
      const audit = await db.prisma.$queryRawUnsafe<
        {
          user_id: string;
          hr_employee_no: string;
          old_value: unknown;
          new_value: unknown;
          reason: string | null;
        }[]
      >(
        `select user_id, hr_employee_no, old_value, new_value, reason from audit_log where action = 'PERSON.CREATED'`,
      );
      expect(audit).toEqual([
        {
          user_id: users.admin!.id,
          hr_employee_no: users.admin!.no,
          old_value: null,
          new_value: null,
          reason: null,
        },
      ]);
    });

    it('reads: get returns the person with its aliases; unknown and malformed ids give NOT_FOUND', async () => {
      const r = await call('GET', '/api/v1/persons/PER-000001', { role: 'manager' });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ id: 'PER-000001', aliases: [] });
      expect((await call('GET', '/api/v1/persons/PER-999999', { role: 'manager' })).status).toBe(
        404,
      );
      expect((await call('GET', '/api/v1/persons/not-an-id', { role: 'manager' })).status).toBe(
        404,
      );
    });

    it('lists active persons in id order with cursor paging', async () => {
      for (const n of [2, 3]) await create(n);
      const first = await call('GET', '/api/v1/persons?page_size=2', { role: 'senior' });
      expect(first.status).toBe(200);
      expect(first.body.data.map((p: { id: string }) => p.id)).toEqual([
        'PER-000001',
        'PER-000002',
      ]);
      expect(first.body.meta.page).toMatchObject({
        mode: 'cursor',
        has_more: true,
        next_cursor: 'PER-000002',
      });
      const next = await call('GET', '/api/v1/persons?page_size=2&cursor=PER-000002', {
        role: 'senior',
      });
      expect(next.body.data.map((p: { id: string }) => p.id)).toEqual(['PER-000003']);
      expect(next.body.meta.page.has_more).toBe(false);
    });

    it('refuses a bad body with VALIDATION that never echoes the value', async () => {
      for (const body of [
        { first_name: 'Test' },
        { ...person(9), mobile: '12' },
        { ...person(9), extra: 1 },
      ]) {
        const r = await call('POST', '/api/v1/persons', { role: 'admin', body });
        expect(r.status).toBe(400);
        expect(r.body.error.code).toBe('VALIDATION');
        expect(JSON.stringify(r.body.error)).not.toMatch(/Person 009|0900000009/);
      }
      expect(
        (await call('GET', '/api/v1/persons?include_inactive=maybe', { role: 'admin' })).status,
      ).toBe(400);
    });
  });

  describe('permissions (L1, option A)', () => {
    it.each(['officer', 'supervisor'] as const)(
      '%s is denied every person route (PERM-061 denies O and S)',
      async (role) => {
        expect((await call('GET', '/api/v1/persons', { role })).status).toBe(403);
        expect((await call('POST', '/api/v1/persons', { role, body: person(50) })).status).toBe(
          403,
        );
      },
    );
    it.each(['manager', 'senior'] as const)('%s reads but cannot write', async (role) => {
      expect((await call('GET', '/api/v1/persons', { role })).status).toBe(200);
      expect(
        (await call('POST', '/api/v1/persons/duplicate-check', { role, body: person(50) })).status,
      ).toBe(200);
      for (const [method, path, body] of [
        ['POST', '/api/v1/persons', person(50)],
        ['PATCH', '/api/v1/persons/PER-000001', { row_version: 1, suffix: 'Jr' }],
        [
          'POST',
          '/api/v1/persons/PER-000001/aliases',
          { alias_type: 'TEMP', value: 'X1', valid_from: '2026-01-01' },
        ],
        ['POST', '/api/v1/persons/PER-000001/deactivate', { row_version: 1, reason: 'x' }],
        ['POST', '/api/v1/persons/PER-000001/reactivate', { row_version: 1, reason: 'x' }],
      ] as const)
        expect((await call(method, path, { role, body })).status).toBe(403);
    });
    it('no session gives 401 and nothing is written', async () => {
      const before = await count('persons');
      expect((await call('POST', '/api/v1/persons', { body: person(51) })).status).toBe(401);
      expect((await call('GET', '/api/v1/persons')).status).toBe(401);
      expect(await count('persons')).toBe(before);
    });
  });

  describe('edit, deactivate and reactivate', () => {
    it('edit bumps row_version, writes one history row per changed field and an audit row of field names only', async () => {
      const p = await create(10);
      const r = await call('PATCH', `/api/v1/persons/${p.id}`, {
        role: 'admin',
        body: { row_version: 1, suffix: 'Jr', mobile: '0900 000 9999' },
      });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ suffix: 'Jr', mobile: '09000009999', row_version: 2 });
      const hist = await db.prisma.$queryRawUnsafe<{ field: string }[]>(
        `select field from record_history where entity = 'persons' and record_id = '${p.id}' order by field`,
      );
      expect(hist.map((h) => h.field)).toEqual(['mobile', 'suffix']);
      const audit = await db.prisma.$queryRawUnsafe<{ new_value: unknown }[]>(
        `select new_value from audit_log where action = 'PERSON.UPDATED' and record_id = '${p.id}'`,
      );
      expect(audit).toEqual([{ new_value: { fields: ['suffix', 'mobile'] } }]);
      expect(JSON.stringify(audit)).not.toMatch(/Jr|0900/);
    });

    it('a stale row_version gives CONFLICT and changes nothing; an empty edit is VALIDATION', async () => {
      const p = await create(11);
      const stale = await call('PATCH', `/api/v1/persons/${p.id}`, {
        role: 'admin',
        body: { row_version: 5, suffix: 'Sr' },
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('CONFLICT');
      expect(
        (
          await call('PATCH', `/api/v1/persons/${p.id}`, {
            role: 'admin',
            body: { row_version: 1 },
          })
        ).status,
      ).toBe(400);
      expect(await count(`record_history where record_id = '${p.id}'`)).toBe(0);
    });

    it('deactivate needs a reason; the person leaves the active list, stays readable and keeps its history', async () => {
      const p = await create(12);
      await call('PATCH', `/api/v1/persons/${p.id}`, {
        role: 'admin',
        body: { row_version: 1, suffix: 'Jr' },
      });
      const noReason = await call('POST', `/api/v1/persons/${p.id}/deactivate`, {
        role: 'admin',
        body: { row_version: 2 },
      });
      expect(noReason.status).toBe(400);
      const ok = await call('POST', `/api/v1/persons/${p.id}/deactivate`, {
        role: 'admin',
        body: { row_version: 2, reason: 'Synthetic test' },
      });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({ is_active: false, row_version: 3 });
      const active = await call('GET', '/api/v1/persons?page_size=50', { role: 'admin' });
      expect(active.body.data.map((x: { id: string }) => x.id)).not.toContain(p.id);
      const all = await call('GET', '/api/v1/persons?include_inactive=true', { role: 'admin' });
      expect(all.body.data.map((x: { id: string }) => x.id)).toContain(p.id);
      expect((await call('GET', `/api/v1/persons/${p.id}`, { role: 'manager' })).status).toBe(200);
      expect(await count(`record_history where entity = 'persons' and record_id = '${p.id}'`)).toBe(
        2,
      );
      expect(
        await count(
          `audit_log where action = 'PERSON.DEACTIVATED' and record_id = '${p.id}' and reason = 'Synthetic test'`,
        ),
      ).toBe(1);
      // the same status again is no change
      const again = await call('POST', `/api/v1/persons/${p.id}/deactivate`, {
        role: 'admin',
        body: { row_version: 3, reason: 'Again' },
      });
      expect(again.body.data.row_version).toBe(3);
      const back = await call('POST', `/api/v1/persons/${p.id}/reactivate`, {
        role: 'admin',
        body: { row_version: 3, reason: 'Returned' },
      });
      expect(back.body.data).toMatchObject({ is_active: true, row_version: 4 });
    });

    it('there is no delete route', async () => {
      const p = await create(13);
      expect((await call('DELETE', `/api/v1/persons/${p.id}`, { role: 'admin' })).status).toBe(404);
      expect(await count(`persons where id = '${p.id}'`)).toBe(1);
    });
  });

  describe('duplicate check D006', () => {
    it('a hit gives CONFLICT with a fixed message and writes nothing; the matches come from the read-only check', async () => {
      const before = await count('persons');
      const dup = { ...person(1), first_name: ' TEST ', mobile: '+63 900 000 0001' };
      const r = await call('POST', '/api/v1/persons', { role: 'admin', body: dup });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('CONFLICT');
      expect(r.body.error.message).toBe('A possible duplicate person exists.');
      expect(JSON.stringify(r.body.error)).not.toMatch(/Person 001|0900000001/);
      expect(await count('persons')).toBe(before);
      const matches = await call('POST', '/api/v1/persons/duplicate-check', {
        role: 'admin',
        body: dup,
      });
      expect(matches.body.data.possible_matches.map((m: { id: string }) => m.id)).toEqual([
        'PER-000001',
      ]);
      expect(matches.body.data.possible_matches[0]).not.toHaveProperty('mobile');
      expect(matches.body.data.possible_matches[0]).not.toHaveProperty('birth_date');
    });

    it('four parallel creates of the same person make exactly one; the rest get CONFLICT', async () => {
      const before = await count('persons');
      const body = { ...person(7), first_name: 'Race', last_name: 'Twin', mobile: '09000000777' };
      const rs = await Promise.all(
        [1, 2, 3, 4].map(() => call('POST', '/api/v1/persons', { role: 'admin', body })),
      );
      expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
      expect(rs.filter((r) => r.status === 409)).toHaveLength(3);
      expect(await count('persons')).toBe(before + 1);
    });

    it('a no-break space inside a name is the same name for the duplicate check', async () => {
      const dup = { ...person(1), first_name: 'Test\u00a0', last_name: 'Person\u00a0001' };
      const r = await call('POST', '/api/v1/persons', { role: 'admin', body: dup });
      expect(r.status).toBe(409);
    });

    it('a miss creates: same name with another mobile, and same mobile with another name', async () => {
      expect(
        (
          await call('POST', '/api/v1/persons', {
            role: 'admin',
            body: { ...person(1), mobile: '09000008888' },
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await call('POST', '/api/v1/persons', {
            role: 'admin',
            body: { ...person(1), first_name: 'Other' },
          })
        ).status,
      ).toBe(201);
    });

    it('a different birth date is not a hit when both sides have one; a missing one still is', async () => {
      const a = await create(20, { birth_date: '2001-05-05' });
      expect(a.id).toBeDefined();
      const other = await call('POST', '/api/v1/persons', {
        role: 'admin',
        body: { ...person(20), birth_date: '2001-05-06' },
      });
      expect(other.status).toBe(201);
      const none = await call('POST', '/api/v1/persons', {
        role: 'admin',
        body: { ...person(20), birth_date: null },
      });
      expect(none.status).toBe(409);
    });

    it('an override needs confirm_not_duplicate and a reason; the audit row records it with ids only', async () => {
      const noReason = await call('POST', '/api/v1/persons', {
        role: 'admin',
        body: { ...person(3), confirm_not_duplicate: true },
      });
      expect(noReason.status).toBe(400);
      const ok = await call('POST', '/api/v1/persons', {
        role: 'admin',
        body: { ...person(3), confirm_not_duplicate: true, reason: 'Synthetic twin' },
      });
      expect(ok.status).toBe(201);
      const audit = await db.prisma.$queryRawUnsafe<{ new_value: unknown; reason: string }[]>(
        `select new_value, reason from audit_log where action = 'PERSON.CREATED' and record_id = '${ok.body.data.id}'`,
      );
      expect(audit).toEqual([
        {
          new_value: { duplicate_override: true, matched_ids: ['PER-000003'] },
          reason: 'Synthetic twin',
        },
      ]);
    });

    it('the read-only check returns matches and writes nothing; Manager may call it', async () => {
      const before = await count('persons');
      const r = await call('POST', '/api/v1/persons/duplicate-check', {
        role: 'manager',
        body: person(2),
      });
      expect(r.status).toBe(200);
      expect(r.body.data.possible_matches.map((m: { id: string }) => m.id)).toEqual(['PER-000002']);
      const miss = await call('POST', '/api/v1/persons/duplicate-check', {
        role: 'manager',
        body: person(777),
      });
      expect(miss.body.data.possible_matches).toEqual([]);
      expect(await count('persons')).toBe(before);
    });
  });

  describe('aliases', () => {
    it('adds an alias with a window; reads it back; an overlapping window of the same value is refused', async () => {
      const p = await create(30);
      const body = {
        alias_type: 'TEMP',
        value: ' tmp-30 ',
        valid_from: '2026-01-01',
        valid_to: '2026-03-31',
      };
      const r = await call('POST', `/api/v1/persons/${p.id}/aliases`, { role: 'admin', body });
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({
        person_id: p.id,
        alias_type: 'TEMP',
        value: 'TMP-30',
        valid_from: '2026-01-01',
        valid_to: '2026-03-31',
      });
      const overlap = await call('POST', `/api/v1/persons/${p.id}/aliases`, {
        role: 'admin',
        body: { ...body, valid_from: '2026-03-31', valid_to: null },
      });
      expect(overlap.status).toBe(400);
      const next = await call('POST', `/api/v1/persons/${p.id}/aliases`, {
        role: 'admin',
        body: { ...body, valid_from: '2026-04-01', valid_to: null },
      });
      expect(next.status).toBe(201);
      const other = await create(31);
      const clash = await call('POST', `/api/v1/persons/${other.id}/aliases`, {
        role: 'admin',
        body: { ...body, valid_from: '2026-05-01', valid_to: null },
      });
      expect(clash.status).toBe(400);
      const got = await call('GET', `/api/v1/persons/${p.id}`, { role: 'manager' });
      expect(got.body.data.aliases.map((a: { value: string }) => a.value)).toEqual([
        'TMP-30',
        'TMP-30',
      ]);
      expect(
        await count(
          `audit_log where action = 'PERSON.ALIAS_ADDED' and record_id like 'PAL-%' and new_value->>'person_id' = '${p.id}'`,
        ),
      ).toBe(2);
    });

    it('end-dates an alias once, not before it starts; an unknown alias or person is NOT_FOUND', async () => {
      const p = await create(32);
      const a = await call('POST', `/api/v1/persons/${p.id}/aliases`, {
        role: 'admin',
        body: { alias_type: 'HR_NO', value: '9990032', valid_from: '2026-02-01' },
      });
      const id = a.body.data.id as string;
      const early = await call('POST', `/api/v1/persons/${p.id}/aliases/${id}/end-date`, {
        role: 'admin',
        body: { valid_to: '2026-01-31' },
      });
      expect(early.status).toBe(400);
      const ok = await call('POST', `/api/v1/persons/${p.id}/aliases/${id}/end-date`, {
        role: 'admin',
        body: { valid_to: '2026-06-30' },
      });
      expect(ok.status).toBe(200);
      expect(ok.body.data.valid_to).toBe('2026-06-30');
      const twice = await call('POST', `/api/v1/persons/${p.id}/aliases/${id}/end-date`, {
        role: 'admin',
        body: { valid_to: '2026-07-31' },
      });
      expect(twice.status).toBe(400);
      expect(
        (
          await call('POST', `/api/v1/persons/${p.id}/aliases/PAL-999999/end-date`, {
            role: 'admin',
            body: { valid_to: '2026-07-31' },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await call('POST', `/api/v1/persons/PER-999999/aliases`, {
            role: 'admin',
            body: { alias_type: 'TEMP', value: 'Z', valid_from: '2026-01-01' },
          })
        ).status,
      ).toBe(404);
      expect(
        await count(
          `audit_log where action = 'PERSON.ALIAS_ENDED' and record_id like 'PAL-%' and new_value->>'person_id' = '${p.id}'`,
        ),
      ).toBe(1);
    });

    it('aliases are never removed: no delete route, and the rows stay', async () => {
      const p = await create(33);
      const a = await call('POST', `/api/v1/persons/${p.id}/aliases`, {
        role: 'admin',
        body: { alias_type: 'TEMP', value: 'KEEP-33', valid_from: '2026-01-01' },
      });
      expect(
        (
          await call('DELETE', `/api/v1/persons/${p.id}/aliases/${a.body.data.id}`, {
            role: 'admin',
          })
        ).status,
      ).toBe(404);
      expect(await count(`person_aliases where person_id = '${p.id}'`)).toBe(1);
    });
  });

  describe('no-change edit', () => {
    it('a PATCH that changes no value returns the current row, keeps row_version and writes nothing', async () => {
      const p = await create(60);
      const r = await call('PATCH', `/api/v1/persons/${p.id}`, {
        role: 'admin',
        body: { row_version: 1, first_name: 'Test', suffix: null },
      });
      expect(r.status).toBe(200);
      expect(r.body.data.row_version).toBe(1);
      expect(
        await count(`audit_log where record_id = '${p.id}' and action = 'PERSON.UPDATED'`),
      ).toBe(0);
      expect(await count(`record_history where record_id = '${p.id}'`)).toBe(0);
    });
  });

  describe('merge by confirmation (D006, plan item 5)', () => {
    const merge = (id: string, body: unknown, role: Role = 'admin') =>
      call('POST', `/api/v1/persons/${id}/merge`, { role, body });

    it('a preview writes nothing and shows both persons with their row_version', async () => {
      const a = await create(61);
      const b = await create(62);
      const audits = await count('audit_log');
      const r = await merge(a.id, { into_id: b.id });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        merged: false,
        confirm_required: true,
        from: { id: a.id, row_version: 1, is_active: true },
        into: { id: b.id, row_version: 1, is_active: true },
      });
      expect(JSON.stringify(r.body.data)).not.toMatch(/09000000061|mobile|birth/);
      expect(await count('audit_log')).toBe(audits);
      expect(
        await count(`persons where id = '${a.id}' and is_active and merged_into_id is null`),
      ).toBe(1);
    });

    it('a confirm without confirm true is a preview; confirm needs a reason and both row versions', async () => {
      const a = await create(63);
      const b = await create(64);
      for (const body of [
        { into_id: b.id, confirm: true, row_version: 1, into_row_version: 1 },
        { into_id: b.id, confirm: true, reason: 'Same person', into_row_version: 1 },
        { into_id: b.id, confirm: true, reason: 'Same person', row_version: 1 },
      ])
        expect((await merge(a.id, body)).status).toBe(400);
      expect(await count(`persons where id = '${a.id}' and is_active`)).toBe(1);
    });

    it('a confirmed merge deactivates and links the merged-away person, keeps both rows, aliases and history, and writes audit and history rows', async () => {
      const a = await create(65);
      const b = await create(66);
      await call('POST', `/api/v1/persons/${a.id}/aliases`, {
        role: 'admin',
        body: { alias_type: 'TEMP', value: 'MRG-65', valid_from: '2026-01-01' },
      });
      const r = await merge(a.id, {
        into_id: b.id,
        confirm: true,
        reason: 'Same synthetic person entered twice',
        row_version: 1,
        into_row_version: 1,
      });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        merged: true,
        from: { id: a.id, is_active: false, row_version: 2 },
        into: { id: b.id, is_active: true, row_version: 1 },
      });
      const got = await call('GET', `/api/v1/persons/${a.id}`, { role: 'admin' });
      expect(got.body.data).toMatchObject({ is_active: false, merged_into_id: b.id });
      expect(got.body.data.aliases).toHaveLength(1);
      const list = await call('GET', '/api/v1/persons?page_size=50', { role: 'admin' });
      expect(list.body.data.map((x: { id: string }) => x.id)).not.toContain(a.id);
      const audit = await db.prisma.$queryRawUnsafe<
        { new_value: unknown; reason: string; user_id: string }[]
      >(
        `select new_value, reason, user_id from audit_log where action = 'PERSON.MERGED' and record_id = '${a.id}'`,
      );
      expect(audit).toHaveLength(1);
      expect(audit[0]!.new_value).toEqual({ into_id: b.id });
      expect(audit[0]!.reason).toBe('Same synthetic person entered twice');
      const hist = await db.prisma.$queryRawUnsafe<{ field: string }[]>(
        `select field from record_history where entity = 'persons' and record_id = '${a.id}' order by field`,
      );
      expect(hist.map((h) => h.field)).toEqual(['is_active', 'merged_into_id']);
      expect(await count(`persons where id in ('${a.id}', '${b.id}')`)).toBe(2);
    });

    it('a stale row_version on either side answers CONFLICT and writes nothing', async () => {
      const a = await create(67);
      const b = await create(68);
      const base = { confirm: true, reason: 'Same person', into_id: b.id };
      expect((await merge(a.id, { ...base, row_version: 9, into_row_version: 1 })).status).toBe(
        409,
      );
      expect((await merge(a.id, { ...base, row_version: 1, into_row_version: 9 })).status).toBe(
        409,
      );
      expect(
        await count(`audit_log where action = 'PERSON.MERGED' and record_id = '${a.id}'`),
      ).toBe(0);
      expect(await count(`persons where id = '${a.id}' and is_active`)).toBe(1);
    });

    it('a person deactivated after the preview answers CONFLICT (stale row_version), and VALIDATION once the version is current', async () => {
      const a = await create(76);
      const b = await create(77);
      const body = { into_id: b.id, confirm: true, reason: 'Same person' };
      expect((await merge(a.id, { into_id: b.id })).status).toBe(200);
      const off = await call('POST', `/api/v1/persons/${b.id}/deactivate`, {
        role: 'admin',
        body: { row_version: 1, reason: 'Synthetic test' },
      });
      expect(off.status).toBe(200);
      const stale = await merge(a.id, { ...body, row_version: 1, into_row_version: 1 });
      expect(stale.status).toBe(409);
      const staleFrom = await merge(b.id, {
        ...body,
        into_id: a.id,
        row_version: 1,
        into_row_version: 1,
      });
      expect(staleFrom.status).toBe(409);
      const current = await merge(a.id, { ...body, row_version: 1, into_row_version: 2 });
      expect(current.status).toBe(400);
      expect(
        await count(
          `audit_log where action = 'PERSON.MERGED' and record_id in ('${a.id}', '${b.id}')`,
        ),
      ).toBe(0);
      expect(await count(`persons where id = '${a.id}' and is_active`)).toBe(1);
    });

    it('refuses a self-merge, an unknown person, an inactive person and one already merged away', async () => {
      const a = await create(69);
      const b = await create(70);
      const c = await create(71);
      expect((await merge(a.id, { into_id: a.id })).status).toBe(400);
      expect((await merge(a.id, { into_id: 'PER-999999' })).status).toBe(404);
      expect((await merge('PER-999999', { into_id: a.id })).status).toBe(404);
      await call('POST', `/api/v1/persons/${b.id}/deactivate`, {
        role: 'admin',
        body: { row_version: 1, reason: 'Synthetic test' },
      });
      expect((await merge(a.id, { into_id: b.id })).status).toBe(400);
      expect((await merge(b.id, { into_id: a.id })).status).toBe(400);
      const done = await merge(a.id, {
        into_id: c.id,
        confirm: true,
        reason: 'Same person',
        row_version: 1,
        into_row_version: 1,
      });
      expect(done.status).toBe(200);
      expect((await merge(c.id, { into_id: a.id })).status).toBe(400);
      expect((await merge(a.id, { into_id: c.id })).status).toBe(400);
      const back = await call('POST', `/api/v1/persons/${a.id}/reactivate`, {
        role: 'admin',
        body: { row_version: 2, reason: 'Synthetic test' },
      });
      expect(back.status).toBe(400);
    });

    describe('employee and user links (FS-35 L4, PLAN section 15 item 19(g))', () => {
      const hire = async (personId: string, hr: string) => {
        const r = await call('POST', '/api/v1/employees', {
          role: 'admin',
          body: {
            person_id: personId,
            hr_employee_no: hr,
            location_id: 'LOC-0001',
            position_id: 'POS-0001',
            date_hired: '2026-01-05',
          },
        });
        expect(r.status).toBe(201);
        return r.body.data as { id: string };
      };
      const confirm = (into: string) => ({
        into_id: into,
        confirm: true,
        reason: 'Same synthetic person entered twice',
        row_version: 1,
        into_row_version: 1,
      });
      const link = (userId: string, personId: string) =>
        db.prisma.$executeRawUnsafe(
          `update users set person_id = '${personId}' where id = '${userId}'`,
        );

      it('a preview shows the planned moves and writes nothing', async () => {
        const a = await create(201);
        const b = await create(202);
        const e = await hire(a.id, 'TEST-0201');
        await link(users.officer!.id, a.id);
        const audits = await count('audit_log');
        const r = await merge(a.id, { into_id: b.id });
        expect(r.status).toBe(200);
        expect(r.body.data.moves).toEqual({ employee: true, user: true });
        expect(await count('audit_log')).toBe(audits);
        expect(await count(`employees where id = '${e.id}' and person_id = '${a.id}'`)).toBe(1);
      });

      it('a confirmed merge moves the employee and the user link to the survivor, with history and audit rows of ids only', async () => {
        const a = await create(203);
        const b = await create(204);
        const e = await hire(a.id, 'TEST-0203');
        await link(users.supervisor!.id, a.id);
        const r = await merge(a.id, confirm(b.id));
        expect(r.status).toBe(200);
        expect(r.body.data.moves).toEqual({ employee: true, user: true });
        expect(await count(`employees where id = '${e.id}' and person_id = '${b.id}'`)).toBe(1);
        expect(
          await count(`users where id = '${users.supervisor!.id}' and person_id = '${b.id}'`),
        ).toBe(1);
        const hist = await db.prisma.$queryRawUnsafe<
          { entity: string; field: string; old_value: unknown; new_value: unknown }[]
        >(
          `select entity, field, old_value, new_value from record_history
           where field = 'person_id' and record_id in ('${e.id}', '${users.supervisor!.id}') order by entity`,
        );
        expect(hist.map((h) => [h.entity, h.old_value, h.new_value])).toEqual([
          ['employees', a.id, b.id],
          ['users', a.id, b.id],
        ]);
        const audit = await db.prisma.$queryRawUnsafe<{ action: string; new_value: unknown }[]>(
          `select action, new_value from audit_log
           where action in ('EMPLOYEE.PERSON_LINK_MOVED', 'USER.PERSON_LINK_MOVED') order by action`,
        );
        expect(audit.map((x) => x.action)).toEqual([
          'EMPLOYEE.PERSON_LINK_MOVED',
          'USER.PERSON_LINK_MOVED',
        ]);
        for (const x of audit) expect(x.new_value).toEqual({ fields: ['person_id'] });
        expect(await count(`employees where id = '${e.id}'`)).toBe(1);
      });

      it('moves only the link that exists: an employee without a user, and a user without an employee', async () => {
        const a = await create(205);
        const b = await create(206);
        const c = await create(207);
        const d = await create(208);
        await hire(a.id, 'TEST-0205');
        await link(users.manager!.id, c.id);
        expect((await merge(a.id, confirm(b.id))).body.data.moves).toEqual({
          employee: true,
          user: false,
        });
        expect((await merge(c.id, confirm(d.id))).body.data.moves).toEqual({
          employee: false,
          user: true,
        });
      });

      it('refuses, in the preview and when confirmed, when both persons have an employee, and writes nothing', async () => {
        const a = await create(209);
        const b = await create(210);
        await hire(a.id, 'TEST-0209');
        await hire(b.id, 'TEST-0210');
        const audits = await count('audit_log');
        expect((await merge(a.id, { into_id: b.id })).status).toBe(400);
        const r = await merge(a.id, confirm(b.id));
        expect(r.status).toBe(400);
        expect(JSON.stringify(r.body)).not.toMatch(/TEST-0209|TEST-0210/);
        expect(await count(`persons where id = '${a.id}' and is_active`)).toBe(1);
        expect(await count('audit_log')).toBe(audits);
      });

      it('refuses when both persons have a user account, and nothing moves', async () => {
        const a = await create(211);
        const b = await create(212);
        await link(users.senior!.id, a.id);
        await link(users.admin!.id, b.id);
        const r = await merge(a.id, confirm(b.id));
        expect(r.status).toBe(400);
        expect(await count(`persons where id = '${a.id}' and is_active`)).toBe(1);
        expect(
          await count(`users where id = '${users.senior!.id}' and person_id = '${a.id}'`),
        ).toBe(1);
      });
    });

    it('two merges at once of the same pair in opposite directions: one wins, no deadlock, no 500', async () => {
      const a = await create(72);
      const b = await create(73);
      const body = (into: string) => ({
        into_id: into,
        confirm: true,
        reason: 'Same person',
        row_version: 1,
        into_row_version: 1,
      });
      const rs = await Promise.all([merge(a.id, body(b.id)), merge(b.id, body(a.id))]);
      // the winner changed the shared person, so the loser holds a stale row_version
      expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(
        await count(
          `audit_log where action = 'PERSON.MERGED' and record_id in ('${a.id}', '${b.id}')`,
        ),
      ).toBe(1);
    });

    it('only an Admin merges: Officer, Supervisor, Manager and Senior are denied, and so is no session', async () => {
      const a = await create(74);
      const b = await create(75);
      for (const role of ['officer', 'supervisor', 'manager', 'senior'] as const)
        expect((await merge(a.id, { into_id: b.id }, role)).status).toBe(403);
      expect(
        (await call('POST', `/api/v1/persons/${a.id}/merge`, { body: { into_id: b.id } })).status,
      ).toBe(401);
    });
  });

  describe('log safety (no personal data in logs, errors or audit rows)', () => {
    const NAME = 'Zqlogfirst';
    const LAST = 'Zqloglast';
    const MIDDLE = 'Zqlogmid';
    const SUFFIX = 'Zqsfx';
    const MOBILE = '09000099001';
    const BIRTH = '1999-09-09';
    const ALIAS = 'ZQALIAS-9';
    const SEEDS = [NAME, LAST, MIDDLE, SUFFIX, MOBILE, '0900 009 9001', BIRTH, ALIAS, 'ZQREASON'];

    function captureAll(): { text: () => string; stop: () => void } {
      const out = process.stdout.write.bind(process.stdout);
      const err = process.stderr.write.bind(process.stderr);
      let buffer = '';
      const grab = ((chunk: string | Uint8Array): boolean => {
        buffer += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
        return true;
      }) as typeof process.stdout.write;
      process.stdout.write = grab;
      process.stderr.write = grab;
      return {
        text: () => buffer,
        stop: () => {
          process.stdout.write = out;
          process.stderr.write = err;
        },
      };
    }

    it('every person route, success and failure, keeps person values out of logs, error bodies and audit rows', async () => {
      const cap = captureAll();
      const errorBodies: string[] = [];
      try {
        const full = {
          first_name: NAME,
          middle_name: MIDDLE,
          last_name: LAST,
          suffix: SUFFIX,
          mobile: MOBILE,
          birth_date: BIRTH,
        };
        const a = await call('POST', '/api/v1/persons', { role: 'admin', body: full });
        expect(a.status).toBe(201);
        const id = a.body.data.id as string;
        const note = <T extends { status: number; body: unknown }>(expected: number, r: T): T => {
          expect(r.status).toBe(expected);
          if (r.status >= 400) errorBodies.push(JSON.stringify(r.body));
          return r;
        };
        // failures first: duplicate hit, bad field, stale version, unknown person, denied role
        note(409, await call('POST', '/api/v1/persons', { role: 'admin', body: full }));
        note(
          400,
          await call('POST', '/api/v1/persons', {
            role: 'admin',
            body: { ...full, mobile: 'ZQ-bad', birth_date: 'ZQ-9' },
          }),
        );
        note(
          409,
          await call('PATCH', `/api/v1/persons/${id}`, {
            role: 'admin',
            body: { row_version: 9, last_name: LAST },
          }),
        );
        note(404, await call('GET', '/api/v1/persons/PER-999999', { role: 'admin' }));
        note(403, await call('POST', '/api/v1/persons', { role: 'officer', body: full }));
        // duplicate-check takes only the key fields: the full body is refused, the key alone is answered
        note(
          400,
          await call('POST', '/api/v1/persons/duplicate-check', { role: 'manager', body: full }),
        );
        note(
          200,
          await call('POST', '/api/v1/persons/duplicate-check', {
            role: 'manager',
            body: { first_name: NAME, last_name: LAST, mobile: MOBILE, birth_date: BIRTH },
          }),
        );
        // successes: read, list, edit, alias add and end-date, deactivate, reactivate
        note(200, await call('GET', `/api/v1/persons/${id}`, { role: 'admin' }));
        note(200, await call('GET', '/api/v1/persons', { role: 'admin' }));
        const dup = await call('POST', '/api/v1/persons', {
          role: 'admin',
          body: { ...full, confirm_not_duplicate: true, reason: 'ZQREASON synthetic' },
        });
        note(201, dup);
        note(
          200,
          await call('PATCH', `/api/v1/persons/${id}`, {
            role: 'admin',
            body: { row_version: 1, suffix: 'Zqsfx2' },
          }),
        );
        const al = note(
          201,
          await call('POST', `/api/v1/persons/${id}/aliases`, {
            role: 'admin',
            body: { alias_type: 'TEMP', value: ALIAS, valid_from: '2026-01-01' },
          }),
        );
        note(
          400,
          await call('POST', `/api/v1/persons/${id}/aliases`, {
            role: 'admin',
            body: { alias_type: 'TEMP', value: ALIAS, valid_from: '2026-02-01' },
          }),
        );
        note(
          200,
          await call('POST', `/api/v1/persons/${id}/aliases/${al.body.data.id}/end-date`, {
            role: 'admin',
            body: { valid_to: '2026-06-30' },
          }),
        );
        note(
          200,
          await call('POST', `/api/v1/persons/${id}/deactivate`, {
            role: 'admin',
            body: { row_version: 2, reason: 'Synthetic test' },
          }),
        );
        note(
          200,
          await call('POST', `/api/v1/persons/${id}/reactivate`, {
            role: 'admin',
            body: { row_version: 3, reason: 'Synthetic test' },
          }),
        );
        // merge: preview, refusal, stale, done
        const other = dup.body.data.id as string;
        note(
          200,
          await call('POST', `/api/v1/persons/${id}/merge`, {
            role: 'admin',
            body: { into_id: other },
          }),
        );
        note(
          400,
          await call('POST', `/api/v1/persons/${id}/merge`, {
            role: 'admin',
            body: { into_id: id },
          }),
        );
        note(
          409,
          await call('POST', `/api/v1/persons/${id}/merge`, {
            role: 'admin',
            body: {
              into_id: other,
              confirm: true,
              reason: 'ZQREASON',
              row_version: 9,
              into_row_version: 1,
            },
          }),
        );
        note(
          200,
          await call('POST', `/api/v1/persons/${id}/merge`, {
            role: 'admin',
            body: {
              into_id: other,
              confirm: true,
              reason: 'ZQREASON',
              row_version: 4,
              into_row_version: 1,
            },
          }),
        );
      } finally {
        cap.stop();
      }
      const logs = cap.text();
      // proves that the request lines were captured, so the checks below do not pass on an empty text
      expect(logs).toContain('/merge');
      for (const seed of SEEDS) expect(logs).not.toContain(seed);
      const bodies = errorBodies.join('\n');
      expect(errorBodies.length).toBeGreaterThan(5);
      for (const seed of SEEDS.filter((x) => x !== 'ZQREASON')) expect(bodies).not.toContain(seed);
      const audit = await db.prisma.$queryRawUnsafe<{ old_value: unknown; new_value: unknown }[]>(
        `select old_value, new_value from audit_log where entity in ('persons', 'person_aliases')`,
      );
      const auditText = JSON.stringify(audit);
      for (const seed of SEEDS.filter((x) => x !== 'ZQREASON'))
        expect(auditText).not.toContain(seed);
    });
  });
});
