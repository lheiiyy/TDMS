import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from './transaction.js';

/** One status_history row (DATA-MODEL §3, ENT-118). The id is supplied by the caller (allocation is FS-09). */
export interface StatusChange {
  id: string;
  entity: string;
  recordId: string;
  /** Null for the first status of a record. */
  fromStatus?: string | null;
  toStatus: string;
  /** Business date of the change, yyyy-mm-dd (the caller supplies it; the writer never reads the clock). */
  effectiveDate: string;
  remark?: string | null;
  userId?: string | null;
}

/** One record_history row: the old and new value of one field (DATA-MODEL §3). */
export interface FieldChange {
  id: string;
  entity: string;
  recordId: string;
  field: string;
  oldValue?: unknown;
  newValue?: unknown;
  userId?: string | null;
}

function json(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
}

/**
 * Writes status_history and record_history rows inside the caller's transaction, so the business
 * change and its history commit or roll back together (ARCHITECTURE §8). Append-only: there is no
 * update or delete method, and the database rejects UPDATE, DELETE and TRUNCATE (migration 0002).
 */
@Injectable()
export class HistoryWriter {
  async writeStatus(tx: Transaction, c: StatusChange): Promise<void> {
    assertTransaction(tx, 'HistoryWriter.writeStatus');
    await tx.$executeRaw`
      insert into status_history
        (id, entity, record_id, from_status, to_status, effective_date, remark, user_id)
      values (
        ${c.id}, ${c.entity}, ${c.recordId}, ${c.fromStatus ?? null}, ${c.toStatus},
        ${c.effectiveDate}::date, ${c.remark ?? null}, ${c.userId ?? null}
      )`;
  }

  /** One row per changed field, in the order given. */
  async writeFields(tx: Transaction, changes: readonly FieldChange[]): Promise<void> {
    assertTransaction(tx, 'HistoryWriter.writeFields');
    for (const c of changes) {
      await tx.$executeRaw`
        insert into record_history (id, entity, record_id, field, old_value, new_value, user_id)
        values (
          ${c.id}, ${c.entity}, ${c.recordId}, ${c.field},
          ${json(c.oldValue)}::jsonb, ${json(c.newValue)}::jsonb, ${c.userId ?? null}
        )`;
    }
  }
}
