import { Injectable } from '@nestjs/common';
import { deactivationRules as rules, errors, userAdminRules } from '@tdms/shared';
import { ApprovalsService } from '../approvals/approvals.service.js';
import type { ApprovalRow } from '../approvals/approvals.repository.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { EmployeesService } from '../employees/employees.service.js';

/** The signed-in user (from the session only, never from the body; AR-02). */
export interface DeactivationActor {
  userId: string;
  hrEmployeeNo: string;
}

const KIND = 'EMPLOYEE_DEACTIVATION';
/** The subject types this build accepts: the user path (WF-012) arrives with FS-36 PR 2. */
const SUBJECTS: readonly rules.SubjectType[] = ['employee'];

/**
 * Deactivation requests (FS-36; WF-008). A request is an approval of kind EMPLOYEE_DEACTIVATION made through
 * `ApprovalsService`; the Admin decides on the existing approvals route (rule 9: never the requester). Nothing is
 * stored here: the status change happens in the approval hook, in the decision transaction.
 */
@Injectable()
export class DeactivationsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly approvals: ApprovalsService,
    private readonly employees: EmployeesService,
  ) {}

  /** `deactivations.request`: `{subject_type, subject_id, reason}`. Audit `APPROVAL.CREATED`. */
  async request(body: unknown, by: DeactivationActor): Promise<ApprovalRow> {
    const checked = rules.checkRequest(body, SUBJECTS);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    return this.uow.run(async (tx) => {
      const employee = await this.employees.findForRequest(tx, req.subjectId);
      if (!employee)
        throw errors.validation([
          { path: 'subject_id', code: 'VALUE', message: 'Not an allowed value.' },
        ]);
      // A pending duplicate is refused by the approvals core itself (CONFLICT, pending-unique index).
      const refusal = rules.eligibility({
        isSelf: employee.hr_employee_no === by.hrEmployeeNo,
        status: employee.status,
        hasPending: false,
      });
      if (refusal === 'SELF')
        throw errors.blockedByRule(
          userAdminRules.RULE_ADMIN_LOCKOUT,
          'You cannot request your own deactivation.',
        );
      if (refusal === 'NOT_ACTIVE')
        throw errors.validation([
          { path: 'subject_id', code: 'VALUE', message: 'Not an allowed value.' },
        ]);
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
}
