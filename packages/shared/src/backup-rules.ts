// FS-26 T1: pure rules of the database backup (PLAN FS-26; Leo's G-02: keep 14 nightly backups, CFG-093).
// Pure: no I/O, no clock read, no hashing. The service passes in the time, the counts and the sha256 text.

/** How a backup was started. The key and the manifest carry it. */
export const BACKUP_TRIGGERS = ['nightly', 'on_demand'] as const;
export type BackupTrigger = (typeof BACKUP_TRIGGERS)[number];

/** The setting that says how many backups are kept (CONFIGURATION CFG-093; G-02 decision: 14). */
export const RETENTION_SETTING_KEY = 'CFG-093';
export const MANIFEST_FORMAT = 1;
const SHA256 = /^[0-9a-f]{64}$/;
const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z$/;
const KEY = /^backups\/(BKP-\d{8}T\d{6}Z-(?:nightly|on_demand))\.(data\.gz|manifest\.json)$/;

export type BackupPart = 'data' | 'manifest';

/** The backup id of a start time (an ISO UTC text such as `2026-12-21T01:02:03.456Z`) and a trigger. */
export function backupIdOf(createdAtIso: string, trigger: BackupTrigger): string {
  const m = ISO_UTC.exec(createdAtIso);
  if (!m || !(BACKUP_TRIGGERS as readonly string[]).includes(trigger))
    throw new RangeError('A backup id needs an ISO UTC time and a known trigger.');
  return `BKP-${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}${m[6]}Z-${trigger}`;
}

/** The FileStore key of one part of a backup. Made from the clock and the trigger only (FS-26 plan L3). */
export function backupKey(backupId: string, part: BackupPart): string {
  const key = `backups/${backupId}.${part === 'data' ? 'data.gz' : 'manifest.json'}`;
  if (!KEY.test(key)) throw new RangeError('Not a backup id.');
  return key;
}

/** Reads a backup key; null for any other text. */
export function parseBackupKey(
  key: string,
): { id: string; part: BackupPart; trigger: BackupTrigger } | null {
  const m = KEY.exec(key);
  if (!m) return null;
  const id = m[1]!;
  return {
    id,
    part: m[2] === 'data.gz' ? 'data' : 'manifest',
    trigger: id.endsWith('on_demand') ? 'on_demand' : 'nightly',
  };
}

export interface BackupTable {
  name: string;
  rows: number;
}

/** The manifest of one backup, stored next to its data object. */
export interface BackupManifest {
  format: typeof MANIFEST_FORMAT;
  backup_id: string;
  created_at: string;
  schema_version: string;
  trigger: BackupTrigger;
  tables: BackupTable[];
  data_sha256: string;
  data_bytes: number;
}

export function buildManifest(input: {
  createdAtIso: string;
  schemaVersion: string;
  trigger: BackupTrigger;
  tables: BackupTable[];
  dataSha256: string;
  dataBytes: number;
}): BackupManifest {
  if (!SHA256.test(input.dataSha256))
    throw new RangeError('The data sha256 must be 64 hex digits.');
  if (!Number.isInteger(input.dataBytes) || input.dataBytes < 0)
    throw new RangeError('The data size must be a whole number.');
  return {
    format: MANIFEST_FORMAT,
    backup_id: backupIdOf(input.createdAtIso, input.trigger),
    created_at: input.createdAtIso,
    schema_version: input.schemaVersion,
    trigger: input.trigger,
    tables: input.tables.map((t) => ({ name: t.name, rows: t.rows })),
    data_sha256: input.dataSha256,
    data_bytes: input.dataBytes,
  };
}

/** The manifest in a text, or null when it is not a manifest of this format (never throws). */
export function parseManifest(text: string): BackupManifest | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const m = v as Record<string, unknown>;
  const tables = m.tables;
  if (
    m.format !== MANIFEST_FORMAT ||
    typeof m.backup_id !== 'string' ||
    typeof m.created_at !== 'string' ||
    typeof m.schema_version !== 'string' ||
    !(BACKUP_TRIGGERS as readonly unknown[]).includes(m.trigger) ||
    typeof m.data_sha256 !== 'string' ||
    !SHA256.test(m.data_sha256) ||
    !Number.isInteger(m.data_bytes) ||
    !Array.isArray(tables) ||
    !tables.every(
      (t) =>
        typeof t === 'object' &&
        t !== null &&
        typeof (t as BackupTable).name === 'string' &&
        Number.isInteger((t as BackupTable).rows) &&
        (t as BackupTable).rows >= 0,
    )
  )
    return null;
  return v as BackupManifest;
}

/**
 * What differs between a manifest and what was found (empty list: they match). `rows` is the row count per
 * table found in a restored database (restore drill) and may be left out when only the data object is checked.
 */
export function compareManifest(
  manifest: BackupManifest,
  actual: { sha256?: string; bytes?: number; rows?: Record<string, number> },
): string[] {
  const out: string[] = [];
  if (actual.sha256 !== undefined && actual.sha256 !== manifest.data_sha256)
    out.push('data sha256 differs from the manifest');
  if (actual.bytes !== undefined && actual.bytes !== manifest.data_bytes)
    out.push('data size differs from the manifest');
  if (actual.rows) {
    for (const t of manifest.tables) {
      const found = actual.rows[t.name];
      if (found === undefined) out.push(`table ${t.name} is missing`);
      else if (found !== t.rows)
        out.push(`table ${t.name} has ${found} rows, manifest says ${t.rows}`);
    }
    const known = new Set(manifest.tables.map((t) => t.name));
    for (const name of Object.keys(actual.rows))
      if (!known.has(name)) out.push(`table ${name} is not in the manifest`);
  }
  return out;
}

export interface RetentionChoice {
  keep: string[];
  prune: string[];
}

/**
 * Retention (G-02, CFG-093; FS-26 plan L4): keep the newest `keep` backups, nightly and on-demand counted together,
 * newest first (the id starts with its UTC time, so the text order is the time order). Nothing is pruned when the
 * newest backup did not verify, and never fewer than one stays. `keep` is read from settings by the caller; a value
 * that is not a whole number of 1 or more is refused here as well.
 */
export function chooseRetention(
  backupIds: readonly string[],
  keep: unknown,
  newestVerified: boolean,
): RetentionChoice {
  if (typeof keep !== 'number' || !Number.isInteger(keep) || keep < 1)
    throw new RangeError('The number of backups to keep must be a whole number of 1 or more.');
  const newestFirst = [...new Set(backupIds)].sort().reverse();
  if (!newestVerified) return { keep: newestFirst, prune: [] };
  return { keep: newestFirst.slice(0, keep), prune: newestFirst.slice(keep) };
}
