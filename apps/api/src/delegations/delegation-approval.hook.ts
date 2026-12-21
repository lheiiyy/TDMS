import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import type { ApprovalSubjectHook } from '../approvals/approval-ports.js';
import type { ApprovalRow } from '../approvals/approvals.repository.js';
import type { Transaction } from '../database/transaction.js';
import { DelegationsRepository } from './delegations.repository.js';
import { DelegationsService } from './delegations.service.js';

/**
 * The DELEGATION kind of the approvals core (FS-19 hook, FS-20). Runs inside the approval transaction: a throw rolls
 * the decision back. Approval needs no stored change (access follows the dates); both decisions write the
 * delegation's own history and audit rows. A withdrawal comes from `DelegationsService.cancel`, which writes its own.
 */
@Injectable()
export class DelegationApprovalHook implements ApprovalSubjectHook {
  readonly kind = 'DELEGATION' as const;

  constructor(
    private readonly repo: DelegationsRepository,
    private readonly service: DelegationsService,
  ) {}

  async onCreate(tx: Transaction, request: ApprovalRow): Promise<void> {
    if (request.subject_type !== 'delegation' || !(await this.repo.get(tx, request.subject_id)))
      throw errors.validation([
        { path: 'subject_id', code: 'VALUE', message: 'Not an allowed value.' },
      ]);
  }

  async onApproved(tx: Transaction, request: ApprovalRow, by: string): Promise<void> {
    await this.service.recordDecision(tx, request.subject_id, 'approved', by, request.remark);
  }

  async onRejected(tx: Transaction, request: ApprovalRow, by: string): Promise<void> {
    await this.service.recordDecision(tx, request.subject_id, 'rejected', by, request.remark);
  }
}
