// Pure helpers for the migration runner: no I/O, no database. Unit-tested in tools/migrate.test.mjs.
import { createHash } from 'node:crypto';

const FILE = /^(\d{4})_([a-z0-9_]+)\.(up|down)\.sql$/;

/** SHA-256 of a migration's up script. Stored in _meta to detect edits to applied migrations. */
export function checksum(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Groups file names (db/migrations) into ordered migrations.
 * Rules: NNNN_name.up.sql and NNNN_name.down.sql, four-digit versions, every up has its down,
 * no duplicate version, other files (README.md) are ignored.
 * @param {string[]} fileNames
 * @returns {{ version: string, name: string, upFile: string, downFile: string }[]}
 */
export function groupMigrations(fileNames) {
  const byVersion = new Map();
  for (const file of fileNames) {
    const m = FILE.exec(file);
    if (!m) {
      if (/\.sql$/i.test(file))
        throw new Error(`Bad migration file name: ${file} (use NNNN_name.up.sql / .down.sql)`);
      continue;
    }
    const [, version, name, kind] = m;
    const entry = byVersion.get(version) ?? { version, name, upFile: null, downFile: null };
    if (entry.name !== name)
      throw new Error(`Version ${version} is used by two names: ${entry.name} and ${name}`);
    if (entry[kind + 'File']) throw new Error(`Duplicate ${kind} file for version ${version}`);
    entry[kind + 'File'] = file;
    byVersion.set(version, entry);
  }
  const list = [...byVersion.values()].sort((a, b) => a.version.localeCompare(b.version));
  for (const e of list) {
    if (!e.upFile) throw new Error(`Migration ${e.version}_${e.name} has no up file`);
    if (!e.downFile) throw new Error(`Migration ${e.version}_${e.name} has no down file`);
  }
  return list;
}

/**
 * Decides what to run. `applied` is the rows of _meta ({ version, name, checksum }).
 * Throws on a checksum mismatch, an applied migration missing from disk, or an unapplied
 * migration older than an applied one (out of order).
 */
export function planMigrations({ migrations, applied, command, steps }) {
  const onDisk = new Map(migrations.map((m) => [m.version, m]));
  for (const row of applied) {
    const m = onDisk.get(row.version);
    if (!m)
      throw new Error(
        `Applied migration ${row.version}_${row.name} is missing from the migrations folder`,
      );
    if (m.upChecksum !== undefined && m.upChecksum !== row.checksum) {
      throw new Error(
        `Checksum mismatch for applied migration ${row.version}_${row.name}: its up file was edited after it ran`,
      );
    }
  }
  const appliedVersions = new Set(applied.map((r) => r.version));
  if (command === 'up') {
    const maxApplied =
      applied
        .map((r) => r.version)
        .sort()
        .at(-1) ?? '';
    const pending = migrations.filter((m) => !appliedVersions.has(m.version));
    const outOfOrder = pending.find((m) => m.version < maxApplied);
    if (outOfOrder)
      throw new Error(
        `Migration ${outOfOrder.version}_${outOfOrder.name} is older than the latest applied one (out of order)`,
      );
    return steps ? pending.slice(0, steps) : pending;
  }
  if (command === 'down') {
    const newestFirst = [...applied].sort((a, b) => b.version.localeCompare(a.version));
    return newestFirst.slice(0, steps ?? 1).map((r) => onDisk.get(r.version));
  }
  throw new Error(`Unknown command: ${command}`);
}

/** `down` is never allowed against production. */
export function assertDownAllowed(nodeEnv) {
  if (nodeEnv === 'production')
    throw new Error('Refusing to run down migrations when NODE_ENV=production');
}
