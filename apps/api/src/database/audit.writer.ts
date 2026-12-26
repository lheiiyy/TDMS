import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { assertTransaction, type Transaction } from './transaction.js';

export type { Transaction };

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
  'ADMIN.EDITED', // Admin correction of a record (API-CONTRACT 8.15 admin.edit; FS-23)
  'ADMIN.DELETED', // Admin delete to the Recycle bin (admin.delete; D021; FS-24)
  'ADMIN.RESTORED', // Admin restore from the Recycle bin (admin.restore; D021; FS-24)
  'USER.ROLE_CHANGED', // Admin changes a role (users.update; PERM-110; FS-21)
  'USER.DEACTIVATED', // Admin deactivates a user (users.deactivate; PERM-115; WF-012; FS-21)
  'USER.REACTIVATED', // Admin reactivates a user (users.reactivate; PERM-110; FS-21)
  'EMPLOYEE.REACTIVATED', // Admin reactivates an employee (employees.reactivate; PERM-114; FS-35)
  'PERSON.DEACTIVATED', // Admin deactivates a person (persons.deactivate; PERM-114; FS-34)
  'PERSON.REACTIVATED', // Admin reactivates a person (persons.reactivate; PERM-114; FS-34)
  'PERSON.MERGED', // Admin merges two persons after a confirm step (persons.merge; PERM-114; FS-34)
  'IMPORT.REJECTED', // an import decider rejects a batch (import.reject; WF-009; FS-31)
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
    assertTransaction(tx, 'AuditWriter.write');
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
