import 'reflect-metadata';
import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import { masterImportRules } from '@tdms/shared';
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

// FS-32 T3: the five master data importers through the FS-31 framework. Synthetic data only.
describe('Master data importers (integration, real PostgreSQL; FS-32)', () => {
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

  /** Dry run only: starts, uploads and validates; returns the id and the review detail. */
  async function dry(csv: string, kind: string, as: Who = 'admin') {
    const { id } = await started(csv, kind, as);
    const v = await call('POST', `/api/v1/imports/${id}/validate`, undefined, as);
    expect(v.status).toBe(200);
    return { id, detail: v.body.data };
  }
  const sha = (kind: Parameters<typeof masterImportRules.canonicalRowsText>[0], csv: string) => {
    const [head, ...lines] = csv.split('\n');
    const cols = head!.split(',');
    const rows = lines.map((l) =>
      Object.fromEntries(l.split(',').map((v, i) => [cols[i]!, v] as const)),
    );
    return createHash('sha256')
      .update(masterImportRules.canonicalRowsText(kind, rows))
      .digest('hex');
  };

  const BRANDS = [
    'legacy_ref,code,name,colour',
    'B-1,ALP,Alpha Cafe,#112233',
    'B-2,BET,Beta Grill,',
  ].join('\n');
  const REGIONS = ['legacy_ref,name', 'R-1,North Zone', 'R-2,South Zone'].join('\n');
  const POSITIONS = [
    'legacy_ref,name,level,requires_ho_techval',
    'P-1,Line Cook,staff,false',
    'P-2,Store Manager,manager,TRUE',
  ].join('\n');
  const STATIONS = [
    'legacy_ref,name,certification_required,validity_months',
    'S-1,Grill Station,true,12',
    'S-2,Prep Station,false,',
  ].join('\n');
  const STORES = [
    'legacy_ref,name,brand_code,location_type,region_name,date_opened,visit_frequency',
    'T-1,Alpha Central,ALP,Dine-in,North Zone,2020-01-15,Monthly',
    'T-2,Beta Plaza,bet,Kiosk,,2021-03-01,',
  ].join('\n');

  describe('happy path per kind: dry run, then commit, with equal counts and checksum (items 1, 2, 4)', () => {
    const cases = [
      ['brand', BRANDS, 'brands', 'MASTER.BRAND.CREATED'],
      ['region', REGIONS, 'regions', 'MASTER.REGION.CREATED'],
      ['position', POSITIONS, 'positions', 'MASTER.POSITION.CREATED'],
      ['station', STATIONS, 'stations', 'MASTER.STATION.CREATED'],
      ['store', STORES, 'locations', 'LOCATION.CREATED'],
    ] as const;
    // The kinds run in load order: the store file needs the brands and the regions that came before it.
    it.each(cases)(
      '%s: loads the rows and the commit result repeats the dry run',
      async (kind, csv, table, action) => {
        const before = await count(table);
        const d = await dry(csv, kind);
        expect(d.detail.report.summary).toEqual({
          new: 2,
          unchanged: 0,
          rejected: 0,
          skipped: 0,
          checksum: sha(kind, csv),
        });
        expect(await count(table)).toBe(before); // a dry run writes no target record
        const done = await recorded(csv, kind);
        expect(done.status).toBe(200);
        expect(done.body.data.status).toBe('recorded');
        expect(done.body.data.report.summary).toEqual({
          new: 2,
          unchanged: 0,
          rejected: 0,
          skipped: 0,
          checksum: d.detail.report.summary.checksum,
        });
        expect(await count(table)).toBe(before + 2);
        expect(await count(`audit_log where action = '${action}'`)).toBeGreaterThanOrEqual(2);
        // the import's own audit rows carry ids, counts and the checksum, never a cell value
        const audit = await q<{ action: string; new_value: unknown }>(
          `select action, new_value from audit_log where action like 'IMPORT.%' and record_id = '${done.body.data.id}'`,
        );
        expect(JSON.stringify(audit)).not.toMatch(/Alpha|Beta|Zone|Cook|Grill|Plaza|Central/);
      },
    );
    it('writes the store with its brand, region and dates', async () => {
      const rows = await q<{
        name: string;
        brand: string;
        region: string | null;
        d: string;
        v: string | null;
      }>(
        `select l.name, b.code as brand, r.name as region, l.date_opened::text as d, l.visit_frequency as v
           from locations l join brands b on b.id = l.brand_id left join regions r on r.id = l.region_id order by l.name`,
      );
      expect(rows).toEqual([
        {
          name: 'Alpha Central',
          brand: 'ALP',
          region: 'North Zone',
          d: '2020-01-15',
          v: 'Monthly',
        },
        { name: 'Beta Plaza', brand: 'BET', region: null, d: '2021-03-01', v: null },
      ]);
    });
    it('gives the same checksum for the same rows in another order, quoting or spacing', async () => {
      const shuffled = ['name,legacy_ref', ' South Zone ,R-2', 'North Zone,R-1'].join('\r\n');
      const d = await dry(shuffled, 'region');
      expect(d.detail.report.summary.checksum).toBe(sha('region', REGIONS));
    });
  });

  describe('idempotent by legacy_ref (item 3)', () => {
    it('reports every row of a re-run as unchanged and creates nothing', async () => {
      const brands = await count('brands');
      const d = await dry(BRANDS, 'brand');
      expect(d.detail.report.counts).toMatchObject({ already_imported: 2, valid: 0, invalid: 0 });
      expect(d.detail.report.summary).toMatchObject({ new: 0, unchanged: 2, rejected: 0 });
      const done = await recorded(BRANDS, 'brand');
      expect(done.status).toBe(200);
      expect(done.body.data.report.summary).toMatchObject({ new: 0, unchanged: 2 });
      expect(await count('brands')).toBe(brands);
      const rows = await call('GET', `/api/v1/imports/${done.body.data.id}/rows`);
      expect(
        rows.body.data.every(
          (r: { created_record_id: string | null }) => r.created_record_id === null,
        ),
      ).toBe(true);
    });
    it('a changed row with the same legacy_ref stays unchanged (never merged or duplicated)', async () => {
      const edited = ['legacy_ref,name', 'R-1,North Zone Renamed', 'R-3,East Zone'].join('\n');
      const d = await dry(edited, 'region');
      expect(d.detail.report.summary).toMatchObject({ new: 1, unchanged: 1, rejected: 0 });
    });
    it('an unchanged row writes nothing, so it does not reserve its source name for a new row', async () => {
      const edited = ['legacy_ref,name', 'R-1,Alpha Zone', 'R-9,Alpha Zone'].join('\n');
      const d = await dry(edited, 'region');
      expect(d.detail.report.summary).toMatchObject({ new: 1, unchanged: 1, rejected: 0 });
    });
  });

  describe('rejected rows and dependency order (items 1, 4)', () => {
    it('rejects bad rows by column and code, never by value', async () => {
      const csv = [
        'legacy_ref,code,name,colour',
        'B-10,GAM,Gamma Diner,',
        'B-11,bad code,Delta,',
        'B-12,EPS,,',
        ',ZET,Zeta,',
        'B-13,ALP,Another Alpha,',
        'B-14,ETA,Beta Grill,',
        'B-15,THE,Theta One,',
        'B-16,THE,Theta Two,',
      ].join('\n');
      const d = await dry(csv, 'brand');
      expect(d.detail.report.summary).toMatchObject({ new: 2, unchanged: 0, rejected: 6 });
      expect(d.detail.report.can_submit).toBe(false);
      const rejected = d.detail.report.rejected as {
        row_no: number;
        errors: { field: string; code: string }[];
      }[];
      expect(rejected.map((r) => [r.row_no, r.errors])).toEqual([
        [2, [{ field: 'code', code: 'FORMAT' }]],
        [3, [{ field: 'name', code: 'REQUIRED' }]],
        [4, [{ field: 'legacy_ref', code: 'REQUIRED' }]],
        [5, [{ field: 'code', code: 'VALUE' }]],
        [6, [{ field: 'name', code: 'VALUE' }]],
        [8, [{ field: 'code', code: 'DUPLICATE' }]],
      ]);
      expect(JSON.stringify(rejected)).not.toMatch(/Gamma|Delta|Zeta|bad code/);
    });
    it('refuses a store file loaded before its brands: brand_code is a VALUE problem', async () => {
      const csv = [
        'legacy_ref,name,brand_code,location_type',
        'T-10,Omega One,NOPE,Dine-in',
        'T-11,Omega Two,ALP,Dine-in',
        'T-12,Omega Three,ALP,Drive-thru',
      ].join('\n');
      const bad = await started(csv.split('\n').slice(0, 4).join('\n'), 'store');
      const v = await call('POST', `/api/v1/imports/${bad.id}/validate`);
      const rejected = v.body.data.report.rejected as { row_no: number; errors: unknown[] }[];
      expect(rejected).toEqual([
        { row_no: 1, errors: [{ field: 'brand_code', code: 'VALUE' }] },
        { row_no: 3, errors: [{ field: 'location_type', code: 'VALUE' }] },
      ]);
      expect(v.body.data.report.summary).toMatchObject({ new: 1, rejected: 2 });
    });
    it('rejects a store whose name an active store of the same brand already uses', async () => {
      const csv = [
        'legacy_ref,name,brand_code,location_type',
        'T-20,alpha central,ALP,Dine-in',
        'T-21,Alpha Central,BET,Dine-in',
      ].join('\n');
      const d = await dry(csv, 'store');
      expect(d.detail.report.summary).toMatchObject({ new: 1, rejected: 1 });
    });
    it('refuses a file that lacks a required column', async () => {
      const s = await call('POST', '/api/v1/imports', { kind: 'brand' });
      const up = await call('POST', `/api/v1/imports/${s.body.data.id}/upload`, {
        file_name: 'a.csv',
        csv: 'legacy_ref,name\nB,x\n',
      });
      expect(up.status).toBe(400);
      expect(up.body.error.fields.map((f: { path: string }) => f.path)).toEqual(['csv.code']);
    });
    it('rejects a position or station row with a wrong level, flag or validity', async () => {
      const p = await dry(
        ['legacy_ref,name,level,requires_ho_techval', 'P-9,Chef,boss,maybe'].join('\n'),
        'position',
      );
      expect(
        p.detail.report.rejected[0].errors.map((e: { field: string }) => e.field).sort(),
      ).toEqual(['level', 'requires_ho_techval']);
      const s = await dry(
        ['legacy_ref,name,certification_required,validity_months', 'S-9,Fry,true,'].join('\n'),
        'station',
      );
      expect(s.detail.report.rejected[0].errors).toEqual([
        { field: 'validity_months', code: 'REQUIRED' },
      ]);
    });
  });

  describe('the commit is one transaction (S3)', () => {
    it.each([
      [
        'region',
        ['legacy_ref,name', 'R-20,Rollback One', 'R-21,Rollback Two'].join('\n'),
        'regions',
        "insert into regions (id, name) values ('REG-0900', 'Rollback Two')",
      ],
      [
        'brand',
        ['legacy_ref,code,name', 'B-20,RB1,Rollback One', 'B-21,RB2,Rollback Two'].join('\n'),
        'brands',
        "insert into brands (id, code, name) values ('BRD-0900', 'RB9', 'Rollback Two')",
      ],
    ] as const)(
      '%s: a name taken by hand after the dry run rolls the whole batch back',
      async (kind, csv, table, sql) => {
        const { id } = await dry(csv, kind);
        const d = await detail(id);
        const s = await call('POST', `/api/v1/imports/${id}/submit`, {
          row_version: d.row_version,
        });
        const v = await call(
          'POST',
          `/api/v1/imports/${id}/verify`,
          { row_version: s.body.data.row_version },
          'admin2',
        );
        await db.prisma.$executeRawUnsafe(sql);
        tick();
        const c = await call(
          'POST',
          `/api/v1/imports/${id}/commit`,
          { row_version: v.body.data.row_version },
          'admin2',
        );
        expect(c.status).toBe(400);
        expect(await count(`${table} where name = 'Rollback One'`)).toBe(0);
        expect((await detail(id)).status).toBe('verified');
      },
    );
  });
});
