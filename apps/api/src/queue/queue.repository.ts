import { Injectable } from '@nestjs/common';
import type { queueRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** One reassignment_queue row (API-CONTRACT section 1.5: listed fields only). */
export interface QueueRow {
  id: string;
  source_type: string;
  source_id: string;
  previous_owner: string;
  reason: string;
  status: queueRules.QueueStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution: string | null;
  new_assignee: string | null;
  remark: string | null;
  row_version: number;
  created_at: string;
}

const TS = (c: string): string =>
  `to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const COLUMNS = `id, source_type, source_id, previous_owner, reason, status, resolved_by, ${TS('resolved_at')} as resolved_at, resolution, new_assignee, remark, row_version, ${TS('created_at')} as created_at`;

/** The only SQL of the queue (FS-24). There is no delete method: a queue row is never removed. */
@Injectable()
export class QueueRepository {
  /** Inserts one Queued item; false when the source record already has an open item. */
  async insert(
    tx: Transaction,
    row: {
      id: string;
      sourceType: string;
      sourceId: string;
      previousOwner: string;
      reason: string;
      createdBy?: string | null;
    },
  ): Promise<boolean> {
    assertTransaction(tx, 'QueueRepository.insert');
    const n = await tx.$executeRaw`
      insert into reassignment_queue (id, source_type, source_id, previous_owner, reason, created_by, updated_by)
      values (${row.id}, ${row.sourceType}, ${row.sourceId}, ${row.previousOwner}, ${row.reason}, ${row.createdBy ?? null}, ${row.createdBy ?? null})
      on conflict (source_type, source_id) where status = 'Queued' do nothing`;
    return n === 1;
  }

  async openExists(tx: Transaction, sourceType: string, sourceId: string): Promise<boolean> {
    assertTransaction(tx, 'QueueRepository.openExists');
    const r = await tx.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from reassignment_queue
      where source_type = ${sourceType} and source_id = ${sourceId} and status = 'Queued'`;
    return r[0]!.n > 0;
  }

  async getForUpdate(tx: Transaction, id: string): Promise<QueueRow | null> {
    assertTransaction(tx, 'QueueRepository.getForUpdate');
    const r = await tx.$queryRawUnsafe<QueueRow[]>(
      `select ${COLUMNS} from reassignment_queue where id = $1 for update`,
      id,
    );
    return r[0] ?? null;
  }

  /** Resolves a Queued item with `row_version` plus 1; the new version, or null when it is stale. */
  async resolve(
    tx: Transaction,
    r: {
      id: string;
      rowVersion: number;
      status: 'Reassigned' | 'Closed';
      resolution: string;
      resolvedBy: string;
      newAssignee: string | null;
      remark: string | null;
    },
  ): Promise<number | null> {
    assertTransaction(tx, 'QueueRepository.resolve');
    const rows = await tx.$queryRaw<{ row_version: number }[]>`
      update reassignment_queue
      set status = ${r.status}, resolution = ${r.resolution}, resolved_by = ${r.resolvedBy},
          resolved_at = now(), new_assignee = ${r.newAssignee}, remark = ${r.remark},
          updated_at = now(), updated_by = ${r.resolvedBy}, row_version = row_version + 1
      where id = ${r.id} and row_version = ${r.rowVersion} and status = 'Queued'
      returning row_version`;
    return rows[0]?.row_version ?? null;
  }

  /** Is this an active user (a person who can take over an item)? */
  async isActiveUser(tx: Transaction, userId: string): Promise<boolean> {
    assertTransaction(tx, 'QueueRepository.isActiveUser');
    const r = await tx.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from users where id = ${userId} and status = 'active'`;
    return r[0]!.n > 0;
  }

  /** Newest first, ordered by (created_at desc, id desc) so a cursor never skips or repeats a row. */
  async page(tx: Transaction, q: queueRules.QueueListQuery): Promise<QueueRow[]> {
    assertTransaction(tx, 'QueueRepository.page');
    const params: unknown[] = [];
    const where: string[] = [];
    if (q.status !== null) {
      params.push(q.status);
      where.push(`status = $${params.length}`);
    }
    if (q.after) {
      params.push(q.after.at, q.after.id);
      where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length})`);
    }
    params.push(q.limit + 1);
    return tx.$queryRawUnsafe<QueueRow[]>(
      `select ${COLUMNS} from reassignment_queue ${where.length ? 'where ' + where.join(' and ') : ''}
       order by created_at desc, id desc limit $${params.length}`,
      ...params,
    );
  }
}
