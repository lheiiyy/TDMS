import { createHash } from 'node:crypto';
import { createGzip } from 'node:zlib';
import { Injectable, Logger } from '@nestjs/common';
import { backupRules, errors } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FileStore, storeUnavailable } from '../files/file-store.port.js';
import { Clock } from '../settings/clock.port.js';
import { SettingsService } from '../settings/settings.service.js';
import { BackupRepository } from './backup.repository.js';

/** Who started the backup: a signed-in Admin, or nobody (the nightly job). */
export interface BackupActor {
  userId: string;
  hrEmployeeNo: string;
}

export interface BackupSummary {
  backup_id: string;
  created_at: string;
  trigger: backupRules.BackupTrigger;
  schema_version: string;
  tables: number;
  rows: number;
  data_bytes: number;
  data_sha256: string;
}

export interface BackupListItem {
  backup_id: string;
  /** False when the manifest is missing, unreadable or its data object is missing. */
  valid: boolean;
  summary: BackupSummary | null;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function summaryOf(m: backupRules.BackupManifest): BackupSummary {
  return {
    backup_id: m.backup_id,
    created_at: m.created_at,
    trigger: m.trigger,
    schema_version: m.schema_version,
    tables: m.tables.length,
    rows: m.tables.reduce((n, t) => n + t.rows, 0),
    data_bytes: m.data_bytes,
    data_sha256: m.data_sha256,
  };
}

/** One gzip object of JSON lines: `{"table":"brands","row":{...}}`, tables in the order of the snapshot. */
async function gzipLines(lines: AsyncIterable<string>): Promise<Uint8Array> {
  const gz = createGzip();
  const chunks: Buffer[] = [];
  const done = new Promise<void>((resolve, reject) => {
    gz.on('data', (c: Buffer) => chunks.push(c));
    gz.on('end', resolve);
    gz.on('error', reject);
  });
  for await (const line of lines) {
    if (!gz.write(line)) await new Promise((r) => gz.once('drain', r));
  }
  gz.end();
  await done;
  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * The database backup (FS-26 request items 1 and 2; Leo's G-02). A full logical backup of every table of `public`
 * (not the migration bookkeeping table) is written through the FileStore port as one gzip data object and one
 * manifest object, then read back and checked. Retention keeps the newest CFG-093 backups (nightly and on-demand
 * together) and prunes only after the new backup is written and verified. `take` is the entry point for the nightly
 * job, the Admin route and the future import commit (FS-31). Uploaded files are not part of it (AO-05).
 */
@Injectable()
export class BackupService {
  private readonly logger = new Logger('Backup');

  constructor(
    private readonly repo: BackupRepository,
    private readonly store: FileStore,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly uow: UnitOfWork,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  /** CFG-093, read before anything is written: a missing value gives CONFIG_MISSING and no backup is made. */
  private async keepCount(): Promise<number> {
    const row = await this.settings.getEffective(backupRules.RETENTION_SETTING_KEY);
    const n = Number(row.value);
    if (!Number.isInteger(n) || n < 1)
      throw errors.configMissing('The backup retention setting is invalid.');
    return n;
  }

  async take(
    trigger: backupRules.BackupTrigger,
    actor: BackupActor | null,
  ): Promise<BackupSummary> {
    const keep = await this.keepCount();
    // With FILE_STORE_PROVIDER=off nothing is read or written: the safe EXTERNAL error.
    if (this.store.provider === 'off') throw storeUnavailable();

    const createdAt = this.clock.now().toISOString();
    const id = backupRules.backupIdOf(createdAt, trigger);
    const dataKey = backupRules.backupKey(id, 'data');
    const manifestKey = backupRules.backupKey(id, 'manifest');

    const snapshot = await this.repo.readSnapshot(async (reader) => {
      const schemaVersion = await reader.schemaVersion();
      const tables = await reader.tables();
      const counts = new Map<string, number>(tables.map((t) => [t, 0]));
      async function* lines(): AsyncGenerator<string> {
        for (const table of tables)
          for await (const batch of reader.rows(table)) {
            counts.set(table, counts.get(table)! + batch.length);
            yield batch.map((row) => `${JSON.stringify({ table, row })}\n`).join('');
          }
      }
      const bytes = await gzipLines(lines());
      return {
        schemaVersion,
        bytes,
        tables: tables.map((name) => ({ name, rows: counts.get(name)! })),
      };
    });

    const sha256 = sha256Hex(snapshot.bytes);
    const manifest = backupRules.buildManifest({
      createdAtIso: createdAt,
      schemaVersion: snapshot.schemaVersion,
      trigger,
      tables: snapshot.tables,
      dataSha256: sha256,
      dataBytes: snapshot.bytes.length,
    });

    // A second backup in the same second (double click, retry) must not touch the first one's objects.
    if ((await this.store.exists(dataKey)) || (await this.store.exists(manifestKey)))
      throw errors.conflict(null, 'A backup with this identifier already exists.');

    // The data object goes first and the manifest last: a failed write never leaves a manifest, so a backup
    // without a manifest is not a backup (it is removed again here).
    try {
      await this.store.put(dataKey, snapshot.bytes);
      await this.store.put(manifestKey, new TextEncoder().encode(JSON.stringify(manifest)));
      const back = await this.store.get(dataKey);
      const problems = back
        ? backupRules.compareManifest(manifest, { sha256: sha256Hex(back), bytes: back.length })
        : ['data object is missing'];
      if (problems.length > 0) throw errors.server('The backup failed its check after writing.');
    } catch (e) {
      await this.store.remove(manifestKey).catch(() => undefined);
      await this.store.remove(dataKey).catch(() => undefined);
      throw e;
    }

    await this.uow.run(async (tx) =>
      this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'BACKUP.CREATED',
        entity: 'backup',
        recordId: id,
        newValue: {
          trigger,
          schema_version: manifest.schema_version,
          tables: manifest.tables.length,
          data_sha256: sha256,
        },
        userId: actor?.userId ?? null,
        hrEmployeeNo: actor?.hrEmployeeNo ?? null,
      }),
    );

    await this.prune(keep, actor);
    return summaryOf(manifest);
  }

  /** Removes the backups beyond the newest `keep` (called only after a verified new backup). */
  private async prune(keep: number, actor: BackupActor | null): Promise<void> {
    // Only complete backups (data and manifest both present) count toward the number kept.
    const parts = new Map<string, Set<string>>();
    for (const k of await this.store.list('backups/')) {
      const parsed = backupRules.parseBackupKey(k);
      if (!parsed) continue;
      const set = parts.get(parsed.id) ?? new Set<string>();
      set.add(parsed.part);
      parts.set(parsed.id, set);
    }
    const ids = [...parts].filter(([, s]) => s.has('data') && s.has('manifest')).map(([id]) => id);
    const { prune } = backupRules.chooseRetention(ids, keep, true);
    if (prune.length === 0) return;
    for (const id of prune) {
      // The manifest goes first, so a half-removed backup never looks valid.
      await this.store.remove(backupRules.backupKey(id, 'manifest'));
      await this.store.remove(backupRules.backupKey(id, 'data'));
    }
    this.logger.log(`Pruned ${prune.length} backup(s).`);
    await this.uow.run(async (tx) =>
      this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'BACKUP.PRUNED',
        entity: 'backup',
        recordId: prune[0] ?? null,
        newValue: { removed: prune, kept: keep },
        userId: actor?.userId ?? null,
        hrEmployeeNo: actor?.hrEmployeeNo ?? null,
      }),
    );
  }

  /** The stored backups, newest first, with the manifest summary. Never returns a key, a path or the data. */
  async list(): Promise<BackupListItem[]> {
    const keys = (await this.store.list('backups/'))
      .map((k) => backupRules.parseBackupKey(k))
      .filter((k): k is NonNullable<typeof k> => k !== null);
    const idsFound = [...new Set(keys.map((k) => k.id))].sort().reverse();
    const out: BackupListItem[] = [];
    for (const id of idsFound) {
      const manifestBytes = await this.store.get(backupRules.backupKey(id, 'manifest'));
      const manifest = manifestBytes
        ? backupRules.parseManifest(new TextDecoder().decode(manifestBytes))
        : null;
      const dataThere = await this.store.exists(backupRules.backupKey(id, 'data'));
      out.push({
        backup_id: id,
        valid: manifest !== null && dataThere,
        summary: manifest ? summaryOf(manifest) : null,
      });
    }
    return out;
  }
}
