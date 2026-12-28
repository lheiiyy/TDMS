import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { Injectable } from '@nestjs/common';
import { backupRules, errors } from '@tdms/shared';
import { FileStore } from '../files/file-store.port.js';
import { BACKUP_DATABASE_URL, sameDatabase } from './backup.config.js';
import { RestoreBatch, RestoreRepository } from './restore.repository.js';
import { Inject } from '@nestjs/common';

export interface DrillResult {
  backup_id: string;
  ok: boolean;
  /** One line per difference between the manifest and the restored database; empty when they match. */
  problems: string[];
  tables_checked: number;
}

/** Decodes the data object into per-table row groups, in file order (consecutive lines of one table are one group). */
export function* readBatches(data: Uint8Array): Generator<RestoreBatch> {
  const text = gunzipSync(data).toString('utf8');
  let current: RestoreBatch | null = null;
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const parsed = JSON.parse(line) as { table: string; row: unknown };
    if (current && current.table === parsed.table) current.rows.push(parsed.row);
    else {
      if (current) yield current;
      current = { table: parsed.table, rows: [parsed.row] };
    }
  }
  if (current) yield current;
}

/**
 * The restore drill (FS-26 request item 3). It restores one stored backup into a clean, separate database that the
 * caller created and migrated, and proves that the data hash and the row count of every table equal the manifest.
 * It refuses the main database. There is no route for it (the operator runs `npm run restore:drill -w apps/api`) and the app never restores into the main database.
 */
@Injectable()
export class RestoreDrill {
  constructor(
    private readonly store: FileStore,
    private readonly repo: RestoreRepository,
    @Inject(BACKUP_DATABASE_URL) private readonly mainDatabaseUrl: string | undefined,
  ) {}

  async run(backupId: string, targetUrl: string): Promise<DrillResult> {
    if (this.mainDatabaseUrl && sameDatabase(targetUrl, this.mainDatabaseUrl))
      throw errors.blockedByRule(
        'RESTORE_MAIN_DATABASE',
        'A restore never targets the main database.',
      );
    const manifestBytes = await this.store.get(backupRules.backupKey(backupId, 'manifest'));
    const manifest = manifestBytes
      ? backupRules.parseManifest(new TextDecoder().decode(manifestBytes))
      : null;
    if (!manifest) throw errors.notFound('The backup manifest was not found.');
    const data = await this.store.get(backupRules.backupKey(backupId, 'data'));
    if (!data) throw errors.notFound('The backup data was not found.');

    const problems = backupRules.compareManifest(manifest, {
      sha256: createHash('sha256').update(data).digest('hex'),
      bytes: data.length,
    });
    // A tampered data object is not loaded at all.
    if (problems.length > 0) return { backup_id: backupId, ok: false, problems, tables_checked: 0 };

    const target = await this.repo.schemaVersion(targetUrl);
    if (target !== manifest.schema_version)
      return {
        backup_id: backupId,
        ok: false,
        problems: [
          `target schema version ${target ?? 'none'} differs from the manifest (${manifest.schema_version})`,
        ],
        tables_checked: 0,
      };
    const tables = manifest.tables.map((t) => t.name);
    await this.repo.restore(
      targetUrl,
      tables,
      (async function* () {
        yield* readBatches(data);
      })(),
    );
    const found = await this.repo.countRows(targetUrl, tables);
    const diff = backupRules.compareManifest(manifest, { rows: found });
    return {
      backup_id: backupId,
      ok: diff.length === 0,
      problems: diff,
      tables_checked: tables.length,
    };
  }
}
