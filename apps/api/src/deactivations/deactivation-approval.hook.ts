import { Injectable } from '@nestjs/common';
import { deactivationRules, errors } from '@tdms/shared';
import type { ApprovalSubjectHook } from '../approvals/approval-ports.js';
import type { ApprovalRow } from '../approvals/approvals.repository.js';
import { UsersAdminService } from '../admin/users-admin.service.js';
import { DelegationsService } from '../delegations/delegations.service.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { EmployeesService } from '../employees/employees.service.js';
import { QueueService } from '../queue/queue.service.js';
import { DeactivationsRepository, type UserFacts } from './deactivations.repository.js';

/** The stored subject types and audit entities of the two paths (ENT-022 employees, ENT-024 users). */
const EMPLOYEES = deactivationRules.STORED_SUBJECT.employee;
const USERS = deactivationRules.STORED_SUBJECT.user;
const BAD_SUBJECT = [{ path: 'subject_id', code: 'VALUE', message: 'Not an allowed value.' }];
const NO_PERMISSION = 'You do not have permission to do this.';

/**
 * The EMPLOYEE_DEACTIVATION kind of the approvals core (FS-36; WF-008 for subject `employees`, WF-012 for `users`;
 * PLAN section 15 item 11). Every handler runs inside the approval transaction after the status row, status history
 * and audit row of the approval are written, so a throw rolls the decision back with it. Audit rows hold ids only;
 * the reason is the approver's remark.
 */
@Injectable()
export class DeactivationApprovalHook implements ApprovalSubjectHook {
  readonly kind = 'EMPLOYEE_DEACTIVATION' as const;

  constructor(
    private readonly employees: EmployeesService,
    private readonly usersAdmin: UsersAdminService,
    private readonly delegations: DelegationsService,
    private readonly queue: QueueService,
    private readonly repo: DeactivationsRepository,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  /** The subject must exist and be active. (The requester and pending checks are made by the service and the index.) */
  async onCreate(tx: Transaction, request: ApprovalRow): Promise<void> {
    if (request.subject_type === EMPLOYEES) {
      const employee = await this.employees.findForRequest(tx, request.subject_id);
      if (!employee || employee.status !== 'active') throw errors.validation(BAD_SUBJECT);
    } else if (request.subject_type === USERS) {
      const user = await this.repo.userFacts(tx, request.subject_id);
      if (!user || user.status !== 'active') throw errors.validation(BAD_SUBJECT);
    } else throw errors.validation(BAD_SUBJECT);
  }

  /**
   * Deactivates the subject, writes its history and audit rows, ends sessions and delegations, and queues its open
   * items (WF-013, D042). An employee's linked active user is deactivated with it (L6). Nothing is half done.
   */
  async onApproved(tx: Transaction, request: ApprovalRow, by: string): Promise<void> {
    const actor = await this.actorOf(tx, by);
    const reason = request.remark?.trim();
    if (!reason)
      throw errors.validation([{ path: 'remark', code: 'REQUIRED', message: 'Required.' }]);
    if (request.subject_type === USERS) return this.approveUser(tx, request, actor, reason);
    return this.approveEmployee(tx, request, actor, reason);
  }

  private async approveEmployee(
    tx: Transaction,
    request: ApprovalRow,
    actor: UserFacts,
    reason: string,
  ): Promise<void> {
    const subject = await this.employees.findForRequest(tx, request.subject_id);
    // The approver cannot approve their own record (WF-008; AR-15; a reject by the subject is allowed, PLAN §15 21(j)): Admin A may request Admin B's record, B may not approve it.
    if (
      subject &&
      (subject.hr_employee_no === actor.hr_employee_no ||
        (actor.person_id !== null && subject.person_id === actor.person_id))
    )
      throw errors.forbidden(NO_PERMISSION);
    const employee = await this.employees.deactivateInTx(
      tx,
      request.subject_id,
      reason,
      this.who(actor),
    );
    await this.queue.enqueueForDeactivation(
      tx,
      { id: employee.person_id },
      'Deactivated: employee deactivation approved.',
      actor.id,
    );
    // L6: the linked user (same person) goes with the employee, with sessions and delegations ended.
    const linked = await this.repo.userOfPerson(tx, employee.person_id);
    if (linked && linked.status === 'active')
      await this.deactivateUser(tx, linked.id, reason, actor);
  }

  private async approveUser(
    tx: Transaction,
    request: ApprovalRow,
    actor: UserFacts,
    reason: string,
  ): Promise<void> {
    const subject = await this.repo.userFacts(tx, request.subject_id);
    // The approver cannot decide their own record (WF-012: no self-deactivation).
    if (
      subject &&
      (subject.id === actor.id ||
        subject.hr_employee_no === actor.hr_employee_no ||
        (actor.person_id !== null && subject.person_id === actor.person_id))
    )
      throw errors.forbidden(NO_PERMISSION);
    const user = await this.deactivateUser(tx, request.subject_id, reason, actor);
    if (user.person_id)
      await this.queue.enqueueForDeactivation(
        tx,
        { id: user.person_id },
        'Deactivated: user deactivation approved.',
        actor.id,
      );
  }

  /** The status change, history, audit and sessions of the user, then the end of the user's delegations (DL-08). */
  private async deactivateUser(
    tx: Transaction,
    userId: string,
    reason: string,
    actor: UserFacts,
  ): Promise<UserFacts> {
    await this.usersAdmin.deactivateInTx(tx, userId, reason, this.who(actor));
    await this.delegations.endAllForUserInTx(tx, userId, this.who(actor));
    return (await this.repo.userFacts(tx, userId))!;
  }

  private who(actor: UserFacts) {
    return { userId: actor.id, hrEmployeeNo: actor.hr_employee_no };
  }

  async onRejected(tx: Transaction, request: ApprovalRow, by: string): Promise<void> {
    await this.writeAudit(tx, 'DEACTIVATION_REJECTED', request, by);
  }

  async onWithdrawn(tx: Transaction, request: ApprovalRow, by: string): Promise<void> {
    await this.writeAudit(tx, 'DEACTIVATION_WITHDRAWN', request, by);
  }

  private async actorOf(tx: Transaction, userId: string): Promise<UserFacts> {
    const user = await this.repo.userFacts(tx, userId);
    if (!user) throw errors.notFound();
    return user;
  }

  /** The subject's own audit row: ids only. The reason is the approver's remark or the requester's reason. */
  private async writeAudit(
    tx: Transaction,
    action: string,
    request: ApprovalRow,
    by: string,
  ): Promise<void> {
    const actor = await this.actorOf(tx, by);
    const users = request.subject_type === USERS;
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action: `${users ? 'USER' : 'EMPLOYEE'}.${action}`,
      entity: users ? USERS : EMPLOYEES,
      recordId: request.subject_id,
      oldValue: null,
      newValue: { approval_id: request.id },
      userId: actor.id,
      hrEmployeeNo: actor.hr_employee_no,
      reason: request.remark,
    });
  }
}
