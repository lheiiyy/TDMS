import { Injectable } from '@nestjs/common';
import type { adminEditRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** One audit_log row as the viewer returns it (API-CONTRACT section 1.5: listed fields only, no star). */
export interface AuditRow {
  id: string;
  action: string;
  entity: string | null;
  record_id: string | null;
  old_value: unknown;
  new_value: unknown;
  user_id: string | null;
  hr_employee_no: string | null;
  reason: string | null;
  /** UTC text with microseconds; also the time part of the paging cursor. */
  created_at: string;
}

const TS = `to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const COLUMNS = `id, action, entity, record_id, old_value, new_value, user_id, hr_employee_no, reason, ${TS} as created_at`;

/**
 * Read-only access to audit_log for the viewer (FS-23). The only SQL of the viewer. The table is
 * append-only (migration 0001); this class has no write method. Newest first, ordered by
 * (created_at desc, id desc) so a cursor never skips or repeats a row.
 */
@Injectable()
export class AuditRepository {
  /** At most `limit` rows after the cursor that match the filters. Every value is a bound parameter. */
  async page(
    tx: Transaction,
    q: adminEditRules.AuditListQuery,
    limit: number,
  ): Promise<AuditRow[]> {
    assertTransaction(tx, 'AuditRepository.page');
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: (n: number) => string, value: unknown): void => {
      params.push(value);
      where.push(sql(params.length));
    };
    const f = q.filters;
    if (f.userId !== undefined) add((n) => `user_id = $${n}`, f.userId);
    if (f.entity !== undefined) add((n) => `entity = $${n}`, f.entity);
    if (f.recordId !== undefined) add((n) => `record_id = $${n}`, f.recordId);
    if (f.action !== undefined) add((n) => `action = $${n}`, f.action);
    if (f.from !== undefined) add((n) => `created_at >= $${n}::timestamptz`, f.from);
    if (f.to !== undefined) add((n) => `created_at <= $${n}::timestamptz`, f.to);
    if (q.after) {
      params.push(q.after.at, q.after.id);
      where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length})`);
    }
    params.push(limit);
    const sql =
      `select ${COLUMNS} from audit_log` +
      (where.length ? ` where ${where.join(' and ')}` : '') +
      ` order by created_at desc, id desc limit $${params.length}`;
    return tx.$queryRawUnsafe<AuditRow[]>(sql, ...params);
  }
}
