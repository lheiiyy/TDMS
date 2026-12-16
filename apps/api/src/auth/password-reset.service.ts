import { Injectable } from '@nestjs/common';
import { authRules, errors } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { JobsRepository } from '../jobs/jobs.repository.js';
import { MAIL_SEND_JOB, type PasswordResetMailPayload } from '../mail/mail-job.js';
import { Clock } from '../settings/clock.port.js';
import { PasswordHasher } from './password-hasher.js';
import { PasswordResetsRepository } from './password-resets.repository.js';
import { SessionsRepository } from './sessions.repository.js';
import { hashToken, newSessionToken } from './tokens.js';
import { UsersRepository, type AuthUserRow } from './users.repository.js';

/** The one error for every bad token: unknown, used, expired or malformed (no difference shown). */
const INVALID_TOKEN = 'The reset link is not valid or has expired.';
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** A user id that never exists, for the dummy count of an unknown identifier (same work). */
const NO_USER = 'USR-0000';

function invalidToken(): errors.AppError {
  return errors.validation(
    [{ path: 'token', code: 'INVALID_OR_EXPIRED', message: INVALID_TOKEN }],
    INVALID_TOKEN,
  );
}

/** The FX-002 problems, named after the request field `new_password`. */
function passwordProblems(problems: { path: string; code: string; message: string }[]) {
  return problems.map((p) => ({ ...p, path: 'new_password' }));
}

/**
 * Password reset (FS-17; API-CONTRACT section 5, auth.requestReset and auth.completeReset; FX-001,
 * FX-002, RULE-005). No HTTP here. Each call is one transaction: the reset row, the mail.send job and
 * the audit row commit or roll back together, and so do the new password, the used stamp, the ended
 * sessions and the audit row. A request never tells whether the identifier exists.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly resets: PasswordResetsRepository,
    private readonly sessions: SessionsRepository,
    private readonly jobs: JobsRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  /**
   * auth.requestReset. Lock order (shared with completeReset): the user row first, then the reset rows.
   * Always resolves with nothing for a well-formed call: a known, active user with an
   * email gets a new single-use token (earlier unused ones end), a queued mail and AUTH.RESET_REQUESTED;
   * an unknown, invalid, deactivated or address-less identifier, and a 4th request in an hour
   * (RESET_USER_LIMIT), do the same amount of work and write nothing. No unverified identifier is stored.
   */
  async requestReset(identifier: unknown): Promise<void> {
    const id = authRules.classifyIdentifier(identifier);
    await this.uow.run(async (tx) => {
      const user = await this.findUser(tx, id);
      const token = newSessionToken();
      const tokenHash = hashToken(token);
      if (!user || user.status !== 'active' || !user.email) {
        await this.resets.countRecent(tx, NO_USER);
        return;
      }
      if (!authRules.userResetAllowed(await this.resets.countRecent(tx, user.id))) return;
      for (const earlier of await this.resets.endEarlierUnusedIds(tx, user.id))
        await this.jobs.dropPending(tx, MAIL_SEND_JOB, `reset:${earlier}`);
      const resetId = await this.ids.allocate('RST', undefined, tx);
      await this.resets.create(tx, { id: resetId, userId: user.id, tokenHash });
      const payload: PasswordResetMailPayload = {
        template: 'PASSWORD_RESET',
        user_id: user.id,
        record_id: resetId,
        token,
      };
      await this.jobs.enqueue({ type: MAIL_SEND_JOB, dedupeKey: `reset:${resetId}`, payload }, tx);
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'AUTH.RESET_REQUESTED',
        entity: 'password_resets',
        recordId: resetId,
        userId: user.id,
        hrEmployeeNo: user.hr_employee_no,
      });
    });
  }

  /**
   * auth.completeReset. The token must be known, unused and unexpired (one VALIDATION error on `token`
   * otherwise, the same for every cause); the new password follows FX-002 and differs from the current
   * one (the token then stays usable). Success stores the new hash, clears the forced change, the counter
   * and the pause, uses the token, ends every session of the user and writes AUTH.RESET_COMPLETED. It
   * does not sign the person in.
   */
  async completeReset(token: unknown, newPassword: unknown): Promise<void> {
    // Order: the token is judged first (shape, then known/unused/unexpired, then the user), and only then
    // the password rule, so a caller without a valid token cannot probe the password rule.
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) throw invalidToken();
    const replacement = typeof newPassword === 'string' ? newPassword : '';
    const tokenHash = hashToken(token);

    const outcome = await this.uow.run(async (tx) => {
      // Lock order, the same as requestReset: the user row first, then the reset rows. The unlocked read
      // only learns the user id; the locked read below re-validates the row.
      const found = await this.resets.findByTokenHash(tx, tokenHash);
      if (!found) return { kind: 'invalid' as const };
      const user = await this.users.lockById(tx, found.userId);
      if (!user || user.status !== 'active') return { kind: 'invalid' as const };
      const row = await this.resets.lockByTokenHash(tx, tokenHash);
      if (!row || row.userId !== user.id || authRules.resetTokenState(row, row.now) !== 'valid')
        return { kind: 'invalid' as const };
      const same =
        typeof newPassword === 'string' &&
        (await this.hasher.verify(user.password_hash, replacement));
      const problems = authRules.checkPassword(newPassword, same);
      if (problems.length > 0) return { kind: 'weak' as const, problems };
      if (!(await this.resets.consume(tx, row.id))) return { kind: 'invalid' as const };
      await this.jobs.dropPending(tx, MAIL_SEND_JOB, `reset:${row.id}`);
      const now = this.clock.now();
      await this.users.setPassword(tx, user.id, await this.hasher.hash(replacement), now);
      await this.sessions.endAllForUser(tx, user.id, 'password_changed', now);
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'AUTH.RESET_COMPLETED',
        entity: 'password_resets',
        recordId: row.id,
        userId: user.id,
        hrEmployeeNo: user.hr_employee_no,
      });
      return { kind: 'ok' as const };
    });
    if (outcome.kind === 'invalid') throw invalidToken();
    if (outcome.kind === 'weak') throw errors.validation(passwordProblems(outcome.problems));
  }

  /** The active user an identifier names, locked; null for an invalid or unknown one. */
  private async findUser(
    tx: Transaction,
    id: ReturnType<typeof authRules.classifyIdentifier>,
  ): Promise<AuthUserRow | null> {
    if (id.kind === 'employee_no') return this.users.lockByEmployeeNo(tx, id.value);
    if (id.kind === 'email') return this.users.findActiveByEmail(tx, id.value);
    // Invalid: the same lookup work as a real identifier, for a value that cannot match.
    return this.users.lockByEmployeeNo(tx, '');
  }
}
