// Integration tests for the migration runner against a real PostgreSQL (run with `npm run test:db`).
// Needs TEST_DATABASE_URL (see .env.example). It fails, never skips, when the variable is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { runMigrations } from './migrate.mjs';
import { createTestDatabase, requireAdminUrl } from './lib/test-database.mjs';

const adminUrl = requireAdminUrl(process.env.TEST_DATABASE_URL);
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'migrations');
const REAL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');

async function query(url, sql, params) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(sql, params);
  } finally {
    await client.end();
  }
}

const userTables = async (url) =>
  (
    await query(
      url,
      "select table_name from information_schema.tables where table_schema = 'public' order by 1",
    )
  ).rows.map((r) => r.table_name);

// A fresh empty database for each test: created from an empty folder, so no migration runs.
async function withEmptyDatabase(fn) {
  const emptyDir = await mkdtemp(join(tmpdir(), 'tdms-mig-empty-'));
  try {
    const db = await createTestDatabase({ adminUrl, migrationsDir: emptyDir });
    try {
      await fn(db.url);
    } finally {
      await db.drop();
    }
  } finally {
    await rm(emptyDir, { recursive: true, force: true });
  }
}

const publicFunctions = async (url) =>
  (
    await query(
      url,
      "select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'",
    )
  ).rows[0].n;

test('the real db/migrations: up from empty, a second up is a no-op, down returns to empty', async () => {
  await withEmptyDatabase(async (url) => {
    const first = await runMigrations({ url, dir: REAL_DIR, command: 'up' });
    assert.deepEqual(first.ran, [
      '0001_audit_and_error_log',
      '0002_history_tables',
      '0003_settings_lookups_holidays',
      '0004_files_jobs',
      '0005_id_counters',
      '0006_settings_bundles',
      '0007_auth',
      '0008_role_permissions',
      '0009_brands',
      '0010_brands_name_ci',
      '0011_regions',
      '0012_positions',
      '0013_stations',
      '0014_programs',
      '0015_locations',
      '0016_password_resets',
      '0017_email_log',
      '0018_recycle_bin_reassignment_queue',
      '0019_approval_requests',
      '0020_delegations',
      '0021_import_framework',
      '0022_import_master_kinds',
      '0023_persons',
      '0024_employees',
      '0025_import_tdd_team',
      '0026_permission_matrix_seed',
      '0027_settings_default_seed',
    ]);
    assert.deepEqual(await userTables(url), [
      '_meta',
      'approval_requests',
      'audit_log',
      'brands',
      'delegations',
      'email_log',
      'employee_assignments',
      'employees',
      'error_log',
      'files',
      'holidays',
      'id_counters',
      'import_batches',
      'import_rows',
      'job_schedule',
      'jobs',
      'locations',
      'lookups',
      'password_resets',
      'person_aliases',
      'persons',
      'positions',
      'reassignment_queue',
      'record_history',
      'recycle_bin',
      'regions',
      'role_permissions',
      'roles',
      'sessions',
      'settings',
      'settings_bundle_members',
      'settings_bundles',
      'stations',
      'status_history',
      'training_programs',
      'users',
    ]);

    const again = await runMigrations({ url, dir: REAL_DIR, command: 'up' });
    assert.deepEqual(again.ran, []);
    assert.deepEqual(
      again.applied.map((a) => a.version),
      [
        '0001',
        '0002',
        '0003',
        '0004',
        '0005',
        '0006',
        '0007',
        '0008',
        '0009',
        '0010',
        '0011',
        '0012',
        '0013',
        '0014',
        '0015',
        '0016',
        '0017',
        '0018',
        '0019',
        '0020',
        '0021',
        '0022',
        '0023',
        '0024',
        '0025',
        '0026',
        '0027',
      ],
    );

    const down = await runMigrations({
      url,
      dir: REAL_DIR,
      command: 'down',
      steps: first.ran.length,
    });
    assert.deepEqual(down.applied, []);
    assert.deepEqual(await userTables(url), ['_meta']);
    assert.equal(await publicFunctions(url), 0);
  });
});

test('0025 down is refused while a tdd_team batch exists, and changes nothing', async () => {
  await withEmptyDatabase(async (url) => {
    await runMigrations({ url, dir: REAL_DIR, command: 'up' });
    await query(
      url,
      "insert into users (id, hr_employee_no, short_name, role_code, password_hash) values ('USR-0001', '1', 'Synthetic', 'admin', 'x')",
    );
    await query(
      url,
      "insert into import_batches (id, kind, uploaded_by) values ('IMP-000001', 'tdd_team', 'USR-0001')",
    );
    await assert.rejects(
      runMigrations({ url, dir: REAL_DIR, command: 'down', steps: 3 }),
      /import_batches_kind_values/,
    );
    const batches = await query(url, 'select id, kind from import_batches');
    assert.deepEqual(batches.rows, [{ id: 'IMP-000001', kind: 'tdd_team' }]);
  });
});

test('0022 down is refused while a master kind batch exists, and changes nothing', async () => {
  await withEmptyDatabase(async (url) => {
    await runMigrations({ url, dir: REAL_DIR, command: 'up' });
    await query(
      url,
      "insert into users (id, hr_employee_no, short_name, role_code, password_hash) values ('USR-0001', '1', 'Synthetic', 'admin', 'x')",
    );
    await query(
      url,
      "insert into import_batches (id, kind, uploaded_by) values ('IMP-000001', 'brand', 'USR-0001')",
    );
    await assert.rejects(
      runMigrations({ url, dir: REAL_DIR, command: 'down', steps: 6 }),
      /import_batches_kind_values/,
    );
    const batches = await query(url, 'select id, kind from import_batches');
    assert.deepEqual(batches.rows, [{ id: 'IMP-000001', kind: 'brand' }]);
    const latest = await runMigrations({ url, dir: REAL_DIR, command: 'up' });
    // FS-34, FS-35, FS-37: 0023 to 0027 sit above 0022, so the five-step down first rolled them back (each has its own transaction); up re-applies them.
    assert.deepEqual(latest.ran, [
      '0023_persons',
      '0024_employees',
      '0025_import_tdd_team',
      '0026_permission_matrix_seed',
      '0027_settings_default_seed',
    ]);
    assert.equal(latest.applied.at(-1).version, '0027');
    await query(
      url,
      "insert into import_batches (id, kind, uploaded_by) values ('IMP-000002', 'station', 'USR-0001')",
    );
  });
});

test('up applies every migration in order, with sequence default, CHECK and append-only table', async () => {
  await withEmptyDatabase(async (url) => {
    const result = await runMigrations({ url, dir: FIXTURES, command: 'up' });
    assert.deepEqual(result.ran, ['0001_brands', '0002_audit_log']);
    assert.deepEqual(await userTables(url), ['_meta', 'audit_log', 'brands']);

    const brand = await query(
      url,
      "insert into brands (name) values ('Figaro') returning id, row_version",
    );
    assert.deepEqual(brand.rows[0], { id: 'BRD-0001', row_version: 1 });
    await assert.rejects(query(url, "insert into brands (name) values ('')"), /brands_name_check/);

    await query(url, "insert into audit_log (what) values ('created')");
    await assert.rejects(query(url, "update audit_log set what = 'x'"), /append-only/);
    await assert.rejects(query(url, 'delete from audit_log'), /append-only/);
  });
});

test('down returns an empty database to its starting point, and up works again', async () => {
  await withEmptyDatabase(async (url) => {
    await runMigrations({ url, dir: FIXTURES, command: 'up' });
    const down = await runMigrations({ url, dir: FIXTURES, command: 'down', steps: 2 });
    assert.deepEqual(down.ran, ['0002_audit_log', '0001_brands']);
    assert.deepEqual(down.applied, []);
    assert.deepEqual(await userTables(url), ['_meta']);
    const sequences = await query(
      url,
      "select count(*)::int as n from information_schema.sequences where sequence_schema = 'public'",
    );
    assert.equal(sequences.rows[0].n, 0);
    assert.equal(await publicFunctions(url), 0);

    const again = await runMigrations({ url, dir: FIXTURES, command: 'up' });
    assert.deepEqual(again.ran, ['0001_brands', '0002_audit_log']);
  });
});

test('up twice is a no-op, and down without steps reverts only the newest', async () => {
  await withEmptyDatabase(async (url) => {
    await runMigrations({ url, dir: FIXTURES, command: 'up' });
    assert.deepEqual((await runMigrations({ url, dir: FIXTURES, command: 'up' })).ran, []);
    const down = await runMigrations({ url, dir: FIXTURES, command: 'down' });
    assert.deepEqual(down.ran, ['0002_audit_log']);
    assert.deepEqual(
      down.applied.map((a) => a.version),
      ['0001'],
    );
    assert.deepEqual(await userTables(url), ['_meta', 'brands']);
  });
});

test('down is refused in production and changes nothing', async () => {
  await withEmptyDatabase(async (url) => {
    await runMigrations({ url, dir: FIXTURES, command: 'up' });
    await assert.rejects(
      runMigrations({ url, dir: FIXTURES, command: 'down', nodeEnv: 'production' }),
      /Refusing to run down migrations/,
    );
    assert.deepEqual(await userTables(url), ['_meta', 'audit_log', 'brands']);
  });
});

test('editing an applied migration is refused (checksum)', async () => {
  await withEmptyDatabase(async (url) => {
    const copy = await mkdtemp(join(tmpdir(), 'tdms-mig-'));
    try {
      await cp(FIXTURES, copy, { recursive: true });
      await runMigrations({ url, dir: copy, command: 'up' });
      const file = join(copy, '0001_brands.up.sql');
      await writeFile(file, (await readFile(file, 'utf8')) + '\n-- edited later\n');
      await assert.rejects(runMigrations({ url, dir: copy, command: 'up' }), /Checksum mismatch/);
    } finally {
      await rm(copy, { recursive: true, force: true });
    }
  });
});

test('a failing migration rolls back completely and leaves earlier ones applied', async () => {
  await withEmptyDatabase(async (url) => {
    const copy = await mkdtemp(join(tmpdir(), 'tdms-mig-'));
    try {
      await cp(FIXTURES, copy, { recursive: true });
      await writeFile(
        join(copy, '0002_audit_log.up.sql'),
        'create table half_done (id int);\nselect * from table_that_does_not_exist;\n',
      );
      await assert.rejects(
        runMigrations({ url, dir: copy, command: 'up' }),
        /0002_audit_log \(up\) failed/,
      );
      assert.deepEqual(await userTables(url), ['_meta', 'brands']);
      const rows = await query(url, 'select version from _meta order by 1');
      assert.deepEqual(
        rows.rows.map((r) => r.version),
        ['0001'],
      );
    } finally {
      await rm(copy, { recursive: true, force: true });
    }
  });
});

test('two runs at the same time apply each migration once (advisory lock)', async () => {
  await withEmptyDatabase(async (url) => {
    const results = await Promise.all([
      runMigrations({ url, dir: FIXTURES, command: 'up' }),
      runMigrations({ url, dir: FIXTURES, command: 'up' }),
    ]);
    const ran = results.flatMap((r) => r.ran).sort();
    assert.deepEqual(ran, ['0001_brands', '0002_audit_log']);
    assert.deepEqual(await userTables(url), ['_meta', 'audit_log', 'brands']);
  });
});
