import { createHash } from 'node:crypto';
import 'reflect-metadata';
import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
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
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { configureBodyParsers } from '../startup/upload-body-limit.js';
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

// FS-38 T2 to T4: the HR masterlist importer through the FS-31 framework. Clearly fake synthetic values only (D096, D097).
describe('HR masterlist importer (integration, real PostgreSQL; FS-38)', () => {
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
    app = moduleRef.createNestApplication({ bodyParser: false });
    configureBodyParsers(app as NestExpressApplication);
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
    'legacy_ref,first_name,last_name,mobile,hr_employee_no,location_ref,position_ref,middle_name,suffix,birth_date,employment_type,agency_name,date_hired';
  /** One synthetic CSV row. `n` makes the person, the mobile (0900 placeholder range) and the HR number. */
  const line = (n: number, over: Record<string, string> = {}): string => {
    const pad = String(n).padStart(3, '0');
    const base: Record<string, string> = {
      legacy_ref: `HR-${pad}`,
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
    const { id } = await started(csv, 'hr_employee', as);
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
      for (const col of ['last_name', 'mobile', 'hr_employee_no']) {
        const value = row[head!.indexOf(col)]!;
        if (value === '') continue;
        expect(text).not.toContain(value);
        checked += 1;
      }
    expect(checked).toBeGreaterThanOrEqual(rows.length * 2);
  }

  describe('only a System Admin runs this kind', () => {
    it('refuses start for any other role and writes no batch; an Admin may start', async () => {
      const before = await count('import_batches');
      for (const who of ['officer', 'supervisor', 'flag'] as const) {
        const r = await call('POST', '/api/v1/imports', { kind: 'hr_employee' }, who);
        expect(r.status).toBe(403);
      }
      expect(await count('import_batches')).toBe(before);
      expect((await call('POST', '/api/v1/imports', { kind: 'hr_employee' })).status).toBe(201);
    });
    it('refuses a file with an account column at upload', async () => {
      for (const col of [
        'user_role',
        'short_name',
        'password',
        'Temp_Password',
        'Password ',
        'x',
      ]) {
        const s = await call('POST', '/api/v1/imports', { kind: 'hr_employee' });
        const csv = `${HEAD},${col}\n${line(1)},x`;
        const u = await call('POST', `/api/v1/imports/${s.body.data.id}/upload`, {
          file_name: 'synthetic.csv',
          csv,
        });
        expect(u.status).toBe(400);
        expect(JSON.stringify(u.body)).toContain('NOT_ALLOWED');
      }
    });
  });

  describe('commit, reconciliation and idempotency (items 1 to 5)', () => {
    let csv = '';

    let id = '';
    it('dry run: reports accepted and rejected rows by code and reconciles the counts with the file checksum', async () => {
      csv = csvOf(
        line(1),
        line(2, { hr_employee_no: '9E-26' }),
        line(3, { hr_employee_no: '123456789012' }),
        line(4, { mobile: 'abc' }),
      );
      ({ id } = await started(csv, 'hr_employee'));
      const v = await call('POST', `/api/v1/imports/${id}/validate`);
      expect(v.status).toBe(200);
      const rec = v.body.data.report.reconciliation;
      expect(rec).toMatchObject({
        source_rows: 4,
        created: 3,
        matched: 0,
        unchanged: 0,
        review: 0,
        rejected: 1,
        skipped: 0,
        pending: 0,
        reconciled: true,
      });
      expect(rec.source_sha256).toBe(createHash('sha256').update(csv, 'utf8').digest('hex'));
      expect(JSON.stringify(v.body.data.report)).not.toContain('abc');
      // Skip the bad row, as a reviewer would, then submit.
      const rows = await rowsOf(id);
      const bad = rows.find((r) => r.row_status === 'invalid')!;
      expect(bad.errors).toEqual([{ field: 'mobile', code: expect.any(String) }]);
    });
    it('commits created persons and employees with HR numbers as text, no user, one audit row each', async () => {
      const all = (await call('GET', `/api/v1/imports/${id}/rows?limit=200`)).body.data as {
        id: string;
        row_status: string;
        row_version: number;
      }[];
      const bad = all.find((r) => r.row_status === 'invalid')!;
      const sk = await call('PATCH', `/api/v1/imports/${id}/rows/${bad.id}`, {
        decision: 'skip',
        row_version: bad.row_version,
      });
      expect(sk.status).toBe(200);
      const users0 = await count('users');
      const d = await detail(id);
      const s = await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version });
      expect(s.status).toBe(200);
      const v = await call(
        'POST',
        `/api/v1/imports/${id}/verify`,
        { row_version: s.body.data.row_version },
        'admin2',
      );
      tick();
      const c = await call(
        'POST',
        `/api/v1/imports/${id}/commit`,
        { row_version: v.body.data.row_version },
        'admin2',
      );
      expect(c.status).toBe(200);
      expect(c.body.data.temporary_passwords).toBeUndefined();
      expect(c.body.data.report.reconciliation).toMatchObject({
        source_rows: 4,
        created: 3,
        matched: 0,
        rejected: 1,
        skipped: 0,
        reconciled: true,
      });
      const hrs = (
        await q<{ n: string }>(
          `select hr_employee_no as n from employees where legacy_ref like 'HR-%' order by 1`,
        )
      ).map((r) => r.n);
      expect(hrs).toEqual(['123456789012', '9E-26', 'TEST-001']);
      expect(await count('users')).toBe(users0);
      expect(await count(`audit_log where action = 'PERSON.CREATED'`)).toBe(3);
      expect(await count(`audit_log where action = 'EMPLOYEE.CREATED'`)).toBe(3);
      expect(await count(`import_batches where kind = 'hr_employee' and status = 'recorded'`)).toBe(
        1,
      );
    });
    it('audit rows hold ids and field names only, never a name, mobile or HR number', async () => {
      const text = (
        await q<{ t: string }>(
          `select concat(old_value::text, new_value::text, reason) as t from audit_log
           where action in ('PERSON.CREATED','EMPLOYEE.CREATED','IMPORT.COMMITTED')`,
        )
      )
        .map((r) => r.t)
        .join('\n');
      for (const v of ['Person 001', '09000000010', 'TEST-001', '9E-26', '123456789012'])
        expect(text).not.toContain(v);
    });
    it('a re-run of the same file creates nothing', async () => {
      const before = { p: await count('persons'), e: await count('employees') };
      // The skipped row 4 is fixed (a valid mobile); rows 1 to 3 are unchanged by legacy_ref.
      const fixed = csvOf(
        line(1),
        line(2, { hr_employee_no: '9E-26' }),
        line(3, { hr_employee_no: '123456789012' }),
        line(4, { mobile: '09000000040' }),
      );
      const r = await recorded(fixed, 'hr_employee');
      expect(r.status).toBe(200);
      expect(r.body.data.report.reconciliation).toMatchObject({
        unchanged: 3,
        created: 1,
        reconciled: true,
      });
      expect(await count('persons')).toBe(before.p + 1);
      expect(await count('employees')).toBe(before.e + 1);
      const again = await recorded(fixed, 'hr_employee');
      expect(again.body.data.report.reconciliation).toMatchObject({
        unchanged: 4,
        created: 0,
        reconciled: true,
      });
      expect(await count('persons')).toBe(before.p + 1);
    });
  });

  describe('matching: HR number first, then name and store (D006); never merged', () => {
    it('records a same-name HR number as matched, lists ambiguous rows for review, writes neither', async () => {
      const before = { p: await count('persons'), e: await count('employees') };
      const csv = csvOf(
        line(101, {
          hr_employee_no: 'TEST-001',
          first_name: 'Test',
          last_name: 'Person 001',
          mobile: '09000009991',
        }), // matched
        line(102, { hr_employee_no: 'TEST-001', first_name: 'Other', last_name: 'Name' }), // same HR, other name: review
        line(103, {
          first_name: 'Test',
          last_name: 'Person 001',
          mobile: '09000000010',
          hr_employee_no: 'TEST-103',
        }), // name + mobile: review
        line(104, {
          first_name: 'Test',
          last_name: 'Person 001',
          mobile: '09000008888',
          hr_employee_no: 'TEST-104',
        }), // name + store: review
        line(105), // new
        line(106, { location_ref: 'LOC-9999' }), // rejected
      );
      const { id, detail: d } = await dry(csv);
      expect(d.report.reconciliation).toMatchObject({
        source_rows: 6,
        created: 1,
        matched: 1,
        review: 3,
        rejected: 1,
        unchanged: 0,
        reconciled: true,
      });
      const rows = await rowsOf(id);
      const by = (n: number) => rows.find((r) => r.row_no === n)!;
      expect(by(2).errors).toEqual([{ field: 'hr_employee_no', code: 'DUPLICATE' }]);
      expect(by(3).errors).toEqual([{ field: 'mobile', code: 'POSSIBLE_DUPLICATE' }]);
      expect(by(4).errors).toEqual([{ field: 'location_ref', code: 'POSSIBLE_DUPLICATE' }]);
      expect(by(1).row_status).toBe('valid');
      expect(await count('persons')).toBe(before.p);
    });
    it('commits a matched row without a write and counts it as matched', async () => {
      const before = { p: await count('persons'), e: await count('employees') };
      const csv = csvOf(
        line(201, {
          hr_employee_no: 'TEST-001',
          first_name: 'Test',
          last_name: 'Person 001',
          mobile: '09000009992',
        }),
        line(202),
      );
      const r = await recorded(csv, 'hr_employee');
      expect(r.status).toBe(200);
      expect(r.body.data.report.reconciliation).toMatchObject({
        matched: 1,
        created: 1,
        reconciled: true,
      });
      expect(await count('persons')).toBe(before.p + 1);
      expect(await count('employees')).toBe(before.e + 1);
      // The commit recorded what it did: the matched row carries the note, the created row does not.
      const notes = await q<{ legacy_ref: string; errors: unknown }>(
        `select legacy_ref, errors from import_rows where import_id = '${r.body.data.id}' order by row_no`,
      );
      expect(notes.map((n) => n.errors)).toEqual([
        [{ field: 'hr_employee_no', code: 'MATCHED' }],
        [],
      ]);
      // The same file again: both rows are unchanged.
      const again = await recorded(csv, 'hr_employee');
      expect(again.body.data.report.reconciliation).toMatchObject({
        unchanged: 2,
        created: 0,
        matched: 0,
        reconciled: true,
      });
      expect(await count('persons')).toBe(before.p + 1);
    });
    it('lists the later of two new rows with the same name and store for review, and the same name and mobile', async () => {
      const { id, detail: d } = await dry(
        csvOf(
          line(311),
          line(312, { first_name: 'Test', last_name: 'Person 311', mobile: '09000003120' }),
          line(313, { first_name: 'Test', last_name: 'Person 311', mobile: '09000003110' }),
        ),
      );
      expect(d.report.reconciliation).toMatchObject({
        created: 1,
        review: 2,
        rejected: 0,
        reconciled: true,
      });
      const rows = await rowsOf(id);
      expect(rows.find((r) => r.row_no === 2)!.errors).toEqual([
        { field: 'location_ref', code: 'POSSIBLE_DUPLICATE' },
      ]);
      // Row 3 shares the name and mobile of row 1 and the name and store of rows 1 and 2: both keys are flagged.
      expect(rows.find((r) => r.row_no === 3)!.errors).toEqual([
        { field: 'mobile', code: 'POSSIBLE_DUPLICATE' },
        { field: 'location_ref', code: 'POSSIBLE_DUPLICATE' },
      ]);
    });
    it('reports review and rejected rows set aside before the submit by their cause', async () => {
      const { id, detail: d } = await dry(
        csvOf(line(321), line(322, { hr_employee_no: 'TEST-321' }), line(323, { mobile: 'abc' })),
      );
      expect(d.report.reconciliation).toMatchObject({ created: 1, review: 1, rejected: 1 });
      for (const r of (await call('GET', `/api/v1/imports/${id}/rows?limit=200`)).body.data as {
        id: string;
        row_status: string;
        row_version: number;
      }[])
        if (r.row_status === 'invalid')
          expect(
            (
              await call('PATCH', `/api/v1/imports/${id}/rows/${r.id}`, {
                decision: 'skip',
                row_version: r.row_version,
              })
            ).status,
          ).toBe(200);
      const after = await detail(id);
      expect(after.report.reconciliation).toMatchObject({
        created: 1,
        review: 1,
        rejected: 1,
        skipped: 0,
        reconciled: true,
      });
    });
    it('validates, submits and verifies 400 rows inside the bulk time limit', async () => {
      const rows = Array.from({ length: 400 }, (_, i) => line(500 + i));
      const { id, detail: d } = await dry(csvOf(...rows));
      expect(d.report.reconciliation).toMatchObject({ created: 400, reconciled: true });
      const s = await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version });
      expect(s.status).toBe(200);
      expect(s.body.data.report.reconciliation).toMatchObject({ created: 400, reconciled: true });
      const v = await call(
        'POST',
        `/api/v1/imports/${id}/verify`,
        { row_version: s.body.data.row_version },
        'admin2',
      );
      expect(v.status).toBe(200);
    }, 120_000);
    it('commits 2,000 rows (the documented limit) inside the bulk time limit', async () => {
      const rows = Array.from({ length: 2000 }, (_, i) =>
        line(3000 + i, { mobile: `09${String(3000 + i).padStart(9, '0')}` }),
      );
      const c = await recorded(csvOf(...rows), 'hr_employee');
      expect(c.status).toBe(200);
      expect(c.body.data.report.reconciliation).toMatchObject({ created: 2000, reconciled: true });
    }, 300_000);
    it('flags two rows of one file that share an HR number', async () => {
      const { detail: d } = await dry(csvOf(line(301), line(302, { hr_employee_no: 'TEST-301' })));
      expect(d.report.reconciliation).toMatchObject({ created: 1, review: 1, reconciled: true });
    });
  });

  describe('a failure mid-commit leaves nothing half done, and logs hold no row value', () => {
    it('rolls the whole batch back when a row stops being valid after the review', async () => {
      const before = {
        p: await count('persons'),
        e: await count('employees'),
        a: await count(`audit_log where action = 'PERSON.CREATED'`),
      };
      const csv = csvOf(line(401), line(402), line(403, { hr_employee_no: '900000403' }));
      const { id } = await started(csv, 'hr_employee');
      await call('POST', `/api/v1/imports/${id}/validate`);
      const d = await detail(id);
      const s = await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version });
      const v = await call(
        'POST',
        `/api/v1/imports/${id}/verify`,
        { row_version: s.body.data.row_version },
        'admin2',
      );
      // After the review, another person (another name) takes the third row's HR number.
      const pid = (await q<{ id: string }>('select id from persons limit 1'))[0]!.id;
      await db.prisma
        .$executeRaw`update employees set hr_employee_no = '900000403' where person_id = ${pid}`;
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
      expect(await count('persons')).toBe(before.p);
      expect(await count('employees')).toBe(before.e);
      expect(await count(`audit_log where action = 'PERSON.CREATED'`)).toBe(before.a);
      expect((await detail(id)).status).toBe('verified');
    });
    it('the dry run and commit logs hold no name, mobile or HR number', async () => {
      const csv = csvOf(line(501), line(502));
      const { text } = await captured(async () => (await recorded(csv, 'hr_employee')).status);
      expectNoRowValues(text, csv);
    });
  });
});
