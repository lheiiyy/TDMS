import { Injectable, type OnModuleInit } from '@nestjs/common';
import { authRules, errors } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from '../settings/clock.port.js';
import { SettingsService } from '../settings/settings.service.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionsRepository } from './sessions.repository.js';
import { hashToken, newSessionToken } from './tokens.js';
import { UsersRepository, type AuthUserRow } from './users.repository.js';

/** The signed-in caller as the guards and `me` see it (no hash, no counters). */
export interface AuthUser {
  userId: string;
  hrEmployeeNo: string;
  shortName: string;
  roleCode: string;
  mustChangePassword: boolean;
}

export interface SignInResult {
  /** The opaque session token. It goes only into the cookie, never into a body or a log. */
  token: string;
  user: AuthUser;
}

export interface CurrentSession {
  sessionId: bigint;
  user: AuthUser;
}

interface AuthSettings {
  idleMinutes: number;
  maxFailures: number;
  pauseMinutes: number;
}

/**
 * A fixed dummy input for the always-run verify of an unknown or deactivated ID. Its hash is made at
 * start with the production parameters, so the work and the timing class match a real user (plan
 * decision 4). It protects no account and is not a secret.
 */
const DUMMY_INPUT = 'Dummy-input-for-timing-1';

const AUTH_FAILED = 'The Employee ID or password is not correct.';
/** Longest ID that reaches the hasher (slow-hash guard, with the 128-character bound on the secret). */
const MAX_ID_LENGTH = 32;

/**
 * Sign-in, session lookup, sign-out and password change (FS-14 PR 2; PLAN section 4). No HTTP here.
 * Every state change and its audit row use one transaction. A refused attempt that must keep its
 * counter or its audit row commits first and throws after the transaction (a throw inside would roll
 * the counter back).
 */
@Injectable()
export class AuthService implements OnModuleInit {
  private dummyHash = '';

  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
    private readonly hasher: PasswordHasher,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await this.hasher.hash(DUMMY_INPUT);
  }

  /**
   * Unknown ID, wrong secret and deactivated user give the same AUTH_FAILED. A paused existing ID
   * gives AUTH_LOCKED with retry_after (Leo, issue #103, decision 4).
   */
  async signIn(hrEmployeeNo: unknown, secret: unknown): Promise<SignInResult> {
    if (
      typeof hrEmployeeNo !== 'string' ||
      hrEmployeeNo.length === 0 ||
      hrEmployeeNo.length > MAX_ID_LENGTH ||
      typeof secret !== 'string' ||
      secret.length === 0 ||
      [...secret].length > authRules.PASSWORD_MAX_LENGTH
    )
      throw errors.authFailed(AUTH_FAILED);

    const outcome = await this.uow.run(async (tx) => {
      const cfg = await this.readSettings(tx);
      const now = this.clock.now();
      const user = await this.users.lockByEmployeeNo(tx, hrEmployeeNo);
      if (!user || user.status !== 'active') {
        // Always one verify, so the work does not tell these cases apart. No ID is audited (the field
        // could hold a typed secret).
        await this.hasher.verify(this.dummyHash, secret);
        await this.audit.write(tx, {
          id: await this.ids.allocate('AUD', undefined, tx),
          action: 'AUTH.FAILED',
        });
        return { kind: 'failed' as const };
      }
      if (authRules.isPaused(user.cooldown_until, now))
        return {
          kind: 'locked' as const,
          retryAfter: authRules.retryAfterSeconds(user.cooldown_until, now),
        };
      if (!(await this.hasher.verify(user.password_hash, secret))) {
        await this.registerFailure(tx, user, cfg, now);
        return { kind: 'failed' as const };
      }
      const token = newSessionToken();
      await this.users.recordLogin(tx, user.id, now);
      await this.sessions.create(tx, hashToken(token), user.id, now);
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'AUTH.SIGNIN',
        entity: 'users',
        recordId: user.id,
        userId: user.id,
        hrEmployeeNo: user.hr_employee_no,
      });
      return { kind: 'ok' as const, token, user: toAuthUser(user) };
    });

    if (outcome.kind === 'locked') throw errors.authLocked(outcome.retryAfter);
    if (outcome.kind === 'failed') throw errors.authFailed(AUTH_FAILED);
    return { token: outcome.token, user: outcome.user };
  }

  /**
   * The live session of a token. AUTH_REQUIRED for an unknown or ended token, SESSION_EXPIRED when the
   * idle limit (CFG-001) passed (the row is ended with reason idle), and a deactivated user is refused
   * at once (the row is ended with reason deactivated). `last_activity` is written at most once a minute.
   */
  async getSession(token: unknown): Promise<CurrentSession> {
    if (typeof token !== 'string' || token === '' || token.length > 200)
      throw errors.authRequired();
    const hash = hashToken(token);
    const outcome = await this.uow.run(async (tx) => {
      const row = await this.sessions.findByTokenHash(tx, hash);
      if (!row) return { kind: 'none' as const };
      if (row.ended_reason === 'idle') return { kind: 'expired' as const };
      if (row.ended_reason !== null) return { kind: 'none' as const };
      const now = this.clock.now();
      if (row.user_status !== 'active') {
        await this.sessions.end(tx, row.session_id, 'deactivated', now);
        return { kind: 'none' as const };
      }
      const cfg = await this.readSettings(tx);
      if (authRules.isIdleExpired(row.last_activity, now, cfg.idleMinutes)) {
        await this.sessions.end(tx, row.session_id, 'idle', now);
        return { kind: 'expired' as const };
      }
      if (authRules.shouldTouch(row.last_activity, now))
        await this.sessions.touch(tx, row.session_id, now);
      return {
        kind: 'ok' as const,
        session: {
          sessionId: row.session_id,
          user: {
            userId: row.user_id,
            hrEmployeeNo: row.hr_employee_no,
            shortName: row.short_name,
            roleCode: row.role_code,
            mustChangePassword: row.must_change_password,
          },
        },
      };
    });
    if (outcome.kind === 'expired') throw errors.sessionExpired();
    if (outcome.kind === 'none') throw errors.authRequired();
    return outcome.session;
  }

  /** Ends the session of the caller. The same token is refused afterwards. */
  async signOut(session: CurrentSession): Promise<void> {
    await this.uow.run(async (tx) => {
      await this.sessions.end(tx, session.sessionId, 'sign_out', this.clock.now());
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'AUTH.SIGNOUT',
        entity: 'users',
        recordId: session.user.userId,
        userId: session.user.userId,
        hrEmployeeNo: session.user.hrEmployeeNo,
      });
    });
  }

  /**
   * Needs the current secret; a wrong one counts on the same counter as a wrong sign-in. The new one
   * follows FX-002 (CFG-006) and must differ from the current one. Success clears the forced change
   * flag and ends the user's other sessions.
   */
  async changePassword(session: CurrentSession, current: unknown, next: unknown): Promise<void> {
    if (
      typeof current !== 'string' ||
      current.length === 0 ||
      [...current].length > authRules.PASSWORD_MAX_LENGTH
    )
      throw errors.authFailed(AUTH_FAILED);
    // The shape of the new value is checked before any hashing; "same as current" comes later.
    const early = authRules.checkPassword(next, false);
    if (early.length > 0) throw errors.validation(early);
    const replacement = next as string;

    const outcome = await this.uow.run(async (tx) => {
      const cfg = await this.readSettings(tx);
      const now = this.clock.now();
      const user = await this.users.lockById(tx, session.user.userId);
      if (!user || user.status !== 'active') return { kind: 'failed' as const };
      if (authRules.isPaused(user.cooldown_until, now))
        return {
          kind: 'locked' as const,
          retryAfter: authRules.retryAfterSeconds(user.cooldown_until, now),
        };
      if (!(await this.hasher.verify(user.password_hash, current))) {
        await this.registerFailure(tx, user, cfg, now);
        return { kind: 'failed' as const };
      }
      const same = await this.hasher.verify(user.password_hash, replacement);
      const problems = authRules.checkPassword(replacement, same);
      if (problems.length > 0) return { kind: 'invalid' as const, problems };
      await this.users.setPassword(tx, user.id, await this.hasher.hash(replacement), now);
      await this.sessions.endOthers(tx, user.id, session.sessionId, 'password_changed', now);
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'AUTH.PASSWORD_CHANGED',
        entity: 'users',
        recordId: user.id,
        userId: user.id,
        hrEmployeeNo: user.hr_employee_no,
      });
      return { kind: 'ok' as const };
    });
    if (outcome.kind === 'locked') throw errors.authLocked(outcome.retryAfter);
    if (outcome.kind === 'failed') throw errors.authFailed(AUTH_FAILED);
    if (outcome.kind === 'invalid') throw errors.validation(outcome.problems);
  }

  /** One more wrong attempt for an active user, with its audit row (AUTH.FAILED or AUTH.LOCKED). */
  private async registerFailure(
    tx: Transaction,
    user: AuthUserRow,
    cfg: AuthSettings,
    now: Date,
  ): Promise<void> {
    const result = authRules.failedAttempt(
      user.failed_attempts,
      cfg.maxFailures,
      cfg.pauseMinutes,
      now,
    );
    await this.users.setThrottle(tx, user.id, result.failedAttempts, result.cooldownUntil);
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action: result.locked ? 'AUTH.LOCKED' : 'AUTH.FAILED',
      entity: 'users',
      recordId: user.id,
      userId: user.id,
      hrEmployeeNo: user.hr_employee_no,
    });
  }

  /** CFG-001 to CFG-003 from `settings`; a missing row gives CONFIG_MISSING (fail closed, no default). */
  private async readSettings(tx: Transaction): Promise<AuthSettings> {
    const today = this.clock.today();
    const get = async (key: string): Promise<number> => {
      const row = await this.settings.effectiveInTx(tx, key, today);
      if (!row) throw errors.configMissing(`No approved value for setting ${key}.`);
      return Number(row.value);
    };
    return {
      idleMinutes: await get('CFG-001'),
      maxFailures: await get('CFG-002'),
      pauseMinutes: await get('CFG-003'),
    };
  }
}

function toAuthUser(user: AuthUserRow): AuthUser {
  return {
    userId: user.id,
    hrEmployeeNo: user.hr_employee_no,
    shortName: user.short_name,
    roleCode: user.role_code,
    mustChangePassword: user.must_change_password,
  };
}
