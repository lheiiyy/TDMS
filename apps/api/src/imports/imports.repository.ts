import { Injectable } from '@nestjs/common';
import type { importRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

const TS = (c: string): string =>
  `to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export interface BatchRow {
  id: string;
  kind: importRules.ImportKind;
  status: importRules.BatchStatus;
  file_name: string | null;
  file_sha256: string | null;
  row_count: number;
  uploaded_by: string;
  submitted_by: string | null;
  verified_by: string | null;
  reject_reason: string | null;
  backup_id: string | null;
  row_version: number;
  created_at: string;
  updated_at: string;
}

export interface ImportRowRow {
  id: string;
  import_id: string;
  row_no: number;
  raw: Record<string, string>;
  row_status: importRules.RowStatus;
  errors: importRules.RowError[];
  decision: importRules.Decision | null;
  legacy_ref: string | null;
  created_record_type: string | null;
  created_record_id: string | null;
  row_version: number;
}

export interface UserFacts {
  id: string;
  role_code: string;
  status: string;
  execom_officer: boolean;
}

const BATCH_COLUMNS = `id, kind, status, file_name, file_sha256, row_count, uploaded_by, submitted_by, verified_by,
  reject_reason, backup_id, row_version, ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at`;
const ROW_COLUMNS = `id, import_id, row_no, raw, row_status, errors, decision, legacy_ref, created_record_type,
  created_record_id, row_version`;

/** The only SQL of imports (FS-31). Nothing here touches a target table; there is no delete method (ENT-047: Delete X). */
@Injectable()
export class ImportsRepository {
  async getUser(tx: Transaction, id: string): Promise<UserFacts | null> {
    assertTransaction(tx, 'ImportsRepository.getUser');
    const r = await tx.$queryRaw<UserFacts[]>`
      select id, role_code, status, execom_officer from users where id = ${id}`;
    return r[0] ?? null;
  }

  async insertBatch(
    tx: Transaction,
    b: { id: string; kind: importRules.ImportKind; userId: string },
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.insertBatch');
    await tx.$executeRaw`
      insert into import_batches (id, kind, uploaded_by, created_by, updated_by)
      values (${b.id}, ${b.kind}, ${b.userId}, ${b.userId}, ${b.userId})`;
  }

  async getBatch(tx: Transaction, id: string, lock: boolean): Promise<BatchRow | null> {
    assertTransaction(tx, 'ImportsRepository.getBatch');
    const sql = `select ${BATCH_COLUMNS} from import_batches where id = $1${lock ? ' for update' : ''}`;
    const r = await tx.$queryRawUnsafe<BatchRow[]>(sql, id);
    return r[0] ?? null;
  }

  /** Newest first; `userId` limits the list to one uploader (null: every batch). */
  async listBatches(
    tx: Transaction,
    q: {
      userId: string | null;
      /** A FLAG-001 holder also sees every `trainee` batch (and nothing of another kind). */
      traineeToo: boolean;
      limit: number;
      after: { at: string; id: string } | null;
    },
  ): Promise<BatchRow[]> {
    assertTransaction(tx, 'ImportsRepository.listBatches');
    const sql = `select ${BATCH_COLUMNS} from import_batches
      where ($1::text is null or uploaded_by = $1 or ($5::boolean and kind = 'trainee'))
        and ($2::timestamptz is null or (created_at, id) < ($2::timestamptz, $3::text))
      order by created_at desc, id desc limit $4`;
    return tx.$queryRawUnsafe<BatchRow[]>(
      sql,
      q.userId,
      q.after?.at ?? null,
      q.after?.id ?? null,
      q.limit,
      q.traineeToo,
    );
  }

  async setUpload(
    tx: Transaction,
    id: string,
    f: { fileName: string; sha256: string; rowCount: number; userId: string },
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.setUpload');
    await tx.$executeRaw`
      update import_batches set file_name = ${f.fileName}, file_sha256 = ${f.sha256}, row_count = ${f.rowCount},
        row_version = row_version + 1, updated_at = now(), updated_by = ${f.userId}
      where id = ${id}`;
  }

  /** Moves the batch to a status and bumps the version; the optional columns are set only when given. */
  async setStatus(
    tx: Transaction,
    id: string,
    s: {
      status: importRules.BatchStatus;
      userId: string;
      submittedBy?: string;
      verifiedBy?: string;
      rejectReason?: string;
      backupId?: string;
    },
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.setStatus');
    await tx.$executeRaw`
      update import_batches set status = ${s.status},
        submitted_by = coalesce(${s.submittedBy ?? null}, submitted_by),
        verified_by = coalesce(${s.verifiedBy ?? null}, verified_by),
        reject_reason = coalesce(${s.rejectReason ?? null}, reject_reason),
        backup_id = coalesce(${s.backupId ?? null}, backup_id),
        row_version = row_version + 1, updated_at = now(), updated_by = ${s.userId}
      where id = ${id}`;
  }

  /** Touches the batch so its version moves when a row changes (the review screen sees a stale page). */
  async bumpBatch(tx: Transaction, id: string, userId: string): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.bumpBatch');
    await tx.$executeRaw`
      update import_batches set row_version = row_version + 1, updated_at = now(), updated_by = ${userId}
      where id = ${id}`;
  }

  async insertRow(
    tx: Transaction,
    r: { id: string; importId: string; rowNo: number; raw: Record<string, string> },
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.insertRow');
    await tx.$executeRaw`
      insert into import_rows (id, import_id, row_no, raw)
      values (${r.id}, ${r.importId}, ${r.rowNo}, ${JSON.stringify(r.raw)}::jsonb)`;
  }

  /** Bulk insert (one statement per 1,000 rows): the 5,000-row cap must fit one transaction. */
  async insertRows(
    tx: Transaction,
    importId: string,
    rows: { id: string; rowNo: number; raw: Record<string, string> }[],
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.insertRows');
    for (let i = 0; i < rows.length; i += 1000) {
      const part = rows.slice(i, i + 1000);
      await tx.$executeRawUnsafe(
        `insert into import_rows (id, import_id, row_no, raw)
         select t.id, $1, t.row_no, t.raw::jsonb
         from unnest($2::text[], $3::int[], $4::text[]) as t(id, row_no, raw)`,
        importId,
        part.map((r) => r.id),
        part.map((r) => r.rowNo),
        part.map((r) => JSON.stringify(r.raw)),
      );
    }
  }

  /** Bulk result of a check on many rows (one statement per 1,000 rows). `raw` is never replaced here. */
  async updateRowChecks(
    tx: Transaction,
    rows: {
      id: string;
      rowStatus: importRules.RowStatus;
      errors: importRules.RowError[];
      legacyRef: string | null;
    }[],
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.updateRowChecks');
    for (let i = 0; i < rows.length; i += 1000) {
      const part = rows.slice(i, i + 1000);
      await tx.$executeRawUnsafe(
        `update import_rows r set row_status = t.row_status, errors = t.errors::jsonb,
           legacy_ref = t.legacy_ref, row_version = r.row_version + 1, updated_at = now()
         from unnest($1::text[], $2::text[], $3::text[], $4::text[]) as t(id, row_status, errors, legacy_ref)
         where r.id = t.id`,
        part.map((r) => r.id),
        part.map((r) => r.rowStatus),
        part.map((r) => JSON.stringify(r.errors)),
        part.map((r) => r.legacyRef),
      );
    }
  }

  /** Bulk `markCommitted` (one statement per 1,000 rows). */
  async markManyCommitted(
    tx: Transaction,
    rows: {
      id: string;
      rec: { type: string; id: string };
      note?: { field: string; code: string };
    }[],
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.markManyCommitted');
    for (let i = 0; i < rows.length; i += 1000) {
      const part = rows.slice(i, i + 1000);
      await tx.$executeRawUnsafe(
        `update import_rows r set row_status = 'committed', created_record_type = t.rtype,
           created_record_id = t.rid, errors = t.errs::jsonb, row_version = r.row_version + 1, updated_at = now()
         from unnest($1::text[], $2::text[], $3::text[], $4::text[]) as t(id, rtype, rid, errs) where r.id = t.id`,
        part.map((r) => r.id),
        part.map((r) => r.rec.type),
        part.map((r) => r.rec.id),
        part.map((r) => JSON.stringify(r.note ? [r.note] : [])),
      );
    }
  }

  /** Serialises commits of one kind, so two batches with the same `legacy_ref` cannot both create a record. */
  async lockKind(tx: Transaction, kind: string): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.lockKind');
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${'import-commit:' + kind}))`;
  }

  async allRows(tx: Transaction, importId: string): Promise<ImportRowRow[]> {
    assertTransaction(tx, 'ImportsRepository.allRows');
    return tx.$queryRawUnsafe<ImportRowRow[]>(
      `select ${ROW_COLUMNS} from import_rows where import_id = $1 order by row_no`,
      importId,
    );
  }

  async listRows(
    tx: Transaction,
    importId: string,
    q: { status: importRules.RowStatus | null; afterRowNo: number; limit: number },
  ): Promise<ImportRowRow[]> {
    assertTransaction(tx, 'ImportsRepository.listRows');
    return tx.$queryRawUnsafe<ImportRowRow[]>(
      `select ${ROW_COLUMNS} from import_rows
       where import_id = $1 and row_no > $2 and ($3::text is null or row_status = $3)
       order by row_no limit $4`,
      importId,
      q.afterRowNo,
      q.status,
      q.limit,
    );
  }

  async getRow(
    tx: Transaction,
    importId: string,
    rowId: string,
    lock: boolean,
  ): Promise<ImportRowRow | null> {
    assertTransaction(tx, 'ImportsRepository.getRow');
    const r = await tx.$queryRawUnsafe<ImportRowRow[]>(
      `select ${ROW_COLUMNS} from import_rows where import_id = $1 and id = $2${lock ? ' for update' : ''}`,
      importId,
      rowId,
    );
    return r[0] ?? null;
  }

  /** The result of a check (or a decision) on one row. `raw` is replaced only when given. */
  async updateRow(
    tx: Transaction,
    id: string,
    u: {
      raw?: Record<string, string>;
      rowStatus: importRules.RowStatus;
      errors: importRules.RowError[];
      decision: importRules.Decision | null;
      legacyRef: string | null;
    },
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.updateRow');
    await tx.$executeRaw`
      update import_rows set
        raw = coalesce(${u.raw === undefined ? null : JSON.stringify(u.raw)}::jsonb, raw),
        row_status = ${u.rowStatus}, errors = ${JSON.stringify(u.errors)}::jsonb,
        decision = ${u.decision}, legacy_ref = ${u.legacyRef},
        row_version = row_version + 1, updated_at = now()
      where id = ${id}`;
  }

  async markCommitted(
    tx: Transaction,
    id: string,
    rec: { type: string; id: string },
  ): Promise<void> {
    assertTransaction(tx, 'ImportsRepository.markCommitted');
    await tx.$executeRaw`
      update import_rows set row_status = 'committed', created_record_type = ${rec.type},
        created_record_id = ${rec.id}, row_version = row_version + 1, updated_at = now()
      where id = ${id}`;
  }

  /** True when another row of the batch already holds this key (a repeated reference in the file). */
  async keyTaken(
    tx: Transaction,
    importId: string,
    key: string,
    exceptRowId: string,
  ): Promise<boolean> {
    assertTransaction(tx, 'ImportsRepository.keyTaken');
    const r = await tx.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from import_rows
      where import_id = ${importId} and legacy_ref = ${key} and id <> ${exceptRowId}
        and row_status <> 'skipped'`;
    return (r[0]?.n ?? 0) > 0;
  }

  async counts(tx: Transaction, importId: string): Promise<importRules.RowCounts> {
    assertTransaction(tx, 'ImportsRepository.counts');
    const r = await tx.$queryRaw<{ row_status: importRules.RowStatus; n: number }[]>`
      select row_status, count(*)::int as n from import_rows where import_id = ${importId} group by row_status`;
    const out: importRules.RowCounts = {
      pending: 0,
      valid: 0,
      invalid: 0,
      already_imported: 0,
      skipped: 0,
      committed: 0,
    };
    for (const x of r) out[x.row_status] = x.n;
    return out;
  }

  /** The review report's rejected rows: row number and error codes only (never the cell values). */
  async rejectedRows(
    tx: Transaction,
    importId: string,
  ): Promise<{ row_no: number; errors: importRules.RowError[] }[]> {
    assertTransaction(tx, 'ImportsRepository.rejectedRows');
    return tx.$queryRaw<{ row_no: number; errors: importRules.RowError[] }[]>`
      select row_no, errors from import_rows
      where import_id = ${importId} and row_status = 'invalid' order by row_no`;
  }
}
