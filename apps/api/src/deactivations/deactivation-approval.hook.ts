import { Injectable } from '@nestjs/common';
import { deactivationRules, errors } from '@tdms/shared';
import type { ApprovalSubjectHook } from '../approvals/approval-ports.js';
import type { ApprovalRow } from '../approvals/approvals.repository.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { EmployeesService } from '../employees/employees.service.js';
import { QueueService } from '../queue/queue.service.js';
import { DeactivationsRepository } from './deactivations.repository.js';

/** The audit entity and the stored subject type of the employee path (ENT-022). */
const ENTITY = 'employees';
const BAD_SUBJECT = [{ path: 'subject_id', code: 'VALUE', message: 'Not an allowed value.' }];

/**
 * The EMPLOYEE_DEACTIVATION kind of the approvals core (FS-36; WF-008; PLAN section 15 item 11). Every handler runs
 * inside the approval transaction after the status row, status history and audit row of the approval are written, so a
 * throw rolls the decision back with it. Audit rows hold ids only; the reason is the approver's remark.
 */
@Injectable()
export class DeactivationApprovalHook implements ApprovalSubjectHook {
  readonly kind = 'EMPLOYEE_DEACTIVATION' as const;

  constructor(
    private readonly employees: EmployeesService,
    private readonly queue: QueueService,
    private readonly repo: DeactivationsRepository,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  /** The subject must exist and be active. (The requester and pending checks are made by the service and the index.) */
  async onCreate(tx: Transaction, request: ApprovalRow): Promise<void> {
    if (request.subject_type !== deactivationRules.STORED_SUBJECT.employee)
      throw errors.validation(BAD_SUBJECT);
    const employee = await this.employees.findForRequest(tx, request.subject_id);
    if (!employee || employee.status !== 'active') throw errors.validation(BAD_SUBJECT);
  }

  /** Deactivates the employee, writes its history and audit rows, and queues its open items (WF-013, D042). */
  async onApproved(tx: Transaction, request: ApprovalRow, by: string): Promise<void> {
    const actor = await this.actorOf(tx, by);
    const reason = request.remark?.trim();
    if (!reason)
      throw errors.validation([{ path: 'remark', code: 'REQUIRED', message: 'Required.' }]);
    const subject = await this.employees.findForRequest(tx, request.subject_id);
    // The approver cannot decide their own record (WF-008; AR-15): Admin A may request Admin B's record, B may not approve it.
    if (subject && subject.hr_employee_no === actor.hrEmployeeNo)
      throw errors.forbidden('You do not have permission to do this.');
    const employee = await this.employees.deactivateInTx(tx, request.subject_id, reason, actor);
    await this.queue.enqueueForDeactivation(
      tx,
      { id: employee.person_id },
      'Deactivated: employee deactivation approved.',
      actor.userId,
    );
  }

  async onRejected(tx: Transaction, request: ApprovalRow, by: string): Promise<void> {
    await this.writeAudit(tx, 'EMPLOYEE.DEACTIVATION_REJECTED', request, by);
  }

  async onWithdrawn(tx: Transaction, request: ApprovalRow, by: string): Promise<void> {
    await this.writeAudit(tx, 'EMPLOYEE.DEACTIVATION_WITHDRAWN', request, by);
  }

  private async actorOf(tx: Transaction, userId: string) {
    const user = await this.repo.userFacts(tx, userId);
    if (!user) throw errors.notFound();
    return { userId: user.id, hrEmployeeNo: user.hr_employee_no };
  }

  /** The subject's own audit row: ids only. The reason is the approver's remark or the requester's reason. */
  private async writeAudit(
    tx: Transaction,
    action: string,
    request: ApprovalRow,
    by: string,
  ): Promise<void> {
    const actor = await this.actorOf(tx, by);
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action,
      entity: ENTITY,
      recordId: request.subject_id,
      oldValue: null,
      newValue: { approval_id: request.id },
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason: request.remark,
    });
  }
}
