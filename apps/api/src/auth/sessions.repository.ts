import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from '../database/transaction.js';

export type EndedReason = 'sign_out' | 'idle' | 'password_changed' | 'deactivated';

export interface SessionRow {
  session_id: bigint;
  user_id: string;
  last_activity: Date;
  ended_reason: EndedReason | null;
  hr_employee_no: string;
  short_name: string;
  role_code: string;
  must_change_password: boolean;
  user_status: string;
}

/** The only place with SQL on `sessions` (layers). Only the SHA-256 of a token is ever passed in. */
@Injectable()
export class SessionsRepository {
  async create(tx: Transaction, tokenHash: Buffer, userId: string, now: Date): Promise<void> {
    assertTransaction(tx, 'SessionsRepository.create');
    await tx.$executeRaw`
      insert into sessions (token_hash, user_id, created_at, last_activity)
      values (${tokenHash}, ${userId}, ${now}, ${now})`;
  }

  /** The session of a token hash with its user, ended or not; the caller decides what that means. */
  async findByTokenHash(tx: Transaction, tokenHash: Buffer): Promise<SessionRow | null> {
    assertTransaction(tx, 'SessionsRepository.findByTokenHash');
    const rows = await tx.$queryRaw<SessionRow[]>`
      select s.id as session_id, s.user_id, s.last_activity, s.ended_reason,
             u.hr_employee_no, u.short_name, u.role_code, u.must_change_password,
             u.status as user_status
      from sessions s join users u on u.id = s.user_id
      where s.token_hash = ${tokenHash}`;
    return rows[0] ?? null;
  }

  async touch(tx: Transaction, sessionId: bigint, now: Date): Promise<void> {
    assertTransaction(tx, 'SessionsRepository.touch');
    await tx.$executeRaw`
      update sessions set last_activity = ${now} where id = ${sessionId} and ended_at is null`;
  }

  /** Ends one open session; a session that is already ended is left as it was. */
  async end(tx: Transaction, sessionId: bigint, reason: EndedReason, now: Date): Promise<void> {
    assertTransaction(tx, 'SessionsRepository.end');
    await tx.$executeRaw`
      update sessions set ended_at = ${now}, ended_reason = ${reason}
      where id = ${sessionId} and ended_at is null`;
  }

  /** Ends every other open session of a user (password change). */
  async endOthers(
    tx: Transaction,
    userId: string,
    keepSessionId: bigint,
    reason: EndedReason,
    now: Date,
  ): Promise<void> {
    assertTransaction(tx, 'SessionsRepository.endOthers');
    await tx.$executeRaw`
      update sessions set ended_at = ${now}, ended_reason = ${reason}
      where user_id = ${userId} and id <> ${keepSessionId} and ended_at is null`;
  }

  /** FS-17: ends every open session of a user (a completed password reset). Returns how many. */
  async endAllForUser(
    tx: Transaction,
    userId: string,
    reason: EndedReason,
    now: Date,
  ): Promise<number> {
    assertTransaction(tx, 'SessionsRepository.endAllForUser');
    return tx.$executeRaw`
      update sessions set ended_at = ${now}, ended_reason = ${reason}
      where user_id = ${userId} and ended_at is null`;
  }
}
