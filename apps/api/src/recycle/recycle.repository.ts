import { Injectable } from '@nestjs/common';
import type { recycleRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** One recycle_bin row (API-CONTRACT section 1.5: listed fields only). */
export interface BinRow {
  id: string;
  table_name: string;
  record_id: string;
  reason: string;
  deleted_by: string;
  deleted_at: string;
  restored_by: string | null;
  restored_at: string | null;
}
export interface BinRowWithSnapshot extends BinRow {
  snapshot: Record<string, unknown>;
}

const TS = (c: string): string =>
  `to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const COLUMNS = `id, table_name, record_id, reason, deleted_by, ${TS('deleted_at')} as deleted_at, restored_by, ${TS('restored_at')} as restored_at`;

/**
 * The only SQL of the Recycle bin (FS-24). There is no delete method: a bin row is never removed (purge is
 * deferred, CD-25); restoring only sets the two restored columns.
 */
@Injectable()
export class RecycleRepository {
  async insert(
    tx: Transaction,
    row: {
      id: string;
      tableName: string;
      recordId: string;
      snapshotJson: string;
      reason: string;
      deletedBy: string;
    },
  ): Promise<void> {
    assertTransaction(tx, 'RecycleRepository.insert');
    await tx.$executeRaw`
      insert into recycle_bin (id, table_name, record_id, snapshot, reason, deleted_by)
      values (${row.id}, ${row.tableName}, ${row.recordId}, ${row.snapshotJson}::jsonb, ${row.reason}, ${row.deletedBy})`;
  }

  /** The bin row, locked for the restore. */
  async getForUpdate(tx: Transaction, id: string): Promise<BinRowWithSnapshot | null> {
    assertTransaction(tx, 'RecycleRepository.getForUpdate');
    const r = await tx.$queryRawUnsafe<BinRowWithSnapshot[]>(
      `select ${COLUMNS}, snapshot from recycle_bin where id = $1 for update`,
      id,
    );
    return r[0] ?? null;
  }

  async get(tx: Transaction, id: string): Promise<BinRowWithSnapshot | null> {
    assertTransaction(tx, 'RecycleRepository.get');
    const r = await tx.$queryRawUnsafe<BinRowWithSnapshot[]>(
      `select ${COLUMNS}, snapshot from recycle_bin where id = $1`,
      id,
    );
    return r[0] ?? null;
  }

  /** Marks the row restored; false when it was already restored. */
  async markRestored(tx: Transaction, id: string, userId: string): Promise<boolean> {
    assertTransaction(tx, 'RecycleRepository.markRestored');
    const n = await tx.$executeRaw`
      update recycle_bin set restored_by = ${userId}, restored_at = now()
      where id = ${id} and restored_at is null`;
    return n === 1;
  }

  /** Newest first, ordered by (deleted_at desc, id desc) so a cursor never skips or repeats a row. */
  async page(tx: Transaction, q: recycleRules.RecycleListQuery): Promise<BinRow[]> {
    assertTransaction(tx, 'RecycleRepository.page');
    const params: unknown[] = [];
    let where = '';
    if (q.after) {
      params.push(q.after.at, q.after.id);
      where = `where (deleted_at, id) < ($1::timestamptz, $2)`;
    }
    params.push(q.limit + 1);
    return tx.$queryRawUnsafe<BinRow[]>(
      `select ${COLUMNS} from recycle_bin ${where}
       order by deleted_at desc, id desc limit $${params.length}`,
      ...params,
    );
  }
}
