import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import type { Prisma } from '../generated/client.js';

/**
 * Actions that always need a written reason (PERMISSIONS AR-11, ARCHITECTURE §8, CONFIGURATION A2).
 * Kept minimal on purpose (FS-08 PR 1): only the AR-11 actions that already have an audit event
 * name in WORKFLOWS. The other AR-11 actions (Admin edit/delete/restore, role change, FLAG-001
 * change, password reset, settings and permission changes) join this list in the slice that
 * names their event.
 */
export const SENSITIVE_ACTIONS: ReadonlySet<string> = new Set([
  'MONTH.REOPENED', // month reopen (WORKFLOWS month close)
  'DELEGATION.APPROVED', // delegation approval (WORKFLOWS delegation)
  'EMPLOYEE.DEACTIVATED', // deactivation approval by Admin (WORKFLOWS E-03)
]);

export function isSensitiveAction(action: string): boolean {
  return SENSITIVE_ACTIONS.has(action);
}

/** One audit_log row (DATA-MODEL ENT-117). The id is supplied by the caller (allocation is FS-09). */
export interface AuditEntry {
  id: string;
  action: string;
  entity?: string | null;
  recordId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  userId?: string | null;
  hrEmployeeNo?: string | null;
  reason?: string | null;
}

/** The transaction client handed to the callback of prisma.$transaction(async (tx) => ...). */
export type Transaction = Prisma.TransactionClient;

const REASON_REQUIRED = 'A reason is required for this action.';

function json(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
}

/**
 * Writes audit_log rows inside the caller's transaction, so the business change and its audit row
 * commit or roll back together (ARCHITECTURE §8). Append-only: there is no update or delete method,
 * and the database rejects UPDATE, DELETE and TRUNCATE on audit_log (migration 0001).
 */
@Injectable()
export class AuditWriter {
  async write(tx: Transaction, entry: AuditEntry): Promise<void> {
    if (typeof (tx as { $connect?: unknown }).$connect === 'function') {
      // Only the root client has $connect (Prisma hides it on a transaction client). The root
      // client would commit the audit row on its own, outside the business transaction.
      throw new Error('AuditWriter.write needs the transaction client of prisma.$transaction');
    }
    if (isSensitiveAction(entry.action) && !entry.reason?.trim()) {
      throw errors.validation(
        [{ path: 'reason', code: 'REQUIRED', message: 'Required.' }],
        REASON_REQUIRED,
      );
    }
    await tx.$executeRaw`
      insert into audit_log
        (id, action, entity, record_id, old_value, new_value, user_id, hr_employee_no, reason)
      values (
        ${entry.id}, ${entry.action}, ${entry.entity ?? null}, ${entry.recordId ?? null},
        ${json(entry.oldValue)}::jsonb, ${json(entry.newValue)}::jsonb,
        ${entry.userId ?? null}, ${entry.hrEmployeeNo ?? null}, ${entry.reason ?? null}
      )`;
  }
}
