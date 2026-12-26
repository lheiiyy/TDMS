import { Injectable } from '@nestjs/common';
import { deactivationRules as rules, errors, userAdminRules } from '@tdms/shared';
import { ApprovalsService } from '../approvals/approvals.service.js';
import type { ApprovalRow } from '../approvals/approvals.repository.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { EmployeesService } from '../employees/employees.service.js';
import type { Transaction } from '../database/transaction.js';
import { DeactivationsRepository } from './deactivations.repository.js';

/** The signed-in user (from the session only, never from the body; AR-02). */
export interface DeactivationActor {
  userId: string;
  hrEmployeeNo: string;
}

const KIND = 'EMPLOYEE_DEACTIVATION';
const BAD_SUBJECT = { path: 'subject_id', code: 'VALUE', message: 'Not an allowed value.' };

/**
 * Deactivation requests (FS-36; WF-008 employees, WF-012 users). A request is an approval of kind EMPLOYEE_DEACTIVATION made through
 * `ApprovalsService`; the Admin decides on the existing approvals route (rule 9: never the requester). Nothing is
 * stored here: the status change happens in the approval hook, in the decision transaction.
 */
@Injectable()
export class DeactivationsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly approvals: ApprovalsService,
    private readonly employees: EmployeesService,
    private readonly repo: DeactivationsRepository,
  ) {}

  /** `deactivations.request`: `{subject_type, subject_id, reason}`. Audit `APPROVAL.CREATED`. */
  async request(body: unknown, by: DeactivationActor): Promise<ApprovalRow> {
    const checked = rules.checkRequest(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    return this.uow.run(async (tx) => {
      const subject = await this.subjectOf(tx, req.subjectType, req.subjectId, by);
      // A pending duplicate is refused by the approvals core itself (CONFLICT, pending-unique index).
      const refusal = rules.eligibility({
        isSelf: subject.isSelf,
        status: subject.status,
        hasPending: false,
      });
      if (refusal === 'SELF')
        throw errors.blockedByRule(
          userAdminRules.RULE_ADMIN_LOCKOUT,
          'You cannot request your own deactivation.',
        );
      if (refusal === 'NOT_ACTIVE') throw errors.validation([BAD_SUBJECT]);
      return this.approvals.create(
        {
          kind: KIND,
          subject_type: rules.STORED_SUBJECT[req.subjectType],
          subject_id: req.subjectId,
          remark: req.reason,
        },
        by,
      );
    });
  }

  /** `deactivations.withdraw`: `{reason}`, the requester only, while pending (the approvals core answers CONFLICT otherwise). */
  async withdraw(approvalId: string, body: unknown, by: DeactivationActor): Promise<ApprovalRow> {
    return this.uow.run(async () => {
      const row = await this.approvals.findRequest(approvalId);
      if (!row || row.kind !== KIND) throw errors.notFound();
      if (row.requested_by !== by.userId)
        throw errors.forbidden('You do not have permission to do this.');
      const reason =
        typeof body === 'object' && body !== null
          ? (body as { reason?: unknown }).reason
          : undefined;
      return this.approvals.withdraw(approvalId, reason, by);
    });
  }

  /**
   * The subject's status and whether it is the requester's own record (the same HR number or the same person).
   * An unknown subject is a VALIDATION error, the same as a not-allowed value.
   */
  private async subjectOf(
    tx: Transaction,
    type: rules.SubjectType,
    id: string,
    by: DeactivationActor,
  ): Promise<{ status: string; isSelf: boolean }> {
    const me = await this.repo.userFacts(tx, by.userId);
    if (type === 'employee') {
      const employee = await this.employees.findForRequest(tx, id);
      if (!employee) throw errors.validation([BAD_SUBJECT]);
      return {
        status: employee.status,
        isSelf:
          employee.hr_employee_no === by.hrEmployeeNo ||
          (!!me?.person_id && employee.person_id === me.person_id),
      };
    }
    const user = await this.repo.userFacts(tx, id);
    if (!user) throw errors.validation([BAD_SUBJECT]);
    return {
      status: user.status,
      isSelf:
        user.id === by.userId ||
        user.hr_employee_no === by.hrEmployeeNo ||
        (!!me?.person_id && user.person_id === me.person_id),
    };
  }
}
