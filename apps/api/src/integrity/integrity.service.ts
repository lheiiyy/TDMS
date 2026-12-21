import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { backupRules, integrityRules } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FileStore } from '../files/file-store.port.js';
import { Clock } from '../settings/clock.port.js';
import { IntegrityRepository } from './integrity.repository.js';

export interface IntegrityActor {
  userId: string;
  hrEmployeeNo: string;
}

export type IntegrityRunReport = integrityRules.IntegrityReport & {
  /** How many stored backups were re-read and compared with their manifest. */
  backups_checked: number;
};

/**
 * The read-only integrity job (FS-26 request item 4). It reports; it never fixes. Checks: orphan foreign and
 * polymorphic references, broken status history chains, audit gaps (a changed or status-changed record with no audit
 * row, and a gap in the audit id sequence), and a stored backup whose bytes no longer match its manifest. Files
 * without an object are the FS-25 orphan report's (`GET /api/v1/admin/files/orphans`) and are not repeated here.
 * The one write is its own audit row (INTEGRITY.RUN), in the same transaction as the reads.
 */
@Injectable()
export class IntegrityService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: IntegrityRepository,
    private readonly store: FileStore,
    private readonly clock: Clock,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  /** Re-reads each stored backup and compares its data object with its manifest. */
  private async backupHashes(): Promise<{
    entries: integrityRules.IntegrityEntry[];
    checked: number;
  }> {
    if (this.store.provider === 'off') return { entries: [], checked: 0 };
    const entries: integrityRules.IntegrityEntry[] = [];
    const keys = (await this.store.list('backups/'))
      .map((k) => backupRules.parseBackupKey(k))
      .filter((k): k is NonNullable<typeof k> => k !== null);
    const idsFound = [...new Set(keys.map((k) => k.id))].sort();
    for (const id of idsFound) {
      const manifestBytes = await this.store.get(backupRules.backupKey(id, 'manifest'));
      const manifest = manifestBytes
        ? backupRules.parseManifest(new TextDecoder().decode(manifestBytes))
        : null;
      if (!manifest) {
        entries.push({ ref: id, detail: 'the manifest is missing or unreadable' });
        continue;
      }
      const data = await this.store.get(backupRules.backupKey(id, 'data'));
      if (!data) {
        entries.push({ ref: id, detail: 'the data object is missing' });
        continue;
      }
      for (const p of backupRules.compareManifest(manifest, {
        sha256: createHash('sha256').update(data).digest('hex'),
        bytes: data.length,
      }))
        entries.push({ ref: id, detail: p });
    }
    return { entries, checked: idsFound.length };
  }

  async run(actor: IntegrityActor | null): Promise<IntegrityRunReport> {
    const backups = await this.backupHashes();
    return this.uow.run(async (tx) => {
      const fk = await this.repo.orphanForeignKeys(tx);
      const poly = await this.repo.orphanPolymorphic(tx);
      const chains = integrityRules.checkHistoryChains(await this.repo.statusHistoryRows(tx));
      const gaps = integrityRules.findSequenceGaps(await this.repo.auditNumbers(tx));
      const noAuditHistory = await this.repo.historyWithoutAudit(tx);
      const noAuditChange = await this.repo.changedWithoutAudit(tx);

      const gapEntries = gaps.slice(0, integrityRules.REPORT_LIMIT).map((n) => ({
        ref: `AUD-${String(n).padStart(6, '0')}`,
        detail: 'a number is missing in the audit id sequence',
      }));
      const checks: Record<integrityRules.IntegrityCheckName, integrityRules.CheckResult> = {
        orphan_references: integrityRules.capEntries(
          [...fk.entries, ...poly.entries],
          fk.total + poly.total,
        ),
        history_chains: integrityRules.capEntries(chains),
        audit_gaps: integrityRules.capEntries(
          [...gapEntries, ...noAuditHistory.entries, ...noAuditChange.entries],
          gaps.length + noAuditHistory.total + noAuditChange.total,
        ),
        backup_hashes: integrityRules.capEntries(backups.entries),
      };
      const report = {
        ...integrityRules.buildReport(this.clock.now().toISOString(), checks, poly.unchecked),
        backups_checked: backups.checked,
      };
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'INTEGRITY.RUN',
        entity: 'integrity',
        recordId: null,
        newValue: {
          ok: report.ok,
          counts: Object.fromEntries(
            integrityRules.INTEGRITY_CHECKS.map((c) => [c, report.checks[c].count]),
          ),
        },
        userId: actor?.userId ?? null,
        hrEmployeeNo: actor?.hrEmployeeNo ?? null,
      });
      return report;
    });
  }
}
