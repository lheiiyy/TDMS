import { Injectable } from '@nestjs/common';
import type { approvalRules } from '@tdms/shared';
import type { Transaction } from '../database/transaction.js';
import type { ApprovalRow } from './approvals.repository.js';

/**
 * Who moved a CAPAR case to Endorsed (D072, AR-15). ENT-114 has no column for it, so the fact comes from the
 * CAPAR module through this port (plan L3). Until that module registers a real one, the default answers null and
 * a CAPAR_CLOSURE decision answers CONFLICT: nothing is guessed.
 */
export abstract class CaseEndorsementPort {
  abstract endorserOf(
    tx: Transaction,
    caseId: string,
  ): Promise<{ userId: string; roleCode: string } | null>;
}

@Injectable()
export class NoCaseEndorsement extends CaseEndorsementPort {
  endorserOf(): Promise<null> {
    return Promise.resolve(null);
  }
}

/**
 * What an owning module does when its request is created or decided (FS-20 delegation, FS-36 deactivation, the
 * CAPAR module). Every handler runs inside the approval transaction, after the status row, `status_history` and the
 * audit row are written; a handler that throws rolls all of them back. FS-19 registers no production hook.
 */
export interface ApprovalSubjectHook {
  readonly kind: approvalRules.Kind;
  /** Checks that the subject exists and may be requested; throw a service error to refuse. */
  onCreate?(tx: Transaction, request: ApprovalRow): Promise<void>;
  onApproved?(tx: Transaction, request: ApprovalRow, by: string): Promise<void>;
  onRejected?(tx: Transaction, request: ApprovalRow, by: string): Promise<void>;
  onWithdrawn?(tx: Transaction, request: ApprovalRow, by: string): Promise<void>;
}

/** The subject hooks, one per kind. */
@Injectable()
export class ApprovalHookRegistry {
  private readonly hooks = new Map<string, ApprovalSubjectHook>();

  register(hook: ApprovalSubjectHook): void {
    if (this.hooks.has(hook.kind))
      throw new Error(`Approval hook already registered: ${hook.kind}`);
    this.hooks.set(hook.kind, hook);
  }

  get(kind: string): ApprovalSubjectHook | undefined {
    return this.hooks.get(kind);
  }
}
