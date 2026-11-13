import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

// FS-08 PR 4 against the real migrations (db/migrations): files (ENT-005, MUT), jobs and
// job_schedule (fields from plan decision 1).
describe('files, jobs and job_schedule (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  const columns = async (table: string): Promise<Record<string, string>> => {
    const rows = await db.prisma.$queryRawUnsafe<
      { column_name: string; data_type: string; is_nullable: string }[]
    >(
      `select column_name, data_type, is_nullable from information_schema.columns
       where table_schema = 'public' and table_name = '${table}'`,
    );
    return Object.fromEntries(
      rows.map((r) => [
        r.column_name,
        `${r.data_type}${r.is_nullable === 'NO' ? ' not null' : ''}`,
      ]),
    );
  };

  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);

  const mutColumns = {
    created_at: 'timestamp with time zone not null',
    created_by: 'text',
    updated_at: 'timestamp with time zone not null',
    updated_by: 'text',
    is_active: 'boolean not null',
    row_version: 'integer not null',
  };

  const file = (id: string, extra = ''): string =>
    `insert into files (id, drive_file_id, owner_record_type, owner_record_id, kind, mime, size${extra ? ', ' + extra.split('=')[0] : ''})
     values ('${id}', 'store-${id}', 'visits', 'VIS-2026-000001', 'photo', 'image/jpeg', 10${extra ? ', ' + extra.split('=')[1] : ''})`;

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });

  afterAll(async () => {
    await db.drop();
  });

  it('files has the ENT-005 columns (MUT profile)', async () => {
    expect(await columns('files')).toEqual({
      id: 'text not null',
      drive_file_id: 'text not null',
      owner_record_type: 'text not null',
      owner_record_id: 'text not null',
      kind: 'text not null',
      mime: 'text not null',
      size: 'bigint not null',
      sha256: 'text',
      uploaded_by: 'text',
      legacy_ref: 'text',
      ...mutColumns,
    });
  });

  it('jobs has the planned columns', async () => {
    expect(await columns('jobs')).toEqual({
      id: 'bigint not null',
      type: 'text not null',
      dedupe_key: 'text',
      payload: 'jsonb',
      status: 'text not null',
      attempts: 'integer not null',
      max_attempts: 'integer not null',
      run_after: 'timestamp with time zone not null',
      cursor: 'text',
      last_error: 'text',
      created_at: 'timestamp with time zone not null',
      updated_at: 'timestamp with time zone not null',
      row_version: 'integer not null',
    });
  });

  it('job_schedule has the planned columns', async () => {
    expect(await columns('job_schedule')).toEqual({
      id: 'bigint not null',
      job_type: 'text not null',
      cadence: 'text not null',
      next_run_at: 'timestamp with time zone not null',
      last_run_at: 'timestamp with time zone',
      ...mutColumns,
    });
  });

  it('jobs.id and job_schedule.id are identity columns (named exceptions to the ID registry)', async () => {
    const rows = await db.prisma.$queryRaw<{ table_name: string; identity_generation: string }[]>`
      select table_name, identity_generation from information_schema.columns
      where table_schema = 'public' and column_name = 'id' and table_name in ('jobs', 'job_schedule')
      order by table_name`;
    expect(rows).toEqual([
      { table_name: 'job_schedule', identity_generation: 'ALWAYS' },
      { table_name: 'jobs', identity_generation: 'ALWAYS' },
    ]);
  });

  describe('files', () => {
    it('accepts a valid row with defaults', async () => {
      await exec(file('FIL-000001'));
      const rows = await db.prisma.$queryRaw<
        { is_active: boolean; row_version: number }[]
      >`select is_active, row_version from files where id = 'FIL-000001'`;
      expect(rows).toEqual([{ is_active: true, row_version: 1 }]);
    });

    it('rejects an id outside the FIL-000000 format', async () => {
      await expect(exec(file('FIL-1'))).rejects.toThrow(/files_id_format/);
      await expect(exec(file('DOC-000002'))).rejects.toThrow(/files_id_format/);
    });

    it('rejects a negative size and keeps zero', async () => {
      await expect(
        exec(`insert into files (id, drive_file_id, owner_record_type, owner_record_id, kind, mime, size)
              values ('FIL-000003', 'k3', 'visits', 'VIS-1', 'photo', 'image/png', -1)`),
      ).rejects.toThrow(/files_size_not_negative/);
      await exec(`insert into files (id, drive_file_id, owner_record_type, owner_record_id, kind, mime, size)
                  values ('FIL-000004', 'k4', 'visits', 'VIS-1', 'photo', 'image/png', 0)`);
    });

    it('accepts a sha256 of 64 lower-case hex characters and rejects anything else', async () => {
      await exec(file('FIL-000005', `sha256='${'a'.repeat(64)}'`));
      await expect(exec(file('FIL-000006', `sha256='${'A'.repeat(64)}'`))).rejects.toThrow(
        /files_sha256_format/,
      );
      await expect(exec(file('FIL-000007', `sha256='abc'`))).rejects.toThrow(/files_sha256_format/);
    });

    it('rejects empty owner, kind, mime and storage key, and a reused storage key', async () => {
      for (const [col, name] of [
        ['owner_record_type', 'files_owner_record_type_not_empty'],
        ['owner_record_id', 'files_owner_record_id_not_empty'],
        ['kind', 'files_kind_not_empty'],
        ['mime', 'files_mime_not_empty'],
        ['drive_file_id', 'files_drive_file_id_not_empty'],
      ] as const) {
        const values: Record<string, string> = {
          drive_file_id: 'kx',
          owner_record_type: 'visits',
          owner_record_id: 'VIS-1',
          kind: 'photo',
          mime: 'image/png',
          [col]: '',
        };
        await expect(
          exec(`insert into files (id, drive_file_id, owner_record_type, owner_record_id, kind, mime, size)
                values ('FIL-000008', '${values.drive_file_id}', '${values.owner_record_type}', '${values.owner_record_id}', '${values.kind}', '${values.mime}', 1)`),
        ).rejects.toThrow(new RegExp(name));
      }
      await expect(
        exec(`insert into files (id, drive_file_id, owner_record_type, owner_record_id, kind, mime, size)
              values ('FIL-000009', 'store-FIL-000001', 'visits', 'VIS-1', 'photo', 'image/png', 1)`),
      ).rejects.toThrow(/files_drive_file_id_unique/);
    });

    it('rejects row_version below 1', async () => {
      await expect(exec(file('FIL-000010', 'row_version=0'))).rejects.toThrow(
        /files_row_version_positive/,
      );
    });

    it('indexes the files of a record', async () => {
      const rows = await db.prisma.$queryRaw<{ indexdef: string }[]>`
        select indexdef from pg_indexes where tablename = 'files' and indexname = 'files_owner_record_idx'`;
      expect(rows[0]?.indexdef).toContain('(owner_record_type, owner_record_id)');
    });
  });

  describe('jobs', () => {
    const job = (type: string, key: string | null, extra = ''): string =>
      `insert into jobs (type, dedupe_key${extra ? ', ' + extra.split('=')[0] : ''})
       values ('${type}', ${key === null ? 'null' : `'${key}'`}${extra ? ', ' + extra.split('=')[1] : ''})`;

    it('starts Pending with 0 attempts, 3 max attempts and row_version 1', async () => {
      await exec(job('backup', 'daily'));
      const rows = await db.prisma.$queryRaw<
        { status: string; attempts: number; max_attempts: number; row_version: number }[]
      >`select status, attempts, max_attempts, row_version from jobs where type = 'backup'`;
      expect(rows).toEqual([{ status: 'Pending', attempts: 0, max_attempts: 3, row_version: 1 }]);
    });

    it('allows a status change (the table is not append-only)', async () => {
      await exec(`update jobs set status = 'Running', attempts = 1 where type = 'backup'`);
      await exec(`update jobs set status = 'Done' where type = 'backup'`);
    });

    it('rejects a status outside Pending, Running, Done, Failed', async () => {
      await expect(exec(job('digest', 'a', `status='Cancelled'`))).rejects.toThrow(
        /jobs_status_values/,
      );
    });

    it('rejects a second open job of the same type and key', async () => {
      await exec(job('digest', 'user-1'));
      await expect(exec(job('digest', 'user-1'))).rejects.toThrow(/jobs_open_dedupe_unique/);
      await exec(`update jobs set status = 'Running' where type = 'digest'`);
      await expect(exec(job('digest', 'user-1'))).rejects.toThrow(/jobs_open_dedupe_unique/);
    });

    it('allows the same key again once the job is Done or Failed', async () => {
      await exec(
        `update jobs set status = 'Failed' where type = 'digest' and dedupe_key = 'user-1'`,
      );
      await exec(job('digest', 'user-1'));
    });

    it('allows the same key for another type, and any number of jobs without a key', async () => {
      await exec(job('expiry_scan', 'user-1'));
      await exec(job('expiry_scan', null));
      await exec(job('expiry_scan', null));
    });

    it('rejects an empty type or dedupe key', async () => {
      await expect(exec(job('', 'x'))).rejects.toThrow(/jobs_type_not_empty/);
      await expect(exec(job('digest', ''))).rejects.toThrow(/jobs_dedupe_key_not_empty/);
    });

    it('rejects attempts over max_attempts, a negative count, and max_attempts below 1', async () => {
      await expect(exec(job('x1', 'a', 'attempts=4'))).rejects.toThrow(/jobs_attempts_within_max/);
      await expect(exec(job('x2', 'a', 'attempts=-1'))).rejects.toThrow(
        /jobs_attempts_not_negative/,
      );
      await expect(exec(job('x3', 'a', 'max_attempts=0'))).rejects.toThrow(
        /jobs_max_attempts_positive/,
      );
    });

    it('caps last_error at 500 characters and payload at 50,000', async () => {
      await expect(exec(job('x4', 'a', `last_error=repeat('e', 501)`))).rejects.toThrow(
        /jobs_last_error_length/,
      );
      await exec(job('x5', 'a', `last_error=repeat('e', 500)`));
      await expect(exec(job('x6', 'a', `payload=to_jsonb(repeat('p', 50001))`))).rejects.toThrow(
        /jobs_payload_size/,
      );
      await exec(job('x7', 'a', `payload='{"k":1}'::jsonb`));
    });

    it('rejects row_version below 1', async () => {
      await expect(exec(job('x8', 'a', 'row_version=0'))).rejects.toThrow(
        /jobs_row_version_positive/,
      );
    });

    it('generated always as identity refuses an explicit id', async () => {
      await expect(exec(`insert into jobs (id, type) values (999, 'x9')`)).rejects.toThrow(
        /non-DEFAULT value into column "id"/,
      );
    });
  });

  describe('job_schedule', () => {
    const sched = (type: string, extra = ''): string =>
      `insert into job_schedule (job_type, cadence, next_run_at${extra ? ', ' + extra.split('=')[0] : ''})
       values ('${type}', 'daily', now()${extra ? ', ' + extra.split('=')[1] : ''})`;

    it('accepts a schedule row with defaults', async () => {
      await exec(sched('backup'));
      const rows = await db.prisma.$queryRaw<
        { is_active: boolean; row_version: number; last_run_at: Date | null }[]
      >`select is_active, row_version, last_run_at from job_schedule where job_type = 'backup'`;
      expect(rows).toEqual([{ is_active: true, row_version: 1, last_run_at: null }]);
    });

    it('has one row per job type', async () => {
      await expect(exec(sched('backup'))).rejects.toThrow(/job_schedule_job_type_unique/);
    });

    it('rejects an empty job type or cadence', async () => {
      await expect(exec(sched(''))).rejects.toThrow(/job_schedule_job_type_not_empty/);
      await expect(
        exec(`insert into job_schedule (job_type, cadence, next_run_at) values ('t', '', now())`),
      ).rejects.toThrow(/job_schedule_cadence_not_empty/);
    });

    it('rejects row_version below 1', async () => {
      await expect(exec(sched('t2', 'row_version=0'))).rejects.toThrow(
        /job_schedule_row_version_positive/,
      );
    });
  });
});
