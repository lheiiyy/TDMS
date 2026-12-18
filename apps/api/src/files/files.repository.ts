import { Injectable } from '@nestjs/common';
import type { Transaction } from '../database/transaction.js';

/** The columns a response may be built from. `drive_file_id` (the private storage key) is never selected. */
export interface FileRow {
  id: string;
  owner_record_type: string;
  owner_record_id: string;
  kind: string;
  mime: string;
  size: number;
  sha256: string | null;
  created_at: Date;
}

export interface NewFileRow {
  id: string;
  storageKey: string;
  ownerType: string;
  ownerId: string;
  kind: string;
  mime: string;
  size: number;
  sha256: string;
  userId: string;
}

/**
 * The `files` table (ENT-005; FS-25). Metadata only: the bytes are in the FileStore. Only active rows are
 * read; a deactivated file answers as missing. Every method needs the caller's transaction.
 */
@Injectable()
export class FilesRepository {
  async insert(tx: Transaction, f: NewFileRow): Promise<void> {
    await tx.$executeRaw`
      insert into files
        (id, drive_file_id, owner_record_type, owner_record_id, kind, mime, size, sha256,
         uploaded_by, created_by, updated_by)
      values (${f.id}, ${f.storageKey}, ${f.ownerType}, ${f.ownerId}, ${f.kind}, ${f.mime},
        ${f.size}, ${f.sha256}, ${f.userId}, ${f.userId}, ${f.userId})`;
  }

  async findActive(tx: Transaction, id: string): Promise<FileRow | null> {
    const rows = await tx.$queryRaw<FileRow[]>`
      select id, owner_record_type, owner_record_id, kind, mime, size::int as size, sha256, created_at
      from files where id = ${id} and is_active`;
    return rows[0] ?? null;
  }

  /** Serialises uploads to one owning record, so two at once cannot both pass the count limit. */
  async lockOwner(tx: Transaction, ownerType: string, ownerId: string): Promise<void> {
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${'files:' + ownerType + ':' + ownerId}, 0))`;
  }

  async countActive(
    tx: Transaction,
    ownerType: string,
    ownerId: string,
    kind: string,
  ): Promise<number> {
    const rows = await tx.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from files
      where owner_record_type = ${ownerType} and owner_record_id = ${ownerId}
        and kind = ${kind} and is_active`;
    return rows[0]!.n;
  }

  /** Every active file, for the read-only orphan scan (id order). */
  async listActive(tx: Transaction): Promise<FileRow[]> {
    return tx.$queryRaw<FileRow[]>`
      select id, owner_record_type, owner_record_id, kind, mime, size::int as size, sha256, created_at
      from files where is_active order by id`;
  }

  /** Every file id, active or not (an object of a deactivated file is not stray). */
  async listIds(tx: Transaction): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string }[]>`select id from files order by id`;
    return rows.map((r) => r.id);
  }
}
