import 'reflect-metadata';
import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';
import { BACKUP_DATABASE_URL } from '../backup/backup.config.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { EmployeesService } from '../employees/employees.service.js';
import { PersonsService } from '../persons/persons.service.js';
import { UsersAdminService } from '../admin/users-admin.service.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

const GOOD = 'Synthetic-pass-1';
type Who = 'officer' | 'supervisor' | 'flag' | 'flag2' | 'admin' | 'admin2';
const WHO: readonly Who[] = ['officer', 'supervisor', 'flag', 'flag2', 'admin', 'admin2'];
const ROLE: Record<Who, string> = {
  officer: 'officer',
  supervisor: 'supervisor',
  flag: 'manager',
  flag2: 'manager',
  admin: 'admin',
  admin2: 'admin',
};

// FS-37 T3 and T4: the TDD team importer through the FS-31 framework. Clearly fake synthetic values only (D096, D097).
describe('TDD team importer (integration, real PostgreSQL; FS-37)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-12-21');
  const saved = {
    env: process.env.APP_ENV,
    web: process.env.WEB_ORIGIN,
    provider: process.env.FILE_STORE_PROVIDER,
  };
  const users = {} as Record<Who, { id: string; no: string }>;
  const cookies = {} as Record<Who, string>;

  async function call(method: string, path: string, body?: unknown, as: Who = 'admin') {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1', cookie: cookies[as] },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  }
  /** Moves the fixed clock one second on: a backup id has second resolution, so each commit needs its own second. */
  let seconds = 0;
  const tick = (): void => {
    seconds += 1;
    clock.at(new Date(Date.parse('2026-12-21T00:00:00+08:00') + seconds * 1000));
  };
  const q = <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
  const count = async (sql: string): Promise<number> =>
    (await q<{ n: number }>(`select count(*)::int as n from ${sql}`))[0]!.n;

  /** Starts a batch of `kind` and uploads `csv`, as `as`. */
  async function started(csv: string, kind: string, as: Who = 'admin') {
    const s = await call('POST', '/api/v1/imports', { kind }, as);
    expect(s.status).toBe(201);
    const id = s.body.data.id as string;
    const u = await call(
      'POST',
      `/api/v1/imports/${id}/upload`,
      { file_name: 'synthetic.csv', csv },
      as,
    );
    expect(u.status).toBe(200);
    return { id, upload: u.body.data };
  }
  const detail = async (id: string, as: Who = 'admin') =>
    (await call('GET', `/api/v1/imports/${id}`, undefined, as)).body.data;
  /** validate, submit, verify and commit a clean batch; returns the committed detail. */
  async function recorded(
    csv: string,
    kind: string,
    submitter: Who = 'admin',
    decider: Who = 'admin2',
  ) {
    const { id } = await started(csv, kind, submitter);
    expect(
      (await call('POST', `/api/v1/imports/${id}/validate`, undefined, submitter)).status,
    ).toBe(200);
    const d = await detail(id, submitter);
    const s = await call(
      'POST',
      `/api/v1/imports/${id}/submit`,
      { row_version: d.row_version },
      submitter,
    );
    expect(s.status).toBe(200);
    const v = await call(
      'POST',
      `/api/v1/imports/${id}/verify`,
      { row_version: s.body.data.row_version },
      decider,
    );
    expect(v.status).toBe(200);
    tick();
    return call(
      'POST',
      `/api/v1/imports/${id}/commit`,
      { row_version: v.body.data.row_version },
      decider,
    );
  }

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = 'https://web.example.test';
    process.env.FILE_STORE_PROVIDER = 'fake';
    db = await setUpTestDatabase();
    for (const [n, key, val, group] of [
      [1, 'CFG-001', '30', 'security'],
      [2, 'CFG-002', '3', 'security'],
      [3, 'CFG-003', '10', 'security'],
      [4, 'CFG-093', '14', 'backup'],
    ] as const)
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + n}, ${key}, ${val}, 'integer', ${group}, '2026-01-01', null)`;
    for (const [i, cat, val] of [
      [1, 'location_type', 'Dine-in'],
      [2, 'location_type', 'Kiosk'],
      [3, 'visit_frequency', 'Monthly'],
    ] as const)
      await db.prisma.$executeRaw`
        insert into lookups (id, category, value, label)
        values (${'LKP-' + String(i).padStart(4, '0')}, ${cat}, ${val}, ${val})`;
    const hash = await new Argon2idHasher().hash(GOOD);
    let n = 0;
    for (const who of WHO) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      const no = `97${String(n).padStart(4, '0')}`;
      users[who] = { id, no };
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash, execom_officer)
        values (${id}, ${no}, ${'Synthetic ' + who}, ${ROLE[who]}, ${hash}, ${who === 'flag' || who === 'flag2'})`;
    }
    // The USR counter must start after the rows inserted above.
    await db.prisma.$executeRaw`
      insert into id_counters (prefix, year, last_value) values ('USR', 0, 200)
      on conflict (prefix, year) do update set last_value = 200`;
    const uow = new UnitOfWork(db.prisma);
    await new SeedRunner('test', (fn) => uow.run(fn)).run([
      permissionMatrixSeed(new IdService(new IdCounterRepository())),
    ]);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(db.prisma)
      .overrideProvider(BACKUP_DATABASE_URL)
      .useValue(db.url)
      .overrideProvider(Clock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    base = await app.getUrl();
    for (const who of WHO) {
      const res = await fetch(`${base}/api/v1/auth/sign-in`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
        body: JSON.stringify({ hr_employee_no: users[who].no, password: GOOD }),
      });
      cookies[who] = res.headers.get('set-cookie')!.split(';')[0]!;
    }
  });
  afterAll(async () => {
    await app.close();
    await db.drop();
    for (const [k, v] of [
      ['APP_ENV', saved.env],
      ['WEB_ORIGIN', saved.web],
      ['FILE_STORE_PROVIDER', saved.provider],
    ] as const)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  });
  afterEach(() => jest.restoreAllMocks());

  const BRANDS = ['legacy_ref,code,name,colour', 'B-1,ALP,Alpha Cafe,#112233'].join('\n');
  const POSITIONS = ['legacy_ref,name,level,requires_ho_techval', 'P-1,Line Cook,staff,false'].join(
    '\n',
  );
  const STORES = [
    'legacy_ref,name,brand_code,location_type,region_name,date_opened,visit_frequency',
    'T-1,Alpha Central,ALP,Dine-in,,2020-01-15,Monthly',
  ].join('\n');
  let loc = '';
  let pos = '';
  const HEAD =
    'legacy_ref,first_name,last_name,mobile,hr_employee_no,location_ref,position_ref,middle_name,suffix,birth_date,employment_type,agency_name,date_hired,user_role,short_name';
  /** One synthetic CSV row. `n` makes the person, the mobile (0900 placeholder range) and the HR number. */
  const line = (n: number, over: Record<string, string> = {}): string => {
    const pad = String(n).padStart(3, '0');
    const base: Record<string, string> = {
      legacy_ref: `TDD-${pad}`,
      first_name: 'Test',
      last_name: `Person ${pad}`,
      mobile: `0900000${pad}0`,
      hr_employee_no: `TEST-${pad}`,
      location_ref: loc,
      position_ref: pos,
      middle_name: '',
      suffix: '',
      birth_date: '',
      employment_type: '',
      agency_name: '',
      date_hired: '2025-01-15',
      user_role: '',
      short_name: '',
      ...over,
    };
    return HEAD.split(',')
      .map((c) => base[c]!)
      .join(',');
  };
  const csvOf = (...rows: string[]): string => [HEAD, ...rows].join('\n');

  beforeAll(async () => {
    for (const [csv, kind] of [
      [BRANDS, 'brand'],
      [POSITIONS, 'position'],
      [STORES, 'store'],
    ] as const)
      expect((await recorded(csv, kind)).status).toBe(200);
    loc = (await q<{ id: string }>('select id from locations limit 1'))[0]!.id;
    pos = (await q<{ id: string }>('select id from positions limit 1'))[0]!.id;
  });

  /** Dry run only: starts, uploads and validates; returns the id and the review detail. */
  async function dry(csv: string, as: Who = 'admin') {
    const { id } = await started(csv, 'tdd_team', as);
    const v = await call('POST', `/api/v1/imports/${id}/validate`, undefined, as);
    expect(v.status).toBe(200);
    return { id, detail: v.body.data };
  }
  const rowsOf = async (id: string) =>
    (await call('GET', `/api/v1/imports/${id}/rows?limit=200`)).body.data as {
      row_no: number;
      row_status: string;
      errors: { field: string; code: string }[];
    }[];
  /** The raw commit response (status, headers and body) of a clean batch. */
  async function commitRaw(csv: string) {
    const { id } = await started(csv, 'tdd_team');
    await call('POST', `/api/v1/imports/${id}/validate`);
    const d = await detail(id);
    const s = await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version });
    const v = await call(
      'POST',
      `/api/v1/imports/${id}/verify`,
      { row_version: s.body.data.row_version },
      'admin2',
    );
    tick();
    const res = await fetch(`${base}/api/v1/imports/${id}/commit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1', cookie: cookies.admin2 },
      body: JSON.stringify({ row_version: v.body.data.row_version }),
    });
    return {
      id,
      status: res.status,
      cache: res.headers.get('cache-control'),
      body: (await res.json()) as { data: Record<string, unknown> },
    };
  }

  /** Everything the process writes to stdout and stderr (the logger's sinks) while `run` runs. */
  async function captured<T>(run: () => Promise<T>): Promise<{ result: T; text: string }> {
    const out: string[] = [];
    const keep = (c: unknown): boolean => {
      out.push(String(c));
      return true;
    };
    const spies = [
      jest.spyOn(process.stdout, 'write').mockImplementation(keep),
      jest.spyOn(process.stderr, 'write').mockImplementation(keep),
    ];
    try {
      return { result: await run(), text: out.join('') };
    } finally {
      for (const s of spies) s.mockRestore();
    }
  }
  /** The captured logs hold something, and none of the names, mobiles, HR numbers or short names of the CSV rows. */
  function expectNoRowValues(text: string, csv: string): void {
    expect(text.trim()).not.toBe('');
    const [head, ...rows] = csv.split('\n').map((l) => l.split(','));
    let checked = 0;
    for (const row of rows)
      for (const col of ['last_name', 'mobile', 'hr_employee_no', 'short_name']) {
        const value = row[head!.indexOf(col)]!;
        if (value === '') continue;
        expect(text).not.toContain(value);
        checked += 1;
      }
    expect(checked).toBeGreaterThanOrEqual(rows.length * 3);
  }

  describe('only a System Admin runs this kind (PERM-044 is open to every role)', () => {
    const NOT_ADMIN: readonly Who[] = ['officer', 'supervisor', 'flag'];

    it('refuses start with 403 for any other role and writes no batch; an Admin may start', async () => {
      const before = await count('import_batches');
      for (const who of NOT_ADMIN) {
        const r = await call('POST', '/api/v1/imports', { kind: 'tdd_team' }, who);
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe('FORBIDDEN');
      }
      expect(await count('import_batches')).toBe(before);
      // The other kinds keep the PERM-044 rule.
      expect((await call('POST', '/api/v1/imports', { kind: 'store' }, 'officer')).status).toBe(
        201,
      );
      expect((await call('POST', '/api/v1/imports', { kind: 'tdd_team' })).status).toBe(201);
    });

    it('refuses every call on a batch to an uploader who is not an Admin, from dry run to commit', async () => {
      const { id } = await started(csvOf(line(91)), 'tdd_team');
      const [row] = await q<{ id: string }>(
        `select id from import_rows where import_id = '${id}' limit 1`,
      );
      // An Admin who lost the role after the upload is the only way another role owns such a batch.
      await db.prisma
        .$executeRaw`update import_batches set uploaded_by = ${users.officer.id} where id = ${id}`;
      const path = `/api/v1/imports/${id}`;
      const calls: [string, string, unknown?][] = [
        ['POST', `${path}/upload`, { file_name: 'synthetic.csv', csv: csvOf(line(91)) }],
        ['POST', `${path}/validate`],
        ['PATCH', `${path}/rows/${row!.id}`, { row_version: 1, decision: 'accept' }],
        ['POST', `${path}/submit`, { row_version: 1 }],
        ['POST', `${path}/verify`, { row_version: 1 }],
        ['POST', `${path}/reject`, { row_version: 1, reason: 'synthetic' }],
        ['POST', `${path}/commit`, { row_version: 1 }],
        ['GET', path],
        ['GET', `${path}/rows`],
      ];
      for (const [method, p, body] of calls) {
        const r = await call(method, p, body, 'officer');
        expect([method, p, r.status, r.body.error?.code]).toEqual([method, p, 403, 'FORBIDDEN']);
      }
      // A batch of someone else stays hidden.
      expect((await call('POST', `${path}/validate`, undefined, 'supervisor')).status).toBe(404);
      expect((await rowsOf(id))[0]!.row_status).toBe('pending');
      // The same dry run passes for an Admin.
      expect((await call('POST', `${path}/validate`)).status).toBe(200);
    });
  });

  describe('dry run and review report (item 1)', () => {
    it('accepts clean rows and reports each rejected row by column and code, never a value', async () => {
      const csv = csvOf(
        line(1),
        line(2, { mobile: 'abc' }),
        line(3, { location_ref: 'LOC-9999' }),
        line(4, { position_ref: 'POS-9999' }),
        line(5, { hr_employee_no: 'TEST-001' }),
        line(6, { user_role: 'officer', short_name: 'Test Officer 6' }),
        line(7, { hr_employee_no: '900000007', user_role: 'trainee', short_name: 'Test T 7' }),
      );
      const { result, text } = await captured(() => dry(csv));
      const { id, detail: d } = result;
      expectNoRowValues(text, csv);
      expect(d.report.counts.valid).toBe(1);
      expect(d.report.counts.invalid).toBe(6);
      const rows = await rowsOf(id);
      const err = (n: number) => rows.find((r) => r.row_no === n)!.errors;
      expect(rows.find((r) => r.row_no === 1)!.row_status).toBe('valid');
      expect(err(2)).toEqual([{ field: 'mobile', code: 'FORMAT' }]);
      expect(err(3)).toEqual([{ field: 'location_ref', code: 'VALUE' }]);
      expect(err(4)).toEqual([{ field: 'position_ref', code: 'VALUE' }]);
      expect(err(5)).toEqual([{ field: 'hr_employee_no', code: 'DUPLICATE' }]);
      expect(err(6)).toEqual([{ field: 'user_role', code: 'HR_NUMBER_NOT_DIGITS' }]);
      expect(err(7)).toEqual([{ field: 'user_role', code: 'VALUE' }]);
      expect(JSON.stringify(d)).not.toContain('abc');
      // The dry run wrote nothing.
      expect(await count('persons')).toBe(0);
      expect(await count('employees')).toBe(0);
    });
  });

  describe('commit: persons, employees and users, once (items 2, 3, 5)', () => {
    const csv = (): string =>
      csvOf(
        line(11),
        line(12, { hr_employee_no: '9E-26' }),
        line(13, { hr_employee_no: '123456789012' }),
        line(14, {
          hr_employee_no: '900000014',
          user_role: 'officer',
          short_name: 'Test Officer 14',
        }),
        line(15, {
          hr_employee_no: '900000015',
          user_role: 'supervisor',
          short_name: 'Test Super 15',
        }),
      );
    let first: Awaited<ReturnType<typeof commitRaw>>;
    let passwords: { legacy_ref: string; user_id: string; temporary_password: string }[];
    let logged = '';

    it('creates every record, keeps HR numbers as text and returns passwords once with no-store', async () => {
      const run = await captured(() => commitRaw(csv()));
      first = run.result;
      logged = run.text;
      expectNoRowValues(logged, csv());
      expect(first.status).toBe(200);
      expect(first.cache).toBe('no-store');
      expect(first.body.data.status).toBe('recorded');
      passwords = first.body.data.temporary_passwords as typeof passwords;
      expect(passwords.map((p) => p.legacy_ref).sort()).toEqual(['TDD-014', 'TDD-015']);
      expect(await count('persons')).toBe(5);
      expect(await count('employees')).toBe(5);
      expect(await count('employee_assignments')).toBe(5);
      const hr = await q<{ hr_employee_no: string; legacy_ref: string }>(
        'select hr_employee_no, legacy_ref from employees order by legacy_ref',
      );
      expect(hr.map((h) => h.hr_employee_no)).toEqual([
        'TEST-011',
        '9E-26',
        '123456789012',
        '900000014',
        '900000015',
      ]);
      expect(hr.map((h) => h.legacy_ref)).toEqual([
        'TDD-011',
        'TDD-012',
        'TDD-013',
        'TDD-014',
        'TDD-015',
      ]);
      const accounts = await q<{
        role_code: string;
        must_change_password: boolean;
        person_id: string;
      }>(
        `select role_code, must_change_password, person_id from users where hr_employee_no in ('900000014','900000015') order by hr_employee_no`,
      );
      expect(accounts.map((a) => a.role_code)).toEqual(['officer', 'supervisor']);
      expect(accounts.every((a) => a.must_change_password && a.person_id !== null)).toBe(true);
      // One audit row and, for the account link, one history row per write, in the same transaction.
      expect(await count(`audit_log where action = 'PERSON.CREATED'`)).toBe(5);
      expect(await count(`audit_log where action = 'EMPLOYEE.CREATED'`)).toBe(5);
      expect(
        await count(`audit_log where action = 'USER.CREATED' and user_id = '${users.admin2.id}'`),
      ).toBe(2);
      expect(await count(`audit_log where action = 'IMPORT.COMMITTED'`)).toBeGreaterThan(0);
    });

    it('lets an imported user sign in with the one-time password and forces a change', async () => {
      const p = passwords.find((x) => x.legacy_ref === 'TDD-014')!;
      const res = await fetch(`${base}/api/v1/auth/sign-in`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
        body: JSON.stringify({ hr_employee_no: '900000014', password: p.temporary_password }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { data: { user: { must_change_password: boolean } } };
      expect(JSON.stringify(body)).toContain('must_change_password');
      expect(JSON.stringify(body)).toContain('true');
    });

    it('keeps no password in the database, the audit rows, the report, the batch rows or the logs (item 3)', async () => {
      for (const p of passwords) {
        const pw = p.temporary_password;
        expect(pw.length).toBeGreaterThanOrEqual(12);
        const holders = await q<{ t: string }>(`select 'x' as t from (
            select row_to_json(r)::text as j from import_rows r
            union all select row_to_json(b)::text from import_batches b
            union all select row_to_json(a)::text from audit_log a
            union all select row_to_json(h)::text from record_history h
            union all select row_to_json(sh)::text from status_history sh
            union all select row_to_json(u)::text from users u where u.id <> '${p.user_id}'
          ) s where j like '%' || '${pw}' || '%'`);
        expect(holders).toEqual([]);
        const own = await q<{ password_hash: string }>(
          `select password_hash from users where id = '${p.user_id}'`,
        );
        expect(own[0]!.password_hash).not.toContain(pw);
        expect(own[0]!.password_hash.startsWith('$argon2id$')).toBe(true);
        expect(logged).not.toContain(pw);
        const re = await detail(first.id);
        expect(JSON.stringify(re)).not.toContain(pw);
        expect(JSON.stringify(await rowsOf(first.id))).not.toContain(pw);
      }
      // A later read of the batch carries no password list at all.
      expect(JSON.stringify(await detail(first.id))).not.toContain('temporary_password');
    });

    it('creates nothing on a re-run of the same file and returns no passwords (item 2)', async () => {
      const again = await commitRaw(csv());
      expect(again.status).toBe(200);
      expect(again.body.data.temporary_passwords).toBeUndefined();
      expect(await count('persons')).toBe(5);
      expect(await count('employees')).toBe(5);
      expect(await count("users where hr_employee_no like '9000000%'")).toBe(2);
    });
  });

  describe('possible duplicate persons (D006) are listed, not merged', () => {
    it('rejects a row that matches an existing person and creates nothing for it', async () => {
      // "Test Person 011" with mobile 0900000110 was created above (row 11); the same name and mobile again is a hit.
      const before = await count('persons');
      const csv = csvOf(line(11, { legacy_ref: 'TDD-111', hr_employee_no: 'TEST-111' }), line(21));
      const { id, detail: d } = await dry(csv);
      expect(d.report.counts.invalid).toBe(1);
      expect((await rowsOf(id)).find((r) => r.row_no === 1)!.errors).toEqual([
        { field: 'mobile', code: 'POSSIBLE_DUPLICATE' },
      ]);
      expect(await count('persons')).toBe(before);
      expect(await count('person_aliases')).toBe(0);
    });

    it('flags two rows of one file that make the same person', async () => {
      const csv = csvOf(line(31), line(31, { legacy_ref: 'TDD-132', hr_employee_no: 'TEST-132' }));
      const { id } = await dry(csv);
      const rows = await rowsOf(id);
      expect(rows[1]!.errors.map((e) => e.code)).toContain('DUPLICATE');
    });
  });

  describe('a failure mid-commit leaves nothing half done (item 5)', () => {
    it('rolls the whole batch back when a row stops being valid after the dry run', async () => {
      const before = {
        persons: await count('persons'),
        employees: await count('employees'),
        users: await count('users'),
        audit: await count(`audit_log where action = 'PERSON.CREATED'`),
      };
      const csv = csvOf(
        line(41),
        line(42),
        line(43, {
          hr_employee_no: '900000043',
          user_role: 'officer',
          short_name: 'Test Officer 43',
        }),
      );
      const { id } = await started(csv, 'tdd_team');
      await call('POST', `/api/v1/imports/${id}/validate`);
      const d = await detail(id);
      const s = await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version });
      const v = await call(
        'POST',
        `/api/v1/imports/${id}/verify`,
        { row_version: s.body.data.row_version },
        'admin2',
      );
      // After the review, another account takes the short name: the third row now fails inside the commit.
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values ('USR-0900', '980000', 'Test Officer 43', 'officer', 'x')`;
      tick();
      const { result: r, text } = await captured(() =>
        call(
          'POST',
          `/api/v1/imports/${id}/commit`,
          { row_version: v.body.data.row_version },
          'admin2',
        ),
      );
      expect(r.status).toBe(400);
      expectNoRowValues(text, csv);
      expect(await count('persons')).toBe(before.persons);
      expect(await count('employees')).toBe(before.employees);
      expect(await count('users')).toBe(before.users + 1);
      expect(await count(`audit_log where action = 'PERSON.CREATED'`)).toBe(before.audit);
      expect((await detail(id)).status).toBe('verified');
      await db.prisma.$executeRaw`delete from users where id = 'USR-0900'`;
    });
  });

  describe('createIn rolls back with the caller transaction (T2)', () => {
    const actor = () => ({ userId: users.admin.id, hrEmployeeNo: users.admin.no });
    class Boom extends Error {}
    it('persons, employees and users leave nothing behind when the caller fails', async () => {
      const uow = app.get(UnitOfWork);
      const persons = app.get(PersonsService);
      const employees = app.get(EmployeesService);
      const accounts = app.get(UsersAdminService);
      const before = {
        p: await count('persons'),
        e: await count('employees'),
        u: await count('users'),
        a: await count('audit_log'),
      };
      await expect(
        uow.run(async (tx) => {
          const p = await persons.createIn(
            tx,
            { first_name: 'Test', last_name: 'Rollback 001', mobile: '09000009991' },
            actor(),
          );
          await employees.createIn(
            tx,
            { person_id: p.id, hr_employee_no: 'TEST-RB1', location_id: loc, position_id: pos },
            actor(),
          );
          await accounts.createIn(
            tx,
            { hrEmployeeNo: '990001', shortName: 'Test Rollback', roleCode: 'officer', reason: '' },
            'hash-not-used',
            actor(),
            p.id,
          );
          throw new Boom();
        }),
      ).rejects.toBeInstanceOf(Boom);
      expect(await count('persons')).toBe(before.p);
      expect(await count('employees')).toBe(before.e);
      expect(await count('users')).toBe(before.u);
      expect(await count('audit_log')).toBe(before.a);
    });
  });
});
