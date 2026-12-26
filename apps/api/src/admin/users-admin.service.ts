import { Injectable } from '@nestjs/common';
import { errors, matrixAdminRules, userAdminRules as rules } from '@tdms/shared';
import { PasswordHasher } from '../auth/password-hasher.js';
import { SessionsRepository } from '../auth/sessions.repository.js';
import { generateTemporaryPassword } from '../auth/temporary-password.js';
import { UsersRepository, type AdminUserRow } from '../auth/users.repository.js';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from '../settings/clock.port.js';

/** The signed-in Admin (from the session only, never from the body). */
export interface Actor {
  userId: string;
  hrEmployeeNo: string;
}

const duplicate = (path: string) => ({ path, code: 'DUPLICATE', message: 'Already in use.' });

const USER_ID = /^USR-[0-9]{4}$/;

const view = (u: AdminUserRow) => ({
  id: u.id,
  hr_employee_no: u.hr_employee_no,
  short_name: u.short_name,
  role_code: u.role_code,
  status: u.status,
  must_change_password: u.must_change_password,
  row_version: u.row_version,
});

/**
 * User administration (FS-21; PERM-110, PERM-115; WF-012). Each change, its `row_version` plus 1, its audit row
 * and its history row (ENT-024 field history, WF-012 status history) commit or roll back together. The temporary password is returned once by `create`; the audit rows, the
 * logs and every error carry neither it nor its hash.
 */
@Injectable()
export class UsersAdminService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
    private readonly hasher: PasswordHasher,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
    private readonly clock: Clock,
  ) {}

  async create(body: unknown, actor: Actor) {
    const checked = rules.checkCreateBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.hasher.hash(temporaryPassword);
    const created = await this.uow.run((tx) => this.createIn(tx, req, passwordHash, actor));
    return { ...view(created), temporary_password: temporaryPassword };
  }

  /**
   * A new temporary password and its argon2id hash (FS-37: the import commit prepares them before the write). The
   * plain value is for the one response that shows it; the caller must never store, log or audit it.
   */
  async newTemporaryCredential(): Promise<{ password: string; hash: string }> {
    const password = generateTemporaryPassword();
    return { password, hash: await this.hasher.hash(password) };
  }

  /** Read only (FS-37): which of the sign-in handle and short name an account already holds. */
  async takenIn(
    tx: Transaction,
    hrEmployeeNo: string,
    shortName: string,
  ): Promise<{ employeeNo: boolean; shortName: boolean }> {
    return this.users.findTaken(tx, hrEmployeeNo, shortName);
  }

  /**
   * Creates the account inside the caller's transaction (FS-37: the import commit; `create` calls it) with a password
   * hash the caller prepared: `must_change_password` is true, the audit row holds neither the password nor its hash.
   * `personId`, when given, links the account to the person (ENT-024 `person_id`) with a history row.
   */
  async createIn(
    tx: Transaction,
    req: rules.CreateRequest,
    passwordHash: string,
    actor: Actor,
    personId: string | null = null,
  ) {
    const taken = await this.users.findTaken(tx, req.hrEmployeeNo, req.shortName);
    const fields = [
      ...(taken.employeeNo ? [duplicate('hr_employee_no')] : []),
      ...(taken.shortName ? [duplicate('short_name')] : []),
    ];
    if (fields.length > 0) throw errors.validation(fields);
    const id = await this.ids.allocate('USR', undefined, tx);
    let row = await this.users.insertUser(tx, {
      id,
      hrEmployeeNo: req.hrEmployeeNo,
      shortName: req.shortName,
      roleCode: req.roleCode,
      passwordHash,
      createdBy: actor.userId,
    });
    if (personId !== null) {
      await this.users.setPersonId(tx, id, personId, actor.userId);
      await this.history.writeFields(tx, [
        {
          id: await this.ids.allocate('HIS', undefined, tx),
          entity: 'users',
          recordId: id,
          field: 'person_id',
          oldValue: null,
          newValue: personId,
          userId: actor.userId,
        },
      ]);
      row = { ...row, row_version: row.row_version + 1 };
    }
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action: 'USER.CREATED',
      entity: 'users',
      recordId: id,
      oldValue: null,
      newValue: {
        hr_employee_no: row.hr_employee_no,
        short_name: row.short_name,
        role_code: row.role_code,
        status: row.status,
        must_change_password: true,
        ...(personId !== null ? { person_id: personId } : {}),
      },
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason: req.reason === '' ? null : req.reason,
    });
    return row;
  }

  async changeRole(userId: string, body: unknown, actor: Actor) {
    const checked = rules.checkRoleBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    if (!USER_ID.test(userId)) throw errors.notFound();
    if (rules.isSelf(actor.userId, userId))
      throw errors.blockedByRule(rules.RULE_ADMIN_LOCKOUT, 'You cannot change your own role.');
    return this.uow.run(async (tx) => {
      // Lock the active Admins and EXECom holders first, then the target, in one fixed order for every change.
      const { admins } = await this.users.lockGuardedUsers(tx);
      const current = await this.users.lockAdminView(tx, userId);
      if (!current) throw errors.notFound();
      if (current.row_version !== req.rowVersion) throw errors.conflict(view(current));
      if (current.role_code === req.roleCode)
        throw errors.validation([
          { path: 'role_code', code: 'VALUE', message: 'Nothing would change.' },
        ]);
      if (current.role_code === 'admin' && !rules.canLoseAdmin(admins, userId))
        throw errors.blockedByRule(
          rules.RULE_ADMIN_LOCKOUT,
          'The last active System Admin cannot be changed.',
        );
      const version = await this.users.setRole(
        tx,
        userId,
        req.roleCode,
        req.rowVersion,
        actor.userId,
      );
      if (version === null) throw errors.conflict(view(current));
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'USER.ROLE_CHANGED',
        entity: 'users',
        recordId: userId,
        oldValue: { role_code: current.role_code },
        newValue: { role_code: req.roleCode },
        userId: actor.userId,
        hrEmployeeNo: actor.hrEmployeeNo,
        reason: req.reason,
      });
      await this.history.writeFields(tx, [
        {
          id: await this.ids.allocate('HIS', undefined, tx),
          entity: 'users',
          recordId: userId,
          field: 'role_code',
          oldValue: current.role_code,
          newValue: req.roleCode,
          userId: actor.userId,
        },
      ]);
      return view({ ...current, role_code: req.roleCode, row_version: version });
    });
  }

  async setStatus(userId: string, body: unknown, actor: Actor) {
    const checked = rules.checkStatusBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    if (!USER_ID.test(userId)) throw errors.notFound();
    const deactivating = req.status === 'deactivated';
    if (deactivating && rules.isSelf(actor.userId, userId))
      throw errors.blockedByRule(rules.RULE_ADMIN_LOCKOUT, 'You cannot deactivate yourself.');
    return this.uow.run(async (tx) => {
      const { admins, execomHolders } = await this.users.lockGuardedUsers(tx);
      const current = await this.users.lockAdminView(tx, userId);
      if (!current) throw errors.notFound();
      if (current.row_version !== req.rowVersion) throw errors.conflict(view(current));
      if (current.status === req.status)
        throw errors.validation([
          { path: 'status', code: 'VALUE', message: 'Nothing would change.' },
        ]);
      if (deactivating && current.role_code === 'admin' && !rules.canLoseAdmin(admins, userId))
        throw errors.blockedByRule(
          rules.RULE_ADMIN_LOCKOUT,
          'The last active System Admin cannot be deactivated.',
        );
      // RULE-010 (FS-22 L3): the same guard as clearing FLAG-001 of the last active holder.
      if (deactivating && !matrixAdminRules.canClearExecomFlag(execomHolders, userId))
        throw errors.blockedByRule(
          matrixAdminRules.RULE_LAST_HOLDER,
          'The last active EXECom officer cannot be deactivated.',
        );
      if (!deactivating) {
        // The short name and e-mail are unique among active users only, so another user may hold them now.
        const taken = await this.users.findTakenForReactivation(tx, userId);
        const fields = [
          ...(taken.shortName ? [duplicate('short_name')] : []),
          ...(taken.email ? [duplicate('email')] : []),
        ];
        if (fields.length > 0) throw errors.validation(fields);
      }
      const version = await this.users.setStatus(
        tx,
        userId,
        req.status,
        req.rowVersion,
        actor.userId,
      );
      if (version === null) throw errors.conflict(view(current));
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: deactivating ? 'USER.DEACTIVATED' : 'USER.REACTIVATED',
        entity: 'users',
        recordId: userId,
        oldValue: { status: current.status },
        newValue: { status: req.status },
        userId: actor.userId,
        hrEmployeeNo: actor.hrEmployeeNo,
        reason: req.reason,
      });
      await this.history.writeStatus(tx, {
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: 'users',
        recordId: userId,
        fromStatus: current.status,
        toStatus: req.status,
        effectiveDate: this.clock.today(),
        remark: req.reason,
        userId: actor.userId,
      });
      if (deactivating) await this.endSessions(tx, userId, actor, req.reason);
      return view({ ...current, status: req.status, row_version: version });
    });
  }

  /**
   * Deactivates an active user inside the caller's transaction (FS-36; WF-012): the same guards as `setStatus`
   * (last active Admin, last EXECom holder), the status change with its audit and status history rows, and every
   * open session ended. The row is locked here; a user that is missing is NOT_FOUND and one that is not active is
   * CONFLICT, so a stale request rolls the whole decision back. Audit rows hold ids and counts only.
   */
  async deactivateInTx(tx: Transaction, userId: string, reason: string, actor: Actor) {
    const { admins, execomHolders } = await this.users.lockGuardedUsers(tx);
    const current = await this.users.lockAdminView(tx, userId);
    if (!current) throw errors.notFound();
    if (current.status !== 'active') throw errors.conflict(view(current));
    if (current.role_code === 'admin' && !rules.canLoseAdmin(admins, userId))
      throw errors.blockedByRule(
        rules.RULE_ADMIN_LOCKOUT,
        'The last active System Admin cannot be deactivated.',
      );
    if (!matrixAdminRules.canClearExecomFlag(execomHolders, userId))
      throw errors.blockedByRule(
        matrixAdminRules.RULE_LAST_HOLDER,
        'The last active EXECom officer cannot be deactivated.',
      );
    const version = await this.users.setStatus(
      tx,
      userId,
      'deactivated',
      current.row_version,
      actor.userId,
    );
    if (version === null) throw errors.conflict(view(current));
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action: 'USER.DEACTIVATED',
      entity: 'users',
      recordId: userId,
      oldValue: { status: current.status },
      newValue: { status: 'deactivated' },
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason,
    });
    await this.history.writeStatus(tx, {
      id: await this.ids.allocate('HIS', undefined, tx),
      entity: 'users',
      recordId: userId,
      fromStatus: current.status,
      toStatus: 'deactivated',
      effectiveDate: this.clock.today(),
      remark: reason,
      userId: actor.userId,
    });
    await this.endSessions(tx, userId, actor, reason);
    return view({ ...current, status: 'deactivated', row_version: version });
  }

  /** WF-012: sessions end at once, in the same transaction; history stays. Audit `SESSION.ENDED_BY_ADMIN`. */
  private async endSessions(
    tx: Transaction,
    userId: string,
    actor: Actor,
    reason: string,
  ): Promise<void> {
    const ended = await this.sessions.endAllForUser(tx, userId, 'deactivated', this.clock.now());
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action: 'SESSION.ENDED_BY_ADMIN',
      entity: 'users',
      recordId: userId,
      oldValue: null,
      newValue: { sessions_ended: ended, ended_reason: 'deactivated' },
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason,
    });
  }
}
