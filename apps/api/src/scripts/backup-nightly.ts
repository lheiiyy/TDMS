import { pathToFileURL } from 'node:url';
import type { backupRules } from '@tdms/shared';
import { BackupRepository } from '../backup/backup.repository.js';
import { BackupService } from '../backup/backup.service.js';
import { openDatabase } from '../database/open-database.js';
import { filesConfigFromEnv } from '../files/files.config.js';
import { fileStoreFor } from '../files/files.module.js';
import { SystemClock } from '../settings/clock.port.js';
import { SETTING_DEFINITIONS, SettingRegistry } from '../settings/setting-registry.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import { SettingsService } from '../settings/settings.service.js';

/**
 * The nightly backup command (FS-26 request item 2). The host's scheduler calls `npm run backup:nightly -w apps/api`
 * (the steps are in PLAN section 15; nothing is scheduled by this slice). It needs DATABASE_URL and the FileStore
 * variables (FILE_STORE_PROVIDER). It prints one line and never prints a connection string, a key or a row.
 * Exit code 0: a backup was written and verified; 1: refused or failed, and nothing was pruned.
 */
type Env = Readonly<Record<string, string | undefined>>;

export interface BackupCliRuntime {
  take(
    trigger: backupRules.BackupTrigger,
  ): Promise<{ backup_id: string; tables: number; rows: number }>;
  close(): Promise<void>;
}

/** Builds the real services over one database connection. */
export function createRuntime(databaseUrl: string, env: Env): BackupCliRuntime {
  const { uow, ids, audit, close } = openDatabase(databaseUrl);
  const clock = new SystemClock();
  const settings = new SettingsService(
    uow,
    new SettingsRepository(),
    new SettingRegistry(SETTING_DEFINITIONS, []),
    clock,
    audit,
    ids,
  );
  const service = new BackupService(
    new BackupRepository(databaseUrl),
    fileStoreFor(filesConfigFromEnv(env)),
    settings,
    clock,
    uow,
    audit,
    ids,
  );
  return { take: (trigger) => service.take(trigger, null), close };
}

export async function runBackupNightly(
  env: Env,
  out: (line: string) => void,
  err: (line: string) => void,
  runtimeFor: (databaseUrl: string, env: Env) => BackupCliRuntime = createRuntime,
): Promise<number> {
  const databaseUrl = (env['DATABASE_URL'] ?? '').trim();
  if (databaseUrl === '') {
    err('Refused: DATABASE_URL is missing or blank.');
    return 1;
  }
  let runtime: BackupCliRuntime;
  try {
    runtime = runtimeFor(databaseUrl, env);
  } catch {
    err('Refused: the file store settings are missing or invalid.');
    return 1;
  }
  try {
    const s = await runtime.take('nightly');
    out(`Backup ${s.backup_id} written: ${s.tables} tables, ${s.rows} rows.`);
    return 0;
  } catch (error) {
    // Never the message: a driver message can carry a query or a value.
    const code = (error as { code?: unknown }).code;
    err(
      `Backup failed (${typeof code === 'string' ? code : error instanceof Error ? error.name : 'unknown error'}). Nothing was pruned.`,
    );
    return 1;
  } finally {
    await runtime.close();
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  runBackupNightly(
    process.env,
    (l) => process.stdout.write(`${l}\n`),
    (l) => process.stderr.write(`${l}\n`),
  ).then(
    (code) => process.exit(code),
    () => process.exit(1),
  );
}
