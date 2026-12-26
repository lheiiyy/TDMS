import { Injectable } from '@nestjs/common';
import { approvalRules, delegationRules, errors } from '@tdms/shared';
import { DelegatedRolesRegistry } from '../authz/delegated-roles.js';
import { PermissionService } from '../authz/permission.service.js';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from '../settings/clock.port.js';
import { ApprovalHookRegistry, CaseEndorsementPort } from './approval-ports.js';
import { ApprovalsRepository, type ApprovalRow } from './approvals.repository.js';

const ENTITY = 'approval_request';

/** The signed-in user (from the session only, never from the body; AR-02). */
export interface ApprovalActor {
  userId: string;
  hrEmployeeNo: string;
  roleCode: string;
}

/** meta.page of a cursor list (API-CONTRACT section 6.1). */
export interface CursorPage {
  mode: 'cursor';
  page: null;
  page_size: number;
  total: null;
  has_more: boolean;
  next_cursor: string | null;
}

/**
 * The approvals core (FS-19; DATA-MODEL ENT-114; AR-15; WF-007). `create` and `withdraw` are service methods for
 * the owning modules (FS-20, FS-36, CAPAR); `decide`, `list` and `get` back the approver inbox routes. Every
 * transition writes its `status_history` row and its audit row in the same transaction as the change.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: ApprovalsRepository,
    private readonly hooks: ApprovalHookRegistry,
    private readonly endorsements: CaseEndorsementPort,
    private readonly permissions: PermissionService,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
    private readonly clock: Clock,
    private readonly delegated: DelegatedRolesRegistry,
  ) {}

  /** Raises a pending request. Joins the caller's transaction when there is one (`UnitOfWork.run` nests). */
  async create(input: unknown, by: { userId: string; hrEmployeeNo: string }): Promise<ApprovalRow> {
    const checked = approvalRules.checkCreate(input);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    return this.uow.run(async (tx) => {
      const id = await this.ids.allocate('APR', undefined, tx);
      const inserted = await this.repo.insert(tx, {
        id,
        kind: req.kind,
        subjectType: req.subjectType,
        subjectId: req.subjectId,
        requestedBy: by.userId,
        remark: req.remark,
      });
      if (!inserted) throw errors.conflict(null);
      const row = (await this.repo.getForUpdate(tx, id))!;
      await this.hooks.get(req.kind)?.onCreate?.(tx, row);
      await this.record(tx, row, null, 'pending', 'APPROVAL.CREATED', by, req.remark, null);
      return row;
    });
  }

  /** The approver inbox: only what the caller's role may decide (PERM-100). */
  async list(
    query: unknown,
    who: ApprovalActor,
  ): Promise<{ items: ApprovalRow[]; page: CursorPage }> {
    const checked = approvalRules.checkListQuery(query);
    if (!checked.ok) throw errors.validation(checked.fields);
    const q = checked.value;
    const filter = { ...approvalRules.inboxFilter(who.roleCode), userId: who.userId };
    return this.uow.run(async (tx) => {
      const rows = await this.repo.page(tx, q, filter);
      const hasMore = rows.length > q.limit;
      const items = hasMore ? rows.slice(0, q.limit) : rows;
      const last = items[items.length - 1];
      return {
        items,
        page: {
          mode: 'cursor',
          page: null,
          page_size: q.limit,
          total: null,
          has_more: hasMore,
          next_cursor:
            hasMore && last
              ? approvalRules.encodeCursor({ at: last.created_at, id: last.id })
              : null,
        },
      };
    });
  }

  /** One request the caller's role may decide; anything else answers NOT_FOUND (no leak of other requests). */
  async get(id: string, who: ApprovalActor): Promise<ApprovalRow> {
    if (!approvalRules.isApprovalId(id)) throw errors.notFound();
    const row = await this.uow.run((tx) =>
      this.repo.getVisible(tx, id, {
        ...approvalRules.inboxFilter(who.roleCode),
        userId: who.userId,
      }),
    );
    if (!row) throw errors.notFound();
    return row;
  }

  /** Approves or rejects a pending request. */
  async decide(id: string, body: unknown, by: ApprovalActor): Promise<ApprovalRow> {
    const checked = approvalRules.checkDecisionBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    if (!approvalRules.isApprovalId(id)) throw errors.notFound();
    return this.uow.run(async (tx) => {
      const row = await this.repo.getForUpdate(tx, id);
      if (!row) throw errors.notFound();
      // The decider needs the kind's own PERM id, read from the matrix (plan L1).
      const perm = approvalRules.KIND_PERM[row.kind];
      if (perm !== null && !(await this.permissions.check(by.roleCode, perm)).allowed)
        throw errors.forbidden('You do not have permission to do this.');
      if (row.status !== 'pending' || row.row_version !== req.rowVersion)
        throw errors.conflict(row);
      if (approvalRules.remarkRequired(row.kind, req.decision) && req.remark === null)
        throw errors.validation([{ path: 'remark', code: 'REQUIRED', message: 'Required.' }]);
      const endorser =
        row.kind === 'CAPAR_CLOSURE'
          ? await this.endorsements.endorserOf(tx, row.subject_id)
          : null;
      const verdict = approvalRules.mayDecide({
        kind: row.kind,
        requestedBy: row.requested_by,
        requesterRole: row.requester_role,
        approverId: by.userId,
        // Own role first, then roles held by an active delegation, marked: such a role never decides (DL-02, FS-20).
        approverRoles: delegationRules.effectiveRoles(
          by.roleCode,
          await this.delegated.rolesOf(by.userId),
        ),
        endorser,
      });
      if (!verdict.allowed) {
        if (verdict.reason === 'ENDORSER_UNKNOWN') throw errors.conflict(row);
        throw errors.forbidden('You do not have permission to do this.');
      }
      return this.transition(tx, row, req.decision, by, req.remark);
    });
  }

  /**
   * Withdraws a pending request (ISS-P2-09), for example when its delegation is cancelled. A service method only:
   * the owning module calls it and is responsible for who may cancel. The reason is required.
   */
  async withdraw(
    id: string,
    reason: unknown,
    by: { userId: string; hrEmployeeNo: string },
  ): Promise<ApprovalRow> {
    const checked = approvalRules.checkWithdrawReason(reason);
    if (!checked.ok) throw errors.validation(checked.fields);
    if (!approvalRules.isApprovalId(id)) throw errors.notFound();
    return this.uow.run(async (tx) => {
      const row = await this.repo.getForUpdate(tx, id);
      if (!row) throw errors.notFound();
      return this.transition(tx, row, 'withdrawn', by, checked.value.reason);
    });
  }

  /** One request by id for the owning module (no inbox filter); null when unknown. A service method only. */
  async findRequest(id: string): Promise<ApprovalRow | null> {
    if (!approvalRules.isApprovalId(id)) return null;
    return this.uow.run((tx) => this.repo.getForUpdate(tx, id));
  }

  private async transition(
    tx: Transaction,
    row: ApprovalRow,
    to: 'approved' | 'rejected' | 'withdrawn',
    by: { userId: string; hrEmployeeNo: string },
    remark: string | null,
  ): Promise<ApprovalRow> {
    if (!approvalRules.canTransition(row.status, to)) throw errors.conflict(row);
    const version = await this.repo.decide(tx, {
      id: row.id,
      rowVersion: row.row_version,
      status: to,
      decidedBy: by.userId,
      remark,
    });
    if (version === null) throw errors.conflict(await this.repo.getForUpdate(tx, row.id));
    const after = (await this.repo.getForUpdate(tx, row.id))!;
    await this.record(
      tx,
      after,
      row.status,
      to,
      `APPROVAL.${to.toUpperCase()}`,
      by,
      remark,
      row.status,
    );
    const hook = this.hooks.get(row.kind);
    if (to === 'approved') await hook?.onApproved?.(tx, after, by.userId);
    else if (to === 'rejected') await hook?.onRejected?.(tx, after, by.userId);
    else await hook?.onWithdrawn?.(tx, after, by.userId);
    return after;
  }

  /** The `status_history` row and the audit row of one transition, in the caller's transaction. */
  private async record(
    tx: Transaction,
    row: ApprovalRow,
    from: string | null,
    to: string,
    action: string,
    by: { userId: string; hrEmployeeNo: string },
    remark: string | null,
    oldStatus: string | null,
  ): Promise<void> {
    await this.history.writeStatus(tx, {
      id: await this.ids.allocate('HIS', undefined, tx),
      entity: ENTITY,
      recordId: row.id,
      fromStatus: from,
      toStatus: to,
      effectiveDate: this.clock.today(),
      remark,
      userId: by.userId,
    });
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action,
      entity: ENTITY,
      recordId: row.id,
      oldValue: oldStatus === null ? null : { status: oldStatus },
      newValue: {
        status: to,
        kind: row.kind,
        subject_type: row.subject_type,
        subject_id: row.subject_id,
      },
      userId: by.userId,
      hrEmployeeNo: by.hrEmployeeNo,
      reason: remark,
    });
  }
}
