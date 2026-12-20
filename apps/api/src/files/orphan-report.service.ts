import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FileOwnerRegistry } from './file-owner.registry.js';
import { FileStore } from './file-store.port.js';
import { FilesRepository } from './files.repository.js';

/** The most entries of one list in the report; `truncated` says when more exist. */
export const REPORT_LIMIT = 200;

export interface OrphanReport {
  /** Active files whose owning record no longer exists. */
  files_without_owner: {
    file_id: string;
    owner_ref: { type: string; id: string };
    kind: string;
    size: number;
    created_at: string;
  }[];
  /** Active files whose stored object is missing. */
  files_without_object: string[];
  /** Stored objects (by file id) that have no `files` row. */
  objects_without_row: string[];
  /** Owner types nobody registered, so their owners could not be checked. */
  owner_types_unchecked: string[];
  truncated: boolean;
}

/**
 * Orphan detection (FS-25 request item 4): a read-only report for Admin. It deletes nothing and writes no row;
 * what to do with an orphan is decided by a person.
 */
@Injectable()
export class OrphanReportService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: FilesRepository,
    private readonly store: FileStore,
    private readonly owners: FileOwnerRegistry,
  ) {}

  async report(): Promise<OrphanReport> {
    const keys = await this.store.list();
    return this.uow.run(async (tx) => {
      const rows = await this.repo.listActive(tx);
      const allIds = new Set(await this.repo.listIds(tx));
      const stored = new Set(keys.map((k) => k.slice('files/'.length)));
      let truncated = false;
      const cap = <T>(list: T[]): T[] => {
        if (list.length > REPORT_LIMIT) truncated = true;
        return list.slice(0, REPORT_LIMIT);
      };

      const withoutOwner: OrphanReport['files_without_owner'] = [];
      const unchecked = new Set<string>();
      for (const r of rows) {
        const rule = this.owners.get(r.owner_record_type);
        if (!rule) {
          unchecked.add(r.owner_record_type);
          continue;
        }
        if (!(await rule.exists(tx, r.owner_record_id)))
          withoutOwner.push({
            file_id: r.id,
            owner_ref: { type: r.owner_record_type, id: r.owner_record_id },
            kind: r.kind,
            size: r.size,
            created_at: r.created_at.toISOString(),
          });
      }
      return {
        files_without_owner: cap(withoutOwner),
        files_without_object: cap(rows.filter((r) => !stored.has(r.id)).map((r) => r.id)),
        objects_without_row: cap([...stored].filter((id) => !allIds.has(id)).sort()),
        owner_types_unchecked: [...unchecked].sort(),
        truncated,
      };
    });
  }
}
