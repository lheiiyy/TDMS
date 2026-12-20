import { Injectable } from '@nestjs/common';
import type { approvalRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** One approval_requests row (API-CONTRACT section 8.12: listed fields only), with the requester's role for the rules. */
export interface ApprovalRow {
  id: string;
  kind: approvalRules.Kind;
  subject_type: string;
  subject_id: string;
  requested_by: string;
  requester_role: string;
  status: approvalRules.Status;
  decided_by: string | null;
  decided_at: string | null;
  remark: string | null;
  row_version: number;
  created_at: string;
}

const TS = (c: string): string =>
  `to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const COLUMNS = `a.id, a.kind, a.subject_type, a.subject_id, a.requested_by, u.role_code as requester_role, a.status, a.decided_by, ${TS('a.decided_at')} as decided_at, a.remark, a.row_version, ${TS('a.created_at')} as created_at`;
const FROM = 'approval_requests a join users u on u.id = a.requested_by';

/** What an approver's role may see (`approvalRules.inboxFilter`). */
export interface InboxFilter {
  kinds: readonly string[];
  delegationRequesterRole: string | null;
}

/** The only SQL of the approvals core (FS-19). There is no delete method: a request is never removed (DATA-MODEL: Delete X). */
@Injectable()
export class ApprovalsRepository {
  /** Inserts one pending request; false when the subject already has a pending request of this kind. */
  async insert(
    tx: Transaction,
    row: {
      id: string;
      kind: string;
      subjectType: string;
      subjectId: string;
      requestedBy: string;
      remark: string | null;
    },
  ): Promise<boolean> {
    assertTransaction(tx, 'ApprovalsRepository.insert');
    const n = await tx.$executeRaw`
      insert into approval_requests (id, kind, subject_type, subject_id, requested_by, remark, created_by, updated_by)
      values (${row.id}, ${row.kind}, ${row.subjectType}, ${row.subjectId}, ${row.requestedBy}, ${row.remark}, ${row.requestedBy}, ${row.requestedBy})
      on conflict (kind, subject_type, subject_id) where status = 'pending' do nothing`;
    return n === 1;
  }

  /** The row and its lock; the lock keeps two decisions on the same request apart. */
  async getForUpdate(tx: Transaction, id: string): Promise<ApprovalRow | null> {
    assertTransaction(tx, 'ApprovalsRepository.getForUpdate');
    const r = await tx.$queryRawUnsafe<ApprovalRow[]>(
      `select ${COLUMNS} from ${FROM} where a.id = $1 for update of a`,
      id,
    );
    return r[0] ?? null;
  }

  /** One row if the filter lets this approver see it. */
  async getVisible(tx: Transaction, id: string, f: InboxFilter): Promise<ApprovalRow | null> {
    assertTransaction(tx, 'ApprovalsRepository.getVisible');
    const params: unknown[] = [id];
    const r = await tx.$queryRawUnsafe<ApprovalRow[]>(
      `select ${COLUMNS} from ${FROM} where a.id = $1 and ${visible(f, params)}`,
      ...params,
    );
    return r[0] ?? null;
  }

  /** Decides a pending request with `row_version` plus 1; the new version, or null when it is stale or final. */
  async decide(
    tx: Transaction,
    r: {
      id: string;
      rowVersion: number;
      status: 'approved' | 'rejected' | 'withdrawn';
      decidedBy: string;
      remark: string | null;
    },
  ): Promise<number | null> {
    assertTransaction(tx, 'ApprovalsRepository.decide');
    const rows = await tx.$queryRaw<{ row_version: number }[]>`
      update approval_requests
      set status = ${r.status}, decided_by = ${r.decidedBy}, decided_at = now(), remark = coalesce(${r.remark}, remark),
          updated_at = now(), updated_by = ${r.decidedBy}, row_version = row_version + 1
      where id = ${r.id} and row_version = ${r.rowVersion} and status = 'pending'
      returning row_version`;
    return rows[0]?.row_version ?? null;
  }

  /** Newest first, ordered by (created_at desc, id desc) so a cursor never skips or repeats a row. */
  async page(
    tx: Transaction,
    q: approvalRules.ApprovalListQuery,
    f: InboxFilter,
  ): Promise<ApprovalRow[]> {
    assertTransaction(tx, 'ApprovalsRepository.page');
    const params: unknown[] = [];
    const where: string[] = [visible(f, params)];
    if (q.status !== null) {
      params.push(q.status);
      where.push(`a.status = $${params.length}`);
    }
    if (q.after) {
      params.push(q.after.at, q.after.id);
      where.push(`(a.created_at, a.id) < ($${params.length - 1}::timestamptz, $${params.length})`);
    }
    params.push(q.limit + 1);
    return tx.$queryRawUnsafe<ApprovalRow[]>(
      `select ${COLUMNS} from ${FROM} where ${where.join(' and ')}
       order by a.created_at desc, a.id desc limit $${params.length}`,
      ...params,
    );
  }
}

/** The SQL condition of an inbox filter; adds its values to `params`. No kind and no role gives `false`. */
function visible(f: InboxFilter, params: unknown[]): string {
  const parts: string[] = [];
  if (f.kinds.length > 0) {
    params.push([...f.kinds]);
    parts.push(`a.kind = any($${params.length}::text[])`);
  }
  if (f.delegationRequesterRole !== null) {
    params.push(f.delegationRequesterRole);
    parts.push(`(a.kind = 'DELEGATION' and u.role_code = $${params.length})`);
  }
  return parts.length === 0 ? 'false' : `(${parts.join(' or ')})`;
}
