// In-repo migration runner (FS-03). SQL files are the single schema source (PLAN section 3).
//
//   DATABASE_URL=... node tools/migrate.mjs up [--steps n] [--dir db/migrations]
//   DATABASE_URL=... node tools/migrate.mjs down [--steps n]      (default 1; never in production)
//   DATABASE_URL=... node tools/migrate.mjs status
//
// Files: db/migrations/NNNN_name.up.sql and NNNN_name.down.sql. Each migration runs in one
// transaction together with its _meta row. A session advisory lock serialises concurrent runs.
// The database URL is read from DATABASE_URL only and is never printed.
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { assertDownAllowed, checksum, groupMigrations, planMigrations } from './lib/migrations.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_DIR = join(ROOT, 'db', 'migrations');
const LOCK_KEY = 7410001; // arbitrary constant for pg_advisory_lock; "TDMS migrations"

async function loadMigrations(dir) {
  const files = await readdir(dir);
  const migrations = groupMigrations(files);
  for (const m of migrations) {
    m.upSql = await readFile(join(dir, m.upFile), 'utf8');
    m.downSql = await readFile(join(dir, m.downFile), 'utf8');
    m.upChecksum = checksum(m.upSql);
  }
  return migrations;
}

/**
 * @param {{ url: string, dir?: string, command: 'up'|'down'|'status', steps?: number,
 *           nodeEnv?: string, log?: (line: string) => void }} options
 * @returns {Promise<{ ran: string[], applied: { version: string, name: string }[] }>}
 */
export async function runMigrations({
  url,
  dir = DEFAULT_DIR,
  command,
  steps,
  nodeEnv,
  log = () => {},
}) {
  if (!url) throw new Error('DATABASE_URL is required (see .env.example)');
  if (command === 'down') assertDownAllowed(nodeEnv);
  const migrations = await loadMigrations(dir); // parse and validate before touching the database
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const ran = [];
  try {
    await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`create table if not exists _meta (
      version text primary key,
      name text not null,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`);
    const readApplied = async () =>
      (await client.query('select version, name, checksum from _meta order by version')).rows;
    if (command !== 'status') {
      const todo = planMigrations({ migrations, applied: await readApplied(), command, steps });
      for (const m of todo) {
        await client.query('begin');
        try {
          if (command === 'up') {
            await client.query(m.upSql);
            await client.query('insert into _meta (version, name, checksum) values ($1, $2, $3)', [
              m.version,
              m.name,
              m.upChecksum,
            ]);
          } else {
            await client.query(m.downSql);
            await client.query('delete from _meta where version = $1', [m.version]);
          }
          await client.query('commit');
        } catch (error) {
          await client.query('rollback');
          throw new Error(`Migration ${m.version}_${m.name} (${command}) failed: ${error.message}`);
        }
        ran.push(`${m.version}_${m.name}`);
        log(`${command} ${m.version}_${m.name}`);
      }
    }
    const applied = (await readApplied()).map(({ version, name }) => ({ version, name }));
    return { ran, applied };
  } finally {
    await client.query('select pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    await client.end();
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!['up', 'down', 'status'].includes(command)) {
    console.error('Usage: node tools/migrate.mjs <up|down|status> [--steps n] [--dir path]');
    process.exit(2);
  }
  const option = (name) => {
    const i = rest.indexOf(name);
    return i === -1 ? undefined : rest[i + 1];
  };
  const steps = option('--steps') === undefined ? undefined : Number(option('--steps'));
  if (steps !== undefined && (!Number.isInteger(steps) || steps < 1)) {
    console.error('--steps must be a whole number of 1 or more');
    process.exit(2);
  }
  const dir = option('--dir') ? resolve(option('--dir')) : DEFAULT_DIR;
  try {
    const { ran, applied } = await runMigrations({
      url: process.env.DATABASE_URL,
      dir,
      command,
      steps,
      nodeEnv: process.env.NODE_ENV,
      log: (line) => console.log(line),
    });
    if (command === 'status') {
      console.log(
        applied.length
          ? applied.map((a) => `applied ${a.version}_${a.name}`).join('\n')
          : 'no migrations applied',
      );
    } else if (!ran.length) {
      console.log(`nothing to ${command}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
