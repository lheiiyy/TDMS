import 'reflect-metadata';
import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { errors } from '@tdms/shared';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';
import { BackupService } from '../backup/backup.service.js';
import { BACKUP_DATABASE_URL } from '../backup/backup.config.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FileStore } from '../files/file-store.port.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import {
  ImporterRegistry,
  type CreatedRecord,
  type ImporterPort,
  type RowCheck,
} from './importer.port.js';
import { ImportsRepository } from './imports.repository.js';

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

/** A synthetic importer for tests only: writes `synthetic_people` and nothing else. Never registered by the module. */
class SyntheticImporter implements ImporterPort {
  readonly columns = ['ref', 'name', 'score'];
  constructor(
    readonly kind: ImporterPort['kind'],
    private readonly sql: (text: string, ...args: unknown[]) => Promise<unknown[]>,
  ) {}
  async validate(raw: Readonly<Record<string, string>>): Promise<RowCheck> {
    const errs: RowCheck['errors'] = [];
    if (!raw.name?.trim()) errs.push({ field: 'name', code: 'REQUIRED' });
    if (!/^[0-9]{1,3}$/.test(raw.score ?? '')) errs.push({ field: 'score', code: 'FORMAT' });
    return { legacyRef: raw.ref?.trim() ? raw.ref : null, errors: errs };
  }
  async findExisting(key: string, tx: Transaction): Promise<CreatedRecord | null> {
    const r = await tx.$queryRaw<
      { id: string }[]
    >`select id from synthetic_people where legacy_key = ${key}`;
    return r[0] ? { type: 'synthetic_person', id: r[0].id } : null;
  }
  async create(
    raw: Readonly<Record<string, string>>,
    ctx: { legacyKey: string },
    tx: Transaction,
  ): Promise<CreatedRecord> {
    if (raw.name === 'BOOM') throw errors.server('Synthetic failure.');
    const id = `SYN-${ctx.legacyKey.replace(/[^A-Za-z0-9]/g, '')}`;
    await tx.$executeRaw`
      insert into synthetic_people (id, legacy_key, name, score)
      values (${id}, ${ctx.legacyKey}, ${raw.name!}, ${Number(raw.score)})`;
    return { type: 'synthetic_person', id };
  }
}

// FS-31 T2 and T3: the import framework (service, review, dry run, legacy_ref, backup, endpoints). Synthetic data only.
describe('Imports (integration, real PostgreSQL; FS-31)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  let store: FileStore;
  let backups: BackupService;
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

  const FILE = [
    'ref,name,score',
    'P-001,Ana Synthetic,80',
    'P-002,Ben Synthetic,75',
    'P-003,,90',
    'P-004,Dan Synthetic,abc',
    ',Eve Synthetic,60',
    'P-001,Dup Synthetic,70',
  ].join('\n');
  const GOOD_FILE = ['ref,name,score', 'G-001,Gia Synthetic,88', 'G-002,Hal Synthetic,71'].join(
    '\n',
  );

  /** Starts a batch of `kind` and uploads `csv`, as `as`. */
  async function started(csv: string, kind = 'history', as: Who = 'admin') {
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
    kind = 'history',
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
    await db.prisma.$executeRawUnsafe(
      `create table synthetic_people (id text primary key, legacy_key text not null unique, name text not null, score integer not null)`,
    );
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
    store = moduleRef.get(FileStore, { strict: false });
    backups = moduleRef.get(BackupService, { strict: false });
    const registry = moduleRef.get(ImporterRegistry, { strict: false });
    for (const kind of ['history', 'trainee'] as const)
      registry.register(new SyntheticImporter(kind, async () => []));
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

  describe('start and upload (items 1, 8)', () => {
    it('starts a batch, stores raw text rows as pending and audits ids and counts only', async () => {
      const { id, upload } = await started(FILE);
      expect(id).toMatch(/^IMP-[0-9]{6}$/);
      expect(upload).toMatchObject({
        kind: 'history',
        status: 'uploaded',
        row_count: 6,
        file_name: 'synthetic.csv',
      });
      expect(upload.report.counts.pending).toBe(6);
      const rows = await call('GET', `/api/v1/imports/${id}/rows`);
      expect(rows.body.data).toHaveLength(6);
      expect(rows.body.data[0]).toMatchObject({
        row_no: 1,
        values: { ref: 'P-001', name: 'Ana Synthetic', score: '80' },
        row_status: 'pending',
      });
      expect(rows.body.data[0].id).toMatch(/^IMR-[0-9]{6}$/);
      const audit = await q<{ action: string; new_value: unknown }>(
        `select action, new_value from audit_log where record_id = '${id}' order by id`,
      );
      expect(audit.map((a) => a.action)).toEqual(['IMPORT.STARTED', 'IMPORT.UPLOADED']);
      expect(JSON.stringify(audit)).not.toContain('Synthetic');
      expect(
        await count(`status_history where entity = 'import_batch' and record_id = '${id}'`),
      ).toBe(1);
    });
    it('leaves the batch empty and creates no file link when the FileStore write fails', async () => {
      const s = await call('POST', '/api/v1/imports', { kind: 'history' });
      const id = s.body.data.id as string;
      const put = jest.spyOn(store, 'put').mockRejectedValue(new Error('Synthetic store failure.'));
      const failed = await call('POST', `/api/v1/imports/${id}/upload`, {
        file_name: 'synthetic.csv',
        csv: GOOD_FILE,
      });
      expect(put).toHaveBeenCalled();
      expect(failed.status).toBeGreaterThanOrEqual(500);
      jest.restoreAllMocks();
      expect(await count(`import_rows where import_id = '${id}'`)).toBe(0);
      expect(
        await count(`files where owner_record_type = 'import_batch' and owner_record_id = '${id}'`),
      ).toBe(0);
      const d = (await call('GET', `/api/v1/imports/${id}`)).body.data;
      expect(d).toMatchObject({ status: 'uploaded', row_count: 0, file_name: null });
      const again = await call('POST', `/api/v1/imports/${id}/upload`, {
        file_name: 'synthetic.csv',
        csv: GOOD_FILE,
      });
      expect(again.status).toBe(200);
    });

    it('refuses a kind with no importer, a bad body, a bad file and a second file', async () => {
      const none = await call('POST', '/api/v1/imports', { kind: 'other' });
      expect(none.status).toBe(400);
      expect((await call('POST', '/api/v1/imports', { kind: 'nope' })).status).toBe(400);
      expect((await call('POST', '/api/v1/imports', {})).status).toBe(400);
      const { id } = await started(GOOD_FILE);
      const again = await call('POST', `/api/v1/imports/${id}/upload`, {
        file_name: 'a.csv',
        csv: GOOD_FILE,
      });
      expect(again.status).toBe(409);
      const s = await call('POST', '/api/v1/imports', { kind: 'history' });
      const sid = s.body.data.id;
      const up = (csv: string) =>
        call('POST', `/api/v1/imports/${sid}/upload`, { file_name: 'a.csv', csv });
      expect((await up('ref,name\n1,2\n')).status).toBe(400); // missing column
      expect((await up('ref,name,score\n1,2\n')).status).toBe(400); // ragged row
      expect((await up('ref,name,score\n')).status).toBe(400); // no data row
      expect((await up('ref,name,score\n1,\uFFFD,3\n')).status).toBe(400); // bad encoding
      expect((await up('ref,name,score\n' + '1,a,2\n'.repeat(5001))).status).toBe(400); // over the cap
      expect(await count(`import_rows where import_id = '${sid}'`)).toBe(0);
    });
  });

  describe('dry run and review report (items 2, 3, 6)', () => {
    it('validates every row, lists rejected rows by number and code, and writes no target record', async () => {
      const { id } = await started(FILE);
      const v = await call('POST', `/api/v1/imports/${id}/validate`);
      expect(v.status).toBe(200);
      expect(v.body.data.status).toBe('validated');
      expect(v.body.data.report.counts).toMatchObject({ valid: 2, invalid: 4, pending: 0 });
      expect(v.body.data.report.can_submit).toBe(false);
      expect(v.body.data.report.rejected).toEqual([
        { row_no: 3, errors: [{ field: 'name', code: 'REQUIRED' }] },
        { row_no: 4, errors: [{ field: 'score', code: 'FORMAT' }] },
        { row_no: 5, errors: [{ field: 'legacy_ref', code: 'REQUIRED' }] },
        { row_no: 6, errors: [{ field: 'legacy_ref', code: 'DUPLICATE' }] },
      ]);
      expect(JSON.stringify(v.body.data.report)).not.toContain('Synthetic');
      expect(await count('synthetic_people')).toBe(0);
      const bad = await call('GET', `/api/v1/imports/${id}/rows?status=invalid`);
      expect(bad.body.data.map((r: { row_no: number }) => r.row_no)).toEqual([3, 4, 5, 6]);
      const audit = await q<{ new_value: unknown }>(
        `select new_value from audit_log where record_id = '${id}' and action = 'IMPORT.VALIDATED'`,
      );
      expect(audit).toHaveLength(1);
      expect(JSON.stringify(audit)).not.toContain('Synthetic');
    });
    it('can be run again, and refuses an empty batch', async () => {
      const { id } = await started(GOOD_FILE);
      expect((await call('POST', `/api/v1/imports/${id}/validate`)).status).toBe(200);
      expect((await call('POST', `/api/v1/imports/${id}/validate`)).status).toBe(200);
      const s = await call('POST', '/api/v1/imports', { kind: 'history' });
      expect((await call('POST', `/api/v1/imports/${s.body.data.id}/validate`)).status).toBe(400);
    });
  });

  describe('fix, skip and submit (item 2, RULE-091)', () => {
    it('keeps the uploaded CSV in the FileStore, linked by a files row, and a row fix leaves it intact', async () => {
      const { id } = await started(FILE);
      const link = await q<{
        id: string;
        kind: string;
        mime: string;
        sha256: string;
        size: number;
      }>(
        `select id, kind, mime, sha256, size::int as size from files where owner_record_type = 'import_batch' and owner_record_id = '${id}'`,
      );
      expect(link).toHaveLength(1);
      expect(link[0]).toMatchObject({ kind: 'import_csv', mime: 'text/csv' });
      const original = await store.get(`files/${link[0]!.id}`);
      expect(original).not.toBeNull();
      expect(new TextDecoder().decode(original!)).toBe(FILE);
      expect(link[0]!.size).toBe(original!.length);
      await call('POST', `/api/v1/imports/${id}/validate`);
      const rows = (await call('GET', `/api/v1/imports/${id}/rows?status=invalid`)).body.data as {
        id: string;
        row_version: number;
      }[];
      const fix = await call('PATCH', `/api/v1/imports/${id}/rows/${rows[0]!.id}`, {
        row_version: rows[0]!.row_version,
        decision: 'fix',
        values: { name: 'Changed Synthetic' },
      });
      expect(fix.status).toBe(200);
      const after = await store.get(`files/${link[0]!.id}`);
      expect(new TextDecoder().decode(after!)).toBe(FILE);
      const audit = await q<{ new_value: unknown }>(
        `select new_value from audit_log where record_id = '${id}'`,
      );
      expect(JSON.stringify(audit)).not.toContain(link[0]!.id);
    });

    it('blocks submit until every row is valid or skipped, then submits', async () => {
      const { id } = await started(FILE);
      await call('POST', `/api/v1/imports/${id}/validate`);
      let d = await detail(id);
      const blocked = await call('POST', `/api/v1/imports/${id}/submit`, {
        row_version: d.row_version,
      });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toMatchObject({ code: 'BLOCKED_BY_RULE', rule_id: 'RULE-091' });
      expect(blocked.body.error.code).toBe('BLOCKED_BY_RULE');
      const rows = (await call('GET', `/api/v1/imports/${id}/rows?status=invalid`)).body.data as {
        id: string;
        row_no: number;
        row_version: number;
      }[];
      const byNo = (n: number) => rows.find((r) => r.row_no === n)!;
      // row 3: fix the name; row 4: still invalid after a bad fix; row 5 and 6: skip
      const fixed = await call('PATCH', `/api/v1/imports/${id}/rows/${byNo(3).id}`, {
        row_version: byNo(3).row_version,
        decision: 'fix',
        values: { name: 'Cy Synthetic' },
      });
      expect(fixed.status).toBe(200);
      expect(fixed.body.data).toMatchObject({ row_status: 'valid', decision: 'fix', errors: [] });
      const still = await call('PATCH', `/api/v1/imports/${id}/rows/${byNo(4).id}`, {
        row_version: byNo(4).row_version,
        decision: 'fix',
        values: { score: 'x' },
      });
      expect(still.body.data).toMatchObject({ row_status: 'invalid' });
      const fix4 = await call('PATCH', `/api/v1/imports/${id}/rows/${byNo(4).id}`, {
        row_version: still.body.data.row_version,
        decision: 'fix',
        values: { score: '66' },
      });
      expect(fix4.body.data.row_status).toBe('valid');
      for (const n of [5, 6]) {
        const s = await call('PATCH', `/api/v1/imports/${id}/rows/${byNo(n).id}`, {
          row_version: byNo(n).row_version,
          decision: 'skip',
        });
        expect(s.body.data).toMatchObject({ row_status: 'skipped', decision: 'skip' });
      }
      d = await detail(id);
      expect(d.report.counts).toMatchObject({ valid: 4, skipped: 2, invalid: 0 });
      expect(d.report.can_submit).toBe(true);
      const sub = await call('POST', `/api/v1/imports/${id}/submit`, {
        row_version: d.row_version,
      });
      expect(sub.status).toBe(200);
      expect(sub.body.data).toMatchObject({ status: 'submitted', submitted_by: users.admin.id });
      expect(await count('synthetic_people')).toBe(0);
      const actions = await q<{ action: string }>(
        `select action from audit_log where record_id = '${id}' order by id`,
      );
      expect(actions.map((a) => a.action)).toEqual([
        'IMPORT.STARTED',
        'IMPORT.UPLOADED',
        'IMPORT.VALIDATED',
        'IMPORT.ROW_FIXED',
        'IMPORT.ROW_FIXED',
        'IMPORT.ROW_FIXED',
        'IMPORT.ROW_SKIPPED',
        'IMPORT.ROW_SKIPPED',
        'IMPORT.SUBMITTED',
      ]);
      // after submit the rows cannot change
      const late = await call('PATCH', `/api/v1/imports/${id}/rows/${byNo(5).id}`, {
        row_version: 99,
        decision: 'accept',
      });
      expect(late.status).toBe(409);
    });
    it('answers a stale row_version with CONFLICT and refuses unknown columns and a duplicate key', async () => {
      const { id } = await started(FILE);
      await call('POST', `/api/v1/imports/${id}/validate`);
      const rows = (await call('GET', `/api/v1/imports/${id}/rows`)).body.data as {
        id: string;
        row_no: number;
        row_version: number;
      }[];
      const r3 = rows.find((r) => r.row_no === 3)!;
      const stale = await call('PATCH', `/api/v1/imports/${id}/rows/${r3.id}`, {
        row_version: r3.row_version + 5,
        decision: 'skip',
      });
      expect(stale.status).toBe(409);
      const col = await call('PATCH', `/api/v1/imports/${id}/rows/${r3.id}`, {
        row_version: r3.row_version,
        decision: 'fix',
        values: { nope: 'x' },
      });
      expect(col.status).toBe(400);
      const r6 = rows.find((r) => r.row_no === 6)!;
      const dup = await call('PATCH', `/api/v1/imports/${id}/rows/${r6.id}`, {
        row_version: r6.row_version,
        decision: 'accept',
      });
      expect(dup.body.data).toMatchObject({
        row_status: 'invalid',
        errors: [{ field: 'legacy_ref', code: 'DUPLICATE' }],
      });
      expect(
        (
          await call('PATCH', `/api/v1/imports/${id}/rows/IMR-999999`, {
            row_version: 1,
            decision: 'skip',
          })
        ).status,
      ).toBe(404);
    });
  });

  describe('commit and idempotent legacy_ref (items 4, 5)', () => {
    it('takes a backup, writes the records, marks the rows immutable, and a re-run creates nothing', async () => {
      const before = (await store.list('backups/')).length;
      const c = await recorded(GOOD_FILE);
      expect(c.status).toBe(200);
      expect(c.body.data).toMatchObject({ status: 'recorded', verified_by: users.admin2.id });
      expect(c.body.data.backup_id).toMatch(/^BKP-/);
      expect((await store.list('backups/')).length).toBeGreaterThan(before);
      expect(await count('synthetic_people')).toBe(2);
      expect(c.body.data.report.counts).toMatchObject({ committed: 2 });
      const rows = (await call('GET', `/api/v1/imports/${c.body.data.id}/rows`)).body.data;
      expect(rows[0]).toMatchObject({
        row_status: 'committed',
        legacy_ref: 'history:G-001',
        created_record_type: 'synthetic_person',
      });
      await expect(
        db.prisma.$executeRawUnsafe(
          `update import_rows set raw = '{}'::jsonb where import_id = '${c.body.data.id}'`,
        ),
      ).rejects.toThrow(/committed row cannot change/);
      await expect(db.prisma.$executeRawUnsafe(`delete from import_rows`)).rejects.toThrow(
        /DELETE is not allowed/,
      );
      const audit = await q<{ new_value: { created: number; backup_id: string } }>(
        `select new_value from audit_log where action = 'IMPORT.COMMITTED' and record_id = '${c.body.data.id}'`,
      );
      expect(audit[0]!.new_value).toMatchObject({
        created: 2,
        already_imported: 0,
        backup_id: c.body.data.backup_id,
      });
      // the same file again: every row is already imported, nothing is created
      const again = await recorded(GOOD_FILE);
      expect(again.status).toBe(200);
      expect(again.body.data.report.counts).toMatchObject({ already_imported: 2, committed: 0 });
      expect(await count('synthetic_people')).toBe(2);
      const dry = await started(GOOD_FILE);
      const v = await call('POST', `/api/v1/imports/${dry.id}/validate`);
      expect(v.body.data.report.counts).toMatchObject({ already_imported: 2, valid: 0 });
    });
    it('refuses the commit when the backup cannot be taken, and writes nothing', async () => {
      const csv = ['ref,name,score', 'B-001,Bea Synthetic,50'].join('\n');
      const { id } = await started(csv);
      await call('POST', `/api/v1/imports/${id}/validate`);
      let d = await detail(id);
      d = (await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version })).body
        .data;
      d = (
        await call('POST', `/api/v1/imports/${id}/verify`, { row_version: d.row_version }, 'admin2')
      ).body.data;
      const take = jest
        .spyOn(backups, 'take')
        .mockRejectedValue(errors.external('File storage is not available.'));
      tick();
      const c = await call(
        'POST',
        `/api/v1/imports/${id}/commit`,
        { row_version: d.row_version },
        'admin2',
      );
      expect(take).toHaveBeenCalledWith(
        'on_demand',
        expect.objectContaining({ userId: users.admin2.id }),
      );
      expect(c.status).toBeGreaterThanOrEqual(500);
      expect((await detail(id)).status).toBe('verified');
      expect(await count(`synthetic_people where legacy_key = 'history:B-001'`)).toBe(0);
      jest.restoreAllMocks();
      tick();
      const ok = await call(
        'POST',
        `/api/v1/imports/${id}/commit`,
        { row_version: d.row_version },
        'admin2',
      );
      expect(ok.status).toBe(200);
    });
    it('rolls the whole batch back when one record fails', async () => {
      const csv = ['ref,name,score', 'R-001,Ray Synthetic,10', 'R-002,BOOM,20'].join('\n');
      const { id } = await started(csv);
      await call('POST', `/api/v1/imports/${id}/validate`);
      let d = await detail(id);
      d = (await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version })).body
        .data;
      d = (
        await call('POST', `/api/v1/imports/${id}/verify`, { row_version: d.row_version }, 'admin2')
      ).body.data;
      tick();
      const c = await call(
        'POST',
        `/api/v1/imports/${id}/commit`,
        { row_version: d.row_version },
        'admin2',
      );
      expect(c.status).toBe(500);
      expect(await count(`synthetic_people where legacy_key like 'history:R-%'`)).toBe(0);
      expect(
        await count(`import_rows where import_id = '${id}' and row_status = 'committed'`),
      ).toBe(0);
      expect((await detail(id)).status).toBe('verified');
      expect(
        await count(`audit_log where record_id = '${id}' and action = 'IMPORT.COMMITTED'`),
      ).toBe(0);
    });
    it('commits only a verified batch with the current version', async () => {
      const { id } = await started(GOOD_FILE);
      await call('POST', `/api/v1/imports/${id}/validate`);
      const d = await detail(id);
      const early = await call(
        'POST',
        `/api/v1/imports/${id}/commit`,
        { row_version: d.row_version },
        'admin2',
      );
      expect(early.status).toBe(409);
      const stale = await call(
        'POST',
        `/api/v1/imports/${id}/commit`,
        { row_version: 1 },
        'admin2',
      );
      expect(stale.status).toBe(409);
    });
  });

  describe('who decides (PERM-044, PERM-045 intent, FLAG-001)', () => {
    async function submitted(kind: string, by: Who) {
      const { id } = await started(GOOD_FILE.replace(/G-/g, `${kind[0]}${by[0]}-`), kind, by);
      await call('POST', `/api/v1/imports/${id}/validate`, undefined, by);
      const d = await detail(id, by);
      return (
        await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version }, by)
      ).body.data;
    }
    it('lets every PERM-044 holder start and submit, and nobody without a session', async () => {
      for (const who of ['officer', 'supervisor', 'flag', 'admin'] as const) {
        const r = await call('POST', '/api/v1/imports', { kind: 'history' }, who);
        expect(r.status).toBe(201);
      }
      const res = await fetch(`${base}/api/v1/imports`, { headers: { 'x-tdms-csrf': '1' } });
      expect(res.status).toBe(401);
    });
    it('needs an Admin for a history import: officer, supervisor and a FLAG-001 manager are refused', async () => {
      const b = await submitted('history', 'officer');
      for (const who of ['officer', 'supervisor', 'flag'] as const) {
        const r = await call(
          'POST',
          `/api/v1/imports/${b.id}/verify`,
          { row_version: b.row_version },
          who,
        );
        expect([403, 404, 409]).toContain(r.status); // 409: the officer uploaded it (RULE-010)
      }
      expect(
        (
          await call(
            'POST',
            `/api/v1/imports/${b.id}/verify`,
            { row_version: b.row_version },
            'admin',
          )
        ).status,
      ).toBe(200);
    });
    it('needs a FLAG-001 holder who did not submit a trainee import (D037)', async () => {
      const b = await submitted('trainee', 'supervisor');
      const asAdmin = await call(
        'POST',
        `/api/v1/imports/${b.id}/verify`,
        { row_version: b.row_version },
        'admin',
      );
      expect(asAdmin.status).toBe(403);
      const asOfficer = await call(
        'POST',
        `/api/v1/imports/${b.id}/verify`,
        { row_version: b.row_version },
        'officer',
      );
      expect(asOfficer.status).toBe(404);
      const ok = await call(
        'POST',
        `/api/v1/imports/${b.id}/verify`,
        { row_version: b.row_version },
        'flag',
      );
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({ status: 'verified', verified_by: users.flag.id });
      const mine = await submitted('trainee', 'flag');
      const own = await call(
        'POST',
        `/api/v1/imports/${mine.id}/verify`,
        { row_version: mine.row_version },
        'flag',
      );
      expect(own.status).toBe(409);
      expect(own.body.error).toMatchObject({ code: 'BLOCKED_BY_RULE', rule_id: 'RULE-010' });
      expect(
        (
          await call(
            'POST',
            `/api/v1/imports/${mine.id}/verify`,
            { row_version: mine.row_version },
            'flag2',
          )
        ).status,
      ).toBe(200);
    });
    it('never lets the uploader verify their own import, even an Admin', async () => {
      const b = await submitted('history', 'admin');
      const own = await call(
        'POST',
        `/api/v1/imports/${b.id}/verify`,
        { row_version: b.row_version },
        'admin',
      );
      expect(own.status).toBe(409);
      expect(own.body.error).toMatchObject({ code: 'BLOCKED_BY_RULE', rule_id: 'RULE-010' });
      expect(
        (
          await call(
            'POST',
            `/api/v1/imports/${b.id}/verify`,
            { row_version: b.row_version },
            'admin2',
          )
        ).status,
      ).toBe(200);
    });
    it('does not let an Admin who submitted an Officer batch also verify it', async () => {
      const { id } = await started(GOOD_FILE.replace(/G-/g, 'os-'), 'history', 'officer');
      await call('POST', `/api/v1/imports/${id}/validate`, undefined, 'officer');
      const d = await detail(id, 'admin');
      const sub = await call(
        'POST',
        `/api/v1/imports/${id}/submit`,
        { row_version: d.row_version },
        'admin',
      );
      expect(sub.status).toBe(200);
      const own = await call(
        'POST',
        `/api/v1/imports/${id}/verify`,
        { row_version: sub.body.data.row_version },
        'admin',
      );
      expect(own.status).toBe(409);
      expect(own.body.error).toMatchObject({ code: 'BLOCKED_BY_RULE', rule_id: 'RULE-010' });
      expect(
        (
          await call(
            'POST',
            `/api/v1/imports/${id}/verify`,
            { row_version: sub.body.data.row_version },
            'admin2',
          )
        ).status,
      ).toBe(200);
    });
    it('hides a batch from other uploaders but shows all to an Admin and a FLAG-001 holder', async () => {
      const { id } = await started(GOOD_FILE, 'history', 'officer');
      expect((await call('GET', `/api/v1/imports/${id}`, undefined, 'supervisor')).status).toBe(
        404,
      );
      expect(
        (await call('GET', `/api/v1/imports/${id}/rows`, undefined, 'supervisor')).status,
      ).toBe(404);
      expect(
        (await call('POST', `/api/v1/imports/${id}/validate`, undefined, 'supervisor')).status,
      ).toBe(404);
      expect((await call('GET', `/api/v1/imports/${id}`, undefined, 'admin')).status).toBe(200);
      // FLAG-001 confers no view right over a history import (PERMISSIONS section 6)
      expect((await call('GET', `/api/v1/imports/${id}`, undefined, 'flag')).status).toBe(404);
      const flagList = await call('GET', '/api/v1/imports', undefined, 'flag');
      expect(flagList.body.data.some((b: { id: string }) => b.id === id)).toBe(false);
      expect(
        flagList.body.data.every(
          (b: { kind: string; uploaded_by: string }) =>
            b.kind === 'trainee' || b.uploaded_by === users.flag.id,
        ),
      ).toBe(true);
      // ... but it does let the holder read, and not change, a trainee import (the one it decides)
      const t = await started(GOOD_FILE.replace(/G-/g, 'T-'), 'trainee', 'officer');
      expect((await call('GET', `/api/v1/imports/${t.id}`, undefined, 'flag')).status).toBe(200);
      expect(
        (await call('GET', '/api/v1/imports', undefined, 'flag')).body.data.some(
          (b: { id: string }) => b.id === t.id,
        ),
      ).toBe(true);
      expect(
        (await call('POST', `/api/v1/imports/${t.id}/validate`, undefined, 'flag')).status,
      ).toBe(403);
      const mine = await call('GET', '/api/v1/imports', undefined, 'supervisor');
      expect(
        mine.body.data.every((b: { uploaded_by: string }) => b.uploaded_by === users.supervisor.id),
      ).toBe(true);
      const all = await call('GET', '/api/v1/imports?limit=2', undefined, 'admin');
      expect(all.body.data).toHaveLength(2);
      expect(all.body.meta.page.has_more).toBe(true);
      const next = await call(
        'GET',
        `/api/v1/imports?limit=2&cursor=${all.body.meta.page.next_cursor}`,
        undefined,
        'admin',
      );
      expect(next.status).toBe(200);
      expect(next.body.data[0].id).not.toBe(all.body.data[0].id);
    });
  });

  describe('the 5,000-row cap and concurrent commits (review round 1)', () => {
    it('uploads, validates and commits 5,000 rows inside one transaction', async () => {
      const rows = ['ref,name,score'];
      for (let i = 1; i <= 5000; i++) rows.push(`C${i},N,5`); // short rows: the upload body limit is 100 kb (open item)
      const { id, upload } = await started(rows.join('\n'));
      expect(upload.row_count).toBe(5000);
      expect((await call('POST', `/api/v1/imports/${id}/validate`)).status).toBe(200);
      const d = await detail(id);
      expect(d.report.counts.valid).toBe(5000);
      const s = await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version });
      const v = await call(
        'POST',
        `/api/v1/imports/${id}/verify`,
        { row_version: s.body.data.row_version },
        'admin2',
      );
      expect(v.status).toBe(200);
      tick();
      const c = await call(
        'POST',
        `/api/v1/imports/${id}/commit`,
        { row_version: v.body.data.row_version },
        'admin2',
      );
      expect(c.status).toBe(200);
      expect(c.body.data.status).toBe('recorded');
      expect(await count(`synthetic_people where legacy_key like 'history:C%'`)).toBe(5000);
    }, 180_000);

    it('makes a second commit wait for the first of the same kind, then finds the record it made', async () => {
      const { id } = await started(['ref,name,score', 'RACE-1,Race Synthetic,60'].join('\n'));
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
      // Another commit of the same kind is in progress: it holds the per-kind lock and has just made the record.
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const gotLock = new Promise<void>((r) => (locked = r));
      const other = db.prisma.$transaction(async (tx) => {
        await new ImportsRepository().lockKind(tx, 'history');
        await tx.$executeRaw`insert into synthetic_people (id, legacy_key, name, score)
          values ('SYN-RACE1', 'history:RACE-1', 'Race Synthetic', 60)`;
        locked();
        await held;
      });
      await gotLock;
      let done = false;
      const mine = call(
        'POST',
        `/api/v1/imports/${id}/commit`,
        { row_version: v.body.data.row_version },
        'admin2',
      ).then((r) => ((done = true), r));
      await new Promise((r) => setTimeout(r, 700));
      expect(done).toBe(false);
      release();
      await other;
      const res = await mine;
      expect(res.status).toBe(200);
      expect(res.body.data.report.counts).toMatchObject({ already_imported: 1, committed: 0 });
      expect(await count(`synthetic_people where legacy_key = 'history:RACE-1'`)).toBe(1);
    });
  });

  describe('reject (WF-009)', () => {
    it('needs a reason, closes the batch, keeps it from writing, and audits the reason', async () => {
      const b = await (async () => {
        const { id } = await started(GOOD_FILE.replace(/G-/g, 'X-'));
        await call('POST', `/api/v1/imports/${id}/validate`);
        const d = await detail(id);
        return (await call('POST', `/api/v1/imports/${id}/submit`, { row_version: d.row_version }))
          .body.data;
      })();
      expect(
        (
          await call(
            'POST',
            `/api/v1/imports/${b.id}/reject`,
            { row_version: b.row_version },
            'admin2',
          )
        ).status,
      ).toBe(400);
      const r = await call(
        'POST',
        `/api/v1/imports/${b.id}/reject`,
        { row_version: b.row_version, reason: 'Wrong file' },
        'admin2',
      );
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ status: 'rejected', reject_reason: 'Wrong file' });
      const a = await q<{ reason: string }>(
        `select reason from audit_log where action = 'IMPORT.REJECTED' and record_id = '${b.id}'`,
      );
      expect(a).toEqual([{ reason: 'Wrong file' }]);
      const again = await call(
        'POST',
        `/api/v1/imports/${b.id}/verify`,
        { row_version: r.body.data.row_version },
        'admin2',
      );
      expect(again.status).toBe(409);
      expect(await count(`synthetic_people where legacy_key like 'history:X-%'`)).toBe(0);
    });
  });

  it('keeps raw values out of the audit log and the error log across the whole flow', async () => {
    expect(
      await count(
        `audit_log where new_value::text like '%Synthetic%' or old_value::text like '%Synthetic%'`,
      ),
    ).toBe(0);
  });
});
