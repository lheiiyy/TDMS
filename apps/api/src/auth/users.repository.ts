import { Injectable } from '@nestjs/common';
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

const COLUMNS = `id, hr_employee_no, short_name, role_code, password_hash, must_change_password,
  failed_attempts, cooldown_until, status, email`;

/** The only place with SQL on `users` for authentication (layers). */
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
}
