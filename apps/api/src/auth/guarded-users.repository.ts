import { assertTransaction, type Transaction } from '../database/transaction.js';

export interface GuardedUsers {
  admins: string[];
  execomHolders: string[];
}

/**
 * FS-21: the one lock order for every change that can drop the last active System Admin (RULE-006) or the last
 * active EXECom holder (RULE-010, FLAG-001). The active Admins and holders are locked together in id order, and
 * only then the target user, so a role or status change and a flag change cannot deadlock. Used by
 * `UsersRepository` and `MatrixAdminRepository`; both services lock the target after this call.
 */
export async function lockGuardedUsers(tx: Transaction): Promise<GuardedUsers> {
  assertTransaction(tx, 'lockGuardedUsers');
  const rows = await tx.$queryRaw<{ id: string; is_admin: boolean; execom_officer: boolean }[]>`
    select id, role_code = 'admin' as is_admin, execom_officer from users
    where status = 'active' and (role_code = 'admin' or execom_officer) order by id for update`;
  return {
    admins: rows.filter((r) => r.is_admin).map((r) => r.id),
    execomHolders: rows.filter((r) => r.execom_officer).map((r) => r.id),
  };
}
