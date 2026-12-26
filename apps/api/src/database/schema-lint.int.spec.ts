import 'reflect-metadata';
import { ids } from '@tdms/shared';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

// FS-08 PR 5: schema lint over the migrated database (db/migrations). It checks ID formats against the
// FS-07 registry, foreign keys, row_version on MUT tables and the append-only locks, and lists the
// columns that wait for a foreign key to users (FS-14).

/** Named exceptions (Leo, issue #59): identity ids, not registry IDs. */
const IDENTITY_TABLES = ['error_log', 'jobs', 'job_schedule', 'sessions'];
/** Named exceptions: no id column; the key is named here (id_counters, FS-09 ENT-002; roles, FS-14 ENT-025). */
const KEYED_TABLES: Record<string, string> = { id_counters: 'prefix,year', roles: 'role_code' };
/** Counter table: UPDATE may only raise last_value; DELETE and TRUNCATE are rejected (migration 0005). */
const COUNTER_TABLES = ['id_counters'];
/** Tables that carry row_version: the MUT profile (DATA-MODEL §1.1) plus `jobs`, which is APP-like (plan FS-08) but versioned. */
const MUT_TABLES = [
  'approval_requests',
  'brands',
  'delegations',
  'employees',
  'files',
  'holidays',
  'import_batches',
  'import_rows',
  'job_schedule',
  'jobs',
  'locations',
  'lookups',
  'persons',
  'positions',
  'reassignment_queue',
  'regions',
  'stations',
  'training_programs',
  'users',
];
/** Append-only tables: UPDATE, DELETE and TRUNCATE are rejected by a trigger. */
const APPEND_ONLY_TABLES = [
  'audit_log',
  'record_history',
  'role_permissions',
  'settings',
  'settings_bundle_members',
  'settings_bundles',
  'status_history',
];
/** Extra BEFORE INSERT row guards on append-only tables (FS-12 migration 0006, plan decision 5). */
const INSERT_GUARDS: Record<string, string> = {
  settings_bundle_members: 'settings_bundle_members_insert_guard',
};
/**
 * Mutable tables with a named BEFORE UPDATE row guard that refuses a change of a permanent column
 * (FS-28 migration 0009: brand code is permanent, ENT-010). They are not append-only.
 */
const GUARDED_TABLES: Record<string, string> = { brands: 'brands_code_permanent' };
// FS-24: recycle_bin allows only the one-time restore update; a row guard and a truncate guard, nothing else.
// FS-31: import_rows refuses any DELETE and any change of a row that created a record (BEFORE UPDATE OR DELETE, per row).
const IMPORT_ROWS_GUARD = 'import_rows_guard_trg';
const BIN_GUARDED: Record<string, string[]> = {
  recycle_bin: ['recycle_bin_guard_row', 'recycle_bin_guard_truncate'],
};
/**
 * User-reference columns that have their foreign key to users (FS-14 migration 0007, FS-18 0008, FS-28 0009,
 * FS-29 0011 to 0015, FS-17 0016). email_log.to_user_id (FS-17 0017) also has its key; its name is not a
 * user_id or *_by column, so the scan below does not list it.
 */
const RESOLVED_FK = [
  'approval_requests.created_by',
  'approval_requests.decided_by',
  'approval_requests.requested_by',
  'approval_requests.updated_by',
  'audit_log.user_id',
  'brands.created_by',
  'delegations.created_by',
  'delegations.updated_by',
  'employee_assignments.created_by',
  'employees.created_by',
  'employees.updated_by',
  'brands.updated_by',
  'import_batches.created_by',
  'import_batches.submitted_by',
  'import_batches.updated_by',
  'import_batches.uploaded_by',
  'import_batches.verified_by',
  'locations.created_by',
  'locations.updated_by',
  'password_resets.user_id',
  'person_aliases.created_by',
  'persons.created_by',
  'persons.updated_by',
  'positions.created_by',
  'positions.updated_by',
  'reassignment_queue.created_by',
  'reassignment_queue.resolved_by',
  'reassignment_queue.updated_by',
  'recycle_bin.deleted_by',
  'recycle_bin.restored_by',
  'regions.created_by',
  'regions.updated_by',
  'role_permissions.created_by',
  'sessions.user_id',
  'stations.created_by',
  'stations.updated_by',
  'training_programs.created_by',
  'training_programs.updated_by',
  'users.created_by',
  'users.updated_by',
];
/** Columns that hold a user id and wait for their foreign key to users (later slices). */
const PENDING_FK = [
  'error_log.user_id',
  'files.created_by',
  'files.updated_by',
  'files.uploaded_by',
  'holidays.created_by',
  'holidays.updated_by',
  'job_schedule.created_by',
  'job_schedule.updated_by',
  'lookups.created_by',
  'lookups.updated_by',
  'record_history.user_id',
  'settings.set_by',
  'settings_bundles.set_by',
  'status_history.user_id',
];

describe('schema lint (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  const q = <T>(sql: string) => db.prisma.$queryRawUnsafe<T[]>(sql);

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  const tables = async (): Promise<string[]> =>
    (
      await q<{ table_name: string }>(
        `select table_name from information_schema.tables
         where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> '_meta' order by 1`,
      )
    ).map((r) => r.table_name);

  it('every table has an id key: a registry ID with its exact format, or a named identity exception', async () => {
    const all = await tables();
    expect(all.length).toBeGreaterThan(0);
    for (const t of all) {
      if (t in KEYED_TABLES) {
        const pk = await q<{ cols: string }>(
          `select string_agg(a.attname, ',' order by a.attnum) as cols from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
           where c.conrelid = 'public.${t}'::regclass and c.contype = 'p'`,
        );
        expect({ t, pk: pk[0]!.cols }).toEqual({ t, pk: KEYED_TABLES[t] });
        continue;
      }
      const idCol = await q<{ data_type: string; is_identity: string }>(
        `select data_type, is_identity from information_schema.columns
         where table_schema = 'public' and table_name = '${t}' and column_name = 'id'`,
      );
      expect({ t, has: idCol.length }).toEqual({ t, has: 1 });
      if (IDENTITY_TABLES.includes(t)) {
        expect({ t, type: idCol[0]!.data_type, identity: idCol[0]!.is_identity }).toEqual({
          t,
          type: 'bigint',
          identity: 'YES',
        });
        continue;
      }
      const checks = await q<{ def: string }>(
        `select pg_get_constraintdef(c.oid) as def from pg_constraint c
         where c.conrelid = 'public.${t}'::regclass and c.contype = 'c' and c.conname = '${t}_id_format'`,
      );
      expect({ t, checks: checks.length }).toEqual({ t, checks: 1 });
      const m = /'\^([A-Z]+)-\[0-9\]\{(\d+)\}\$'/.exec(checks[0]!.def);
      expect({ t, parsed: m !== null }).toEqual({ t, parsed: true });
      const f = ids.find(m![1]!);
      expect({ t, inRegistry: f !== undefined }).toEqual({ t, inRegistry: true });
      expect({ t, year: f!.year, width: Number(m![2]) }).toEqual({
        t,
        year: 'none',
        width: f!.width,
      });
    }
  });

  it('identity exceptions are only the named tables and each of them exists', async () => {
    const all = await tables();
    for (const t of IDENTITY_TABLES) expect(all).toContain(t);
    const identity = await q<{ table_name: string }>(
      `select table_name from information_schema.columns
       where table_schema = 'public' and column_name = 'id' and is_identity = 'YES' order by 1`,
    );
    expect(identity.map((r) => r.table_name)).toEqual([...IDENTITY_TABLES].sort());
  });

  it('every foreign key points to an existing table and column', async () => {
    const fks = await q<{ child: string; parent: string; ok: boolean }>(
      `select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent,
              (select count(*) from pg_attribute a where a.attrelid = c.confrelid
                 and a.attnum = any (c.confkey) and not a.attisdropped) = cardinality(c.confkey) as ok
       from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace`,
    );
    const all = await tables();
    for (const fk of fks) {
      expect(all).toContain(fk.parent);
      expect(fk.ok).toBe(true);
    }
  });

  it('every MUT table has row_version (integer, not null, default 1, CHECK >= 1)', async () => {
    const all = await tables();
    for (const t of MUT_TABLES) {
      expect(all).toContain(t);
      const col = await q<{ data_type: string; is_nullable: string; column_default: string }>(
        `select data_type, is_nullable, column_default from information_schema.columns
         where table_schema = 'public' and table_name = '${t}' and column_name = 'row_version'`,
      );
      expect({ t, col }).toEqual({
        t,
        col: [{ data_type: 'integer', is_nullable: 'NO', column_default: '1' }],
      });
      const chk = await q<{ def: string }>(
        `select pg_get_constraintdef(c.oid) as def from pg_constraint c
         where c.conrelid = 'public.${t}'::regclass and c.contype = 'c' and c.conname = '${t}_row_version_positive'`,
      );
      expect({ t, def: chk.map((r) => r.def) }).toEqual({ t, def: ['CHECK ((row_version >= 1))'] });
    }
  });

  it('no table outside the MUT list carries row_version', async () => {
    const withRv = await q<{ table_name: string }>(
      `select table_name from information_schema.columns
       where table_schema = 'public' and column_name = 'row_version' order by 1`,
    );
    expect(withRv.map((r) => r.table_name)).toEqual([...MUT_TABLES].sort());
  });

  it('every append-only table has both locks (row UPDATE/DELETE and TRUNCATE)', async () => {
    for (const t of APPEND_ONLY_TABLES) {
      const trg = await q<{ tgname: string; tgtype: number }>(
        `select tgname, tgtype from pg_trigger where tgrelid = 'public.${t}'::regclass and not tgisinternal`,
      );
      const names = trg.map((r) => r.tgname).sort();
      const guard = INSERT_GUARDS[t];
      expect({ t, names }).toEqual({
        t,
        names: [...(guard ? [guard] : []), `${t}_no_truncate`, `${t}_no_update_delete`].sort(),
      });
      if (guard) {
        // a BEFORE INSERT row trigger, nothing else
        expect({ t, tgtype: trg.find((r) => r.tgname === guard)!.tgtype }).toEqual({
          t,
          tgtype: 7,
        });
      }
      // tgtype bits: 1 row, 2 before, 4 insert, 8 delete, 16 update, 32 truncate
      const rowLock = trg.find((r) => r.tgname === `${t}_no_update_delete`)!.tgtype;
      expect({
        t,
        row: (rowLock & 1) === 1,
        before: (rowLock & 2) === 2,
        del: (rowLock & 8) === 8,
        upd: (rowLock & 16) === 16,
      }).toEqual({
        t,
        row: true,
        before: true,
        del: true,
        upd: true,
      });
      const truncLock = trg.find((r) => r.tgname === `${t}_no_truncate`)!.tgtype;
      expect({ t, truncate: (truncLock & 32) === 32, before: (truncLock & 2) === 2 }).toEqual({
        t,
        truncate: true,
        before: true,
      });
    }
  });

  it('only the append-only, counter and guarded tables have triggers', async () => {
    const locked = await q<{ t: string }>(
      `select distinct tgrelid::regclass::text as t from pg_trigger
       where not tgisinternal and tgrelid::regclass::text in (${(await tables()).map((x) => `'${x}'`).join(',')}) order by 1`,
    );
    expect(locked.map((r) => r.t)).toEqual(
      [
        ...APPEND_ONLY_TABLES,
        ...COUNTER_TABLES,
        ...Object.keys(GUARDED_TABLES),
        ...Object.keys(BIN_GUARDED),
        'import_rows',
      ].sort(),
    );
  });

  it('every restore-guarded table has exactly its row guard and its truncate guard', async () => {
    for (const [t, names] of Object.entries(BIN_GUARDED)) {
      const trg = await q<{ tgname: string }>(
        `select tgname from pg_trigger where tgrelid = 'public.${t}'::regclass and not tgisinternal`,
      );
      expect({ t, names: trg.map((r) => r.tgname).sort() }).toEqual({
        t,
        names: [...names].sort(),
      });
    }
  });

  it('every guarded table has exactly its BEFORE UPDATE row guard and nothing else', async () => {
    for (const [t, guard] of Object.entries(GUARDED_TABLES)) {
      const trg = await q<{ tgname: string; tgtype: number }>(
        `select tgname, tgtype from pg_trigger where tgrelid = 'public.${t}'::regclass and not tgisinternal`,
      );
      // tgtype bits: 1 row, 2 before, 16 update; nothing else (19)
      expect({ t, trg }).toEqual({ t, trg: [{ tgname: guard, tgtype: 19 }] });
    }
  });

  it('import_rows has exactly its BEFORE UPDATE OR DELETE row guard (FS-31)', async () => {
    const trg = await q<{ tgname: string; tgtype: number }>(
      `select tgname, tgtype from pg_trigger where tgrelid = 'public.import_rows'::regclass and not tgisinternal`,
    );
    // tgtype bits: 1 row, 2 before, 8 delete, 16 update (27)
    expect(trg).toEqual([{ tgname: IMPORT_ROWS_GUARD, tgtype: 27 }]);
  });

  it('every counter table has its decrease and delete lock and its truncate lock', async () => {
    for (const t of COUNTER_TABLES) {
      const trg = await q<{ tgname: string }>(
        `select tgname from pg_trigger where tgrelid = 'public.${t}'::regclass and not tgisinternal`,
      );
      expect({ t, names: trg.map((r) => r.tgname).sort() }).toEqual({
        t,
        names: [`${t}_no_decrease_delete`, `${t}_no_truncate`],
      });
    }
  });

  it('lists the pending-FK columns: each exists, has no foreign key yet, and none is forgotten', async () => {
    for (const ref of PENDING_FK) {
      const [t, c] = ref.split('.');
      const col = await q<{ n: number }>(
        `select count(*)::int as n from information_schema.columns
         where table_schema = 'public' and table_name = '${t}' and column_name = '${c}'`,
      );
      expect({ ref, n: col[0]!.n }).toEqual({ ref, n: 1 });
      const fk = await q<{ n: number }>(
        `select count(*)::int as n from pg_constraint k
         join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
         where k.contype = 'f' and k.conrelid = 'public.${t}'::regclass and a.attname = '${c}'`,
      );
      expect({ ref, fk: fk[0]!.n }).toEqual({ ref, fk: 0 });
    }
    for (const ref of RESOLVED_FK) {
      const [t, c] = ref.split('.');
      const fk = await q<{ parent: string }>(
        `select k.confrelid::regclass::text as parent from pg_constraint k
         join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
         where k.contype = 'f' and k.conrelid = 'public.${t}'::regclass and a.attname = '${c}'`,
      );
      expect({ ref, fk }).toEqual({ ref, fk: [{ parent: 'users' }] });
    }
    // Any user-reference column not on the list means a table was added without the lint knowing.
    const found = await q<{ r: string }>(
      `select table_name || '.' || column_name as r from information_schema.columns
       where table_schema = 'public' and table_name <> '_meta'
         and (column_name = 'user_id' or column_name like '%\\_by') order by 1`,
    );
    expect(found.map((x) => x.r)).toEqual([...PENDING_FK, ...RESOLVED_FK].sort());
  });
});
