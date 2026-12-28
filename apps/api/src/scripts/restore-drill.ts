import { pathToFileURL } from 'node:url';
import { backupRules } from '@tdms/shared';
import { RestoreDrill, type DrillResult } from '../backup/restore-drill.service.js';
import { RestoreRepository } from '../backup/restore.repository.js';
import { filesConfigFromEnv } from '../files/files.config.js';
import { fileStoreFor } from '../files/files.module.js';

/**
 * The restore drill command (FS-40-GAPS PR 2, B3). The operator runs it on their own computer:
 * `npm run restore:drill -w apps/api -- <backup id>` (steps: docs/RESTORE-PROCEDURE.md). It restores one stored
 * backup into a clean, separate database and compares the data hash and the row count of every table with the
 * manifest. It needs, for this one run only: DATABASE_URL (the main database, so the service can refuse it),
 * RESTORE_TARGET_DATABASE_URL (the clean, migrated, empty target), RESTORE_TARGET_CONFIRM_DB (the target database
 * name typed again: the restore ERASES the target, so a wrong or swapped variable must fail; the target name must also differ from the main database name, whatever the host) and the FileStore
 * variables (FILE_STORE_PROVIDER). A target with a host, port, hostaddr or service override in its query string, or a
 * pooled host, is refused.
 * There is no HTTP route. It prints `ok`, `problems` and the table count; it never prints a connection string,
 * a key or a row. Exit code 0: the drill passed; 1: refused, failed or the data did not match.
 */
type Env = Readonly<Record<string, string | undefined>>;

export interface DrillRuntime {
  run(backupId: string, targetUrl: string): Promise<DrillResult>;
}

/** Builds the real drill over the configured FileStore. */
export function createRuntime(mainUrl: string, env: Env): DrillRuntime {
  return new RestoreDrill(fileStoreFor(filesConfigFromEnv(env)), new RestoreRepository(), mainUrl);
}

export async function runRestoreDrill(
  argv: readonly string[],
  env: Env,
  out: (line: string) => void,
  err: (line: string) => void,
  runtimeFor: (mainUrl: string, env: Env) => DrillRuntime = createRuntime,
): Promise<number> {
  const backupId = (argv[0] ?? '').trim();
  if (backupId === '' || argv.length > 1) {
    err(
      'Refused: give exactly one backup id, for example: npm run restore:drill -w apps/api -- <backup id>.',
    );
    return 1;
  }
  if (backupRules.parseBackupKey(`backups/${backupId}.manifest.json`) === null) {
    err('Refused: the backup id is not in the expected form.');
    return 1;
  }
  const mainUrl = (env['DATABASE_URL'] ?? '').trim();
  if (mainUrl === '') {
    err(
      'Refused: DATABASE_URL is missing or blank (it is needed so the drill can refuse the main database).',
    );
    return 1;
  }
  const targetUrl = (env['RESTORE_TARGET_DATABASE_URL'] ?? '').trim();
  if (targetUrl === '') {
    err('Refused: RESTORE_TARGET_DATABASE_URL is missing or blank.');
    return 1;
  }
  let target: URL;
  let mainName: string;
  let targetName: string;
  try {
    const main = new URL(mainUrl);
    target = new URL(targetUrl);
    if (!/^postgres(ql)?:$/.test(main.protocol) || !/^postgres(ql)?:$/.test(target.protocol)) {
      err('Refused: a database setting must use the postgres or postgresql connection scheme.');
      return 1;
    }
    mainName = decodeURIComponent(main.pathname.replace(/^\//, ''));
    targetName = decodeURIComponent(target.pathname.replace(/^\//, ''));
  } catch {
    err('Refused: a database setting is not a valid connection string.');
    return 1;
  }
  for (const key of ['host', 'hostaddr', 'port', 'service', 'dbname', 'user', 'password']) {
    if (target.searchParams.has(key)) {
      err(
        'Refused: RESTORE_TARGET_DATABASE_URL must not carry a query-string override of the connection.',
      );
      return 1;
    }
  }
  if (/pooler|pgbouncer/i.test(target.hostname)) {
    err('Refused: the restore target must be a direct connection, not a pooled host.');
    return 1;
  }
  if (targetName.toLowerCase() === mainName.toLowerCase()) {
    err(
      'Refused: the restore target database must have a different name from the main database (the restore ERASES the target).',
    );
    return 1;
  }
  if (targetName === '' || (env['RESTORE_TARGET_CONFIRM_DB'] ?? '').trim() !== targetName) {
    err(
      'Refused: set RESTORE_TARGET_CONFIRM_DB to the exact name of the target database. The restore ERASES the target.',
    );
    return 1;
  }
  let runtime: DrillRuntime;
  try {
    runtime = runtimeFor(mainUrl, env);
  } catch {
    err('Refused: the file store settings are missing or invalid.');
    return 1;
  }
  try {
    const r = await runtime.run(backupId, targetUrl);
    out(`backup: ${r.backup_id}`);
    out(`ok: ${r.ok}`);
    out(`tables_checked: ${r.tables_checked}`);
    out(`problems: ${JSON.stringify(r.problems)}`);
    return r.ok ? 0 : 1;
  } catch (error) {
    // Never the message: a driver message can carry a query or a value.
    const code = (error as { code?: unknown }).code;
    err(
      `Restore drill failed (${typeof code === 'string' ? code : error instanceof Error ? error.name : 'unknown error'}).`,
    );
    return 1;
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  runRestoreDrill(
    process.argv.slice(2),
    process.env,
    (l) => process.stdout.write(`${l}\n`),
    (l) => process.stderr.write(`${l}\n`),
  ).then(
    (code) => process.exit(code),
    () => process.exit(1),
  );
}
