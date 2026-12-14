import { Injectable } from '@nestjs/common';
import { authRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** A reset row as the completion step reads it, with the database time of the same transaction. */
export interface ResetRow {
  id: string;
  userId: string;
  expiresAt: Date;
  usedAt: Date | null;
  /** The database's now() in this transaction: the one clock of the reset flow. */
  now: Date;
}

/**
 * The only SQL on `password_resets` (FS-17, DATA-MODEL ENT-031; layers). Only the SHA-256 of a token is
 * ever passed in. Times come from the database's now(), so creation, expiry and use share one clock.
 */
@Injectable()
export class PasswordResetsRepository {
  /** A new reset that expires RESET_TOKEN_MINUTES (FX-001) after now(). */
  async create(
    tx: Transaction,
    row: { id: string; userId: string; tokenHash: Buffer },
  ): Promise<void> {
    assertTransaction(tx, 'PasswordResetsRepository.create');
    await tx.$executeRaw`
      insert into password_resets (id, user_id, token_hash, created_at, expires_at)
      values (${row.id}, ${row.userId}, ${row.tokenHash}, now(),
              now() + make_interval(mins => ${authRules.RESET_TOKEN_MINUTES}::integer))`;
  }

  /** The user's requests in the last RESET_USER_WINDOW_MINUTES, used or not (the per-user limit). */
  async countRecent(tx: Transaction, userId: string): Promise<number> {
    assertTransaction(tx, 'PasswordResetsRepository.countRecent');
    const rows = await tx.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from password_resets
      where user_id = ${userId}
        and created_at > now() - make_interval(mins => ${authRules.RESET_USER_WINDOW_MINUTES}::integer)`;
    return rows[0]?.n ?? 0;
  }

  /** Marks every unused reset of the user as used (one live token per user). Returns how many. */
  async endEarlierUnused(tx: Transaction, userId: string): Promise<number> {
    assertTransaction(tx, 'PasswordResetsRepository.endEarlierUnused');
    return tx.$executeRaw`
      update password_resets set used_at = now() where user_id = ${userId} and used_at is null`;
  }

  /** Like endEarlierUnused, but returns the ids that were ended (their queued mails are then dropped). */
  async endEarlierUnusedIds(tx: Transaction, userId: string): Promise<string[]> {
    assertTransaction(tx, 'PasswordResetsRepository.endEarlierUnusedIds');
    const rows = await tx.$queryRaw<{ id: string }[]>`
      update password_resets set used_at = now()
      where user_id = ${userId} and used_at is null returning id`;
    return rows.map((x) => x.id);
  }

  /** True while the reset is unused and unexpired (the mail handler checks this before it sends). */
  async isLive(tx: Transaction, id: string): Promise<boolean> {
    assertTransaction(tx, 'PasswordResetsRepository.isLive');
    const rows = await tx.$queryRaw<{ live: boolean }[]>`
      select (used_at is null and expires_at > now()) as live from password_resets where id = ${id}`;
    return rows[0]?.live === true;
  }

  /** The reset of a token hash, locked until the transaction ends (parallel completions queue here). */
  async lockByTokenHash(tx: Transaction, tokenHash: Buffer): Promise<ResetRow | null> {
    assertTransaction(tx, 'PasswordResetsRepository.lockByTokenHash');
    const rows = await tx.$queryRaw<
      { id: string; user_id: string; expires_at: Date; used_at: Date | null; db_now: Date }[]
    >`
      select id, user_id, expires_at, used_at, now() as db_now from password_resets
      where token_hash = ${tokenHash} for update`;
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      userId: r.user_id,
      expiresAt: r.expires_at,
      usedAt: r.used_at,
      now: r.db_now,
    };
  }

  /**
   * Uses a reset once: only while it is unused and unexpired, in one statement, so two completions can
   * never both win. False when it was already used or has expired.
   */
  async consume(tx: Transaction, id: string): Promise<boolean> {
    assertTransaction(tx, 'PasswordResetsRepository.consume');
    const n = await tx.$executeRaw`
      update password_resets set used_at = now()
      where id = ${id} and used_at is null and expires_at > now()`;
    return n === 1;
  }
}
