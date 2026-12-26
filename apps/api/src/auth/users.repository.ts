import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { lockGuardedUsers as lockGuarded, type GuardedUsers } from './guarded-users.repository.js';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** The columns the auth service needs; password_hash never leaves the auth module. */
export interface AuthUserRow {
  id: string;
  hr_employee_no: string;
  short_name: string;
  role_code: string;
  password_hash: string;
  must_change_password: boolean;
  failed_attempts: number;
  cooldown_until: Date | null;
  status: string;
  /** FS-17: the reset request needs to know whether the user can receive a link. */
  email: string | null;
}

/** FS-21: the columns of the user administration view (no hash, e-mail or throttle counter). */
export interface AdminUserRow {
  id: string;
  hr_employee_no: string;
  short_name: string;
  role_code: string;
  status: 'active' | 'deactivated';
  must_change_password: boolean;
  row_version: number;
}

const COLUMNS = `id, hr_employee_no, short_name, role_code, password_hash, must_change_password,
  failed_attempts, cooldown_until, status, email`;

/** Maps a unique violation on a user key to VALIDATION `DUPLICATE`; anything else is rethrown as it is. */
function duplicateUser(e: unknown): unknown {
  const text = `${String((e as { message?: unknown })?.message)} ${JSON.stringify((e as { meta?: unknown })?.meta ?? null)}`;
  const field = text.includes('users_hr_employee_no_unique')
    ? 'hr_employee_no'
    : text.includes('users_short_name_active_unique')
      ? 'short_name'
      : text.includes('users_email_active_unique')
        ? 'email'
        : null;
  return field
    ? errors.validation([{ path: field, code: 'DUPLICATE', message: 'Already in use.' }])
    : e;
}

/** The only place with SQL on `users` for authentication and user administration writes (layers). */
@Injectable()
export class UsersRepository {
  /** Locks the row so concurrent wrong passwords all count (plan decision 4). */
  async lockByEmployeeNo(tx: Transaction, hrEmployeeNo: string): Promise<AuthUserRow | null> {
    assertTransaction(tx, 'UsersRepository.lockByEmployeeNo');
    const rows = await tx.$queryRawUnsafe<AuthUserRow[]>(
      `select ${COLUMNS} from users where hr_employee_no = $1 for update`,
      hrEmployeeNo,
    );
    return rows[0] ?? null;
  }

  async lockById(tx: Transaction, id: string): Promise<AuthUserRow | null> {
    assertTransaction(tx, 'UsersRepository.lockById');
    const rows = await tx.$queryRawUnsafe<AuthUserRow[]>(
      `select ${COLUMNS} from users where id = $1 for update`,
      id,
    );
    return rows[0] ?? null;
  }

  /**
   * FS-17: the active user with this email, compared without regard to case (the caller passes it in
   * lower case), locked like the employee-number lookup. Null when none, or when more than one active
   * user matches (the unique index is case sensitive), so a reset is never sent to the wrong account.
   */
  async findActiveByEmail(tx: Transaction, email: string): Promise<AuthUserRow | null> {
    assertTransaction(tx, 'UsersRepository.findActiveByEmail');
    const rows = await tx.$queryRawUnsafe<AuthUserRow[]>(
      `select ${COLUMNS} from users
       where status = 'active' and email is not null and lower(email) = $1
       limit 2 for update`,
      email,
    );
    return rows.length === 1 ? rows[0]! : null;
  }

  /** FS-17: the address and status of a user at send time (the mail job copies neither). */
  async findMailRecipient(
    tx: Transaction,
    id: string,
  ): Promise<{ email: string | null; status: string } | null> {
    assertTransaction(tx, 'UsersRepository.findMailRecipient');
    const rows = await tx.$queryRaw<{ email: string | null; status: string }[]>`
      select email, status from users where id = ${id}`;
    return rows[0] ?? null;
  }

  async setThrottle(
    tx: Transaction,
    id: string,
    failedAttempts: number,
    cooldownUntil: Date | null,
  ): Promise<void> {
    assertTransaction(tx, 'UsersRepository.setThrottle');
    await tx.$executeRaw`
      update users set failed_attempts = ${failedAttempts}, cooldown_until = ${cooldownUntil}
      where id = ${id}`;
  }

  /** A successful sign-in: clears the counter and the pause, stamps the time. */
  async recordLogin(tx: Transaction, id: string, now: Date): Promise<void> {
    assertTransaction(tx, 'UsersRepository.recordLogin');
    await tx.$executeRaw`
      update users set failed_attempts = 0, cooldown_until = null, last_login_at = ${now}
      where id = ${id}`;
  }

  /** New password hash: clears the forced-change flag and the counter, and bumps the row version. */
  async setPassword(tx: Transaction, id: string, passwordHash: string, now: Date): Promise<void> {
    assertTransaction(tx, 'UsersRepository.setPassword');
    await tx.$executeRaw`
      update users set password_hash = ${passwordHash}, must_change_password = false,
        failed_attempts = 0, cooldown_until = null, updated_at = ${now}, updated_by = ${id},
        row_version = row_version + 1
      where id = ${id}`;
  }

  /**
   * Locks the whole table against concurrent writes and counts the rows (FS-14 PR 4, the bootstrap).
   * Two bootstrap runs at once cannot both see an empty table.
   */
  async lockAndCount(tx: Transaction): Promise<number> {
    assertTransaction(tx, 'UsersRepository.lockAndCount');
    await tx.$executeRawUnsafe('lock table users in exclusive mode');
    const rows = await tx.$queryRaw<{ n: number }[]>`select count(*)::int as n from users`;
    return rows[0]?.n ?? 0;
  }

  /** The first Admin: forced password change on, no creator (there is no user yet). */
  async insertBootstrapAdmin(
    tx: Transaction,
    row: { id: string; hrEmployeeNo: string; shortName: string; passwordHash: string },
  ): Promise<void> {
    assertTransaction(tx, 'UsersRepository.insertBootstrapAdmin');
    await tx.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash, must_change_password)
      values (${row.id}, ${row.hrEmployeeNo}, ${row.shortName}, 'admin', ${row.passwordHash}, true)`;
  }

  // ---- FS-21: user administration (PERM-110, PERM-115). The password hash is only ever written, never read here.

  /** A user for administration, locked; no hash, e-mail or throttle data. */
  async lockAdminView(tx: Transaction, id: string): Promise<AdminUserRow | null> {
    assertTransaction(tx, 'UsersRepository.lockAdminView');
    const rows = await tx.$queryRaw<AdminUserRow[]>`
      select id, hr_employee_no, short_name, role_code, status, must_change_password, row_version
      from users where id = ${id} for update`;
    return rows[0] ?? null;
  }

  /** Locks the active Admins and EXECom holders in the one shared order (see `lockGuardedUsers`). */
  async lockGuardedUsers(tx: Transaction): Promise<GuardedUsers> {
    return lockGuarded(tx);
  }

  /** Which of the two unique keys of a new user is taken (the short name only among active users). */
  async findTaken(
    tx: Transaction,
    hrEmployeeNo: string,
    shortName: string,
  ): Promise<{ employeeNo: boolean; shortName: boolean }> {
    assertTransaction(tx, 'UsersRepository.findTaken');
    const rows = await tx.$queryRaw<{ employee_no: boolean; short_name: boolean }[]>`
      select exists (select 1 from users where hr_employee_no = ${hrEmployeeNo}) as employee_no,
             exists (select 1 from users where short_name = ${shortName} and status = 'active') as short_name`;
    return { employeeNo: rows[0]?.employee_no ?? false, shortName: rows[0]?.short_name ?? false };
  }

  /** Which active-only unique keys of a deactivated user another active user holds now (reactivation). */
  async findTakenForReactivation(
    tx: Transaction,
    id: string,
  ): Promise<{ shortName: boolean; email: boolean }> {
    assertTransaction(tx, 'UsersRepository.findTakenForReactivation');
    const rows = await tx.$queryRaw<{ short_name: boolean; email: boolean }[]>`
      select exists (select 1 from users o where o.id <> u.id and o.status = 'active'
                       and o.short_name = u.short_name) as short_name,
             exists (select 1 from users o where o.id <> u.id and o.status = 'active'
                       and o.email = u.email) as email
      from users u where u.id = ${id}`;
    return { shortName: rows[0]?.short_name ?? false, email: rows[0]?.email ?? false };
  }

  /** A new user with a forced password change; returns the stored view (row_version 1). */
  async insertUser(
    tx: Transaction,
    row: {
      id: string;
      hrEmployeeNo: string;
      shortName: string;
      roleCode: string;
      passwordHash: string;
      createdBy: string;
    },
  ): Promise<AdminUserRow> {
    assertTransaction(tx, 'UsersRepository.insertUser');
    try {
      const rows = await tx.$queryRaw<AdminUserRow[]>`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash, must_change_password,
                         created_by, updated_by)
      values (${row.id}, ${row.hrEmployeeNo}, ${row.shortName}, ${row.roleCode}, ${row.passwordHash}, true,
              ${row.createdBy}, ${row.createdBy})
      returning id, hr_employee_no, short_name, role_code, status, must_change_password, row_version`;
      return rows[0]!;
    } catch (e) {
      throw duplicateUser(e);
    }
  }

  /** Sets the role when the row version still matches; returns the new version, or null when stale. */
  async setRole(
    tx: Transaction,
    id: string,
    roleCode: string,
    rowVersion: number,
    actorId: string,
  ): Promise<number | null> {
    assertTransaction(tx, 'UsersRepository.setRole');
    const rows = await tx.$queryRaw<{ row_version: number }[]>`
      update users set role_code = ${roleCode}, row_version = row_version + 1, updated_at = now(),
        updated_by = ${actorId}
      where id = ${id} and row_version = ${rowVersion}
      returning row_version`;
    return rows[0]?.row_version ?? null;
  }

  /** Sets the status when the row version still matches; returns the new version, or null when stale. */
  async setStatus(
    tx: Transaction,
    id: string,
    status: 'active' | 'deactivated',
    rowVersion: number,
    actorId: string,
  ): Promise<number | null> {
    assertTransaction(tx, 'UsersRepository.setStatus');
    try {
      const rows = await tx.$queryRaw<{ row_version: number }[]>`
        update users set status = ${status}, row_version = row_version + 1, updated_at = now(),
          updated_by = ${actorId}
        where id = ${id} and row_version = ${rowVersion}
        returning row_version`;
      return rows[0]?.row_version ?? null;
    } catch (e) {
      throw duplicateUser(e);
    }
  }

  /** The id of the user linked to a person (any status), or null (FS-35 merge rule). */
  async userOfPerson(tx: Transaction, personId: string): Promise<string | null> {
    assertTransaction(tx, 'UsersRepository.userOfPerson');
    const rows = await tx.$queryRaw<{ id: string }[]>`
      select id from users where person_id = ${personId} for update`;
    return rows[0]?.id ?? null;
  }

  /** Re-points the person link of a user and bumps the row version (FS-35 merge rule). */
  async setPersonId(tx: Transaction, id: string, personId: string, actorId: string): Promise<void> {
    assertTransaction(tx, 'UsersRepository.setPersonId');
    await tx.$executeRaw`
      update users set person_id = ${personId}, row_version = row_version + 1, updated_at = now(),
        updated_by = ${actorId}
      where id = ${id}`;
  }
}
