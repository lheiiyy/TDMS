// DB test harness: one temporary database per test file, migrated with the in-repo runner.
// Used by tools/migrate.int.test.mjs and by the api integration tests (apps/api/src/test-support).
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { DEFAULT_DIR, runMigrations } from '../migrate.mjs';

/** Fails loudly (never skips silently) when the integration database is not configured. */
export function requireAdminUrl(value) {
  if (!value) {
    throw new Error(
      'TEST_DATABASE_URL is required for integration tests (see .env.example and docker-compose.yml)',
    );
  }
  return value;
}

/**
 * Creates `tdms_test_<random>` on the server that `adminUrl` points to, applies the migrations in
 * `migrationsDir` (default db/migrations), and returns its URL and a drop() function.
 * `adminUrl` must belong to a role that may create and drop databases, and should name the
 * maintenance database (for example .../postgres).
 * @returns {Promise<{ name: string, url: string, drop: () => Promise<void> }>}
 */
export async function createTestDatabase({ adminUrl, migrationsDir = DEFAULT_DIR }) {
  requireAdminUrl(adminUrl);
  const name = `tdms_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`create database "${name}"`);
  } finally {
    await admin.end();
  }
  const target = new URL(adminUrl);
  target.pathname = `/${name}`;
  const url = target.toString();
  const drop = async () => {
    const dropper = new pg.Client({ connectionString: adminUrl });
    await dropper.connect();
    try {
      await dropper.query(
        'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
        [name],
      );
      await dropper.query(`drop database if exists "${name}"`);
    } finally {
      await dropper.end();
    }
  };
  try {
    await runMigrations({ url, dir: migrationsDir, command: 'up' });
  } catch (error) {
    await drop();
    throw error;
  }
  return { name, url, drop };
}
