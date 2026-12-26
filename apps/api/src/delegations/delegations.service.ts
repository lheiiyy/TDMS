import { Injectable } from '@nestjs/common';
import { approvalRules, delegationRules as rules, errors } from '@tdms/shared';
import { ApprovalsService } from '../approvals/approvals.service.js';
import type { DelegatedRolesProvider } from '../authz/delegated-roles.js';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from '../settings/clock.port.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  DelegationsRepository,
  type DelegationRow,
  type Visibility,
} from './delegations.repository.js';

const ENTITY = 'delegation';
const END_REASON = 'Ended: a user of the delegation was deactivated.';
export const KEY_MAX_DAYS = rules.MAX_DAYS_KEY;

/** The signed-in user (from the session only, never from the body). */
export interface DelegationActor {
  userId: string;
  hrEmployeeNo: string;
  roleCode: string;
}

/** One delegation as the API shows it: `status` is the derived state (pending, scheduled, active, ended, ...). */
export interface DelegationView {
  id: string;
  from_user_id: string;
  to_user_id: string;
  role_code: string;
  start_date: string;
  end_date: string;
  reason: string;
  status: rules.DerivedState;
  approval_id: string;
  row_version: number;
  created_at: string;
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
 * The delegation owner (FS-20; DATA-MODEL ENT-029; WF-007). A request creates the delegation and its
 * `approval_requests` row (kind DELEGATION) in one transaction; the decision is made in the FS-19 inbox and arrives
 * through the approval hook. Expiry is by date at read time: there is no background job. Every write has its audit
 * row and `status_history` row in the same transaction.
 */
@Injectable()
export class DelegationsService implements DelegatedRolesProvider {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: DelegationsRepository,
    private readonly approvals: ApprovalsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
    private readonly clock: Clock,
  ) {}

  /** CFG-105 in force today; a missing or unreadable value is CONFIG_MISSING (fail closed). */
  private async maxDays(): Promise<number> {
    const row = await this.settings.getEffective(KEY_MAX_DAYS);
    const n = Number(row.value);
    if (!Number.isInteger(n) || n < 1)
      throw errors.configMissing(`Setting ${KEY_MAX_DAYS} is not usable.`);
    return n;
  }

  /** The roles `userId` holds only through an active delegation today (DL-04); read on every request (DL-05). */
  async delegatedRoles(userId: string): Promise<string[]> {
    const today = this.clock.today();
    return this.uow.run(async (tx) =>
      rules.delegatedRoles(await this.repo.factsFor(tx, userId, today), today),
    );
  }

  /** `delegations.request`. Audit `DELEGATION.REQUESTED`. */
  async request(body: unknown, actor: DelegationActor): Promise<DelegationView> {
    const checked = rules.checkRequestBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    const today = this.clock.today();
    const maxDays = await this.maxDays();
    const dateProblems = rules.checkDates({
      today,
      startDate: req.startDate,
      endDate: req.endDate,
      maxDays,
    });
    if (dateProblems.length > 0) throw errors.validation(dateProblems);
    return this.uow.run(async (tx) => {
      await this.repo.lockUser(tx, actor.userId);
      const me = await this.repo.getUser(tx, actor.userId);
      const delegate = await this.repo.getUser(tx, req.toUserId);
      if (!me || me.status !== 'active')
        throw errors.forbidden('You do not have permission to do this.');
      if (!delegate)
        throw errors.validation([
          { path: 'to_user_id', code: 'VALUE', message: 'Not an allowed value.' },
        ]);
      const held = rules.effectiveRoles(me.role_code, await this.delegatedRoles(actor.userId));
      const verdict = rules.checkRequest({
        requesterId: me.id,
        requesterOwnRole: me.role_code,
        requesterRoles: held,
        requestedRole: req.roleCode,
        delegateId: delegate.id,
        delegateRole: delegate.role_code,
        delegateActive: delegate.status === 'active',
        startDate: req.startDate,
        endDate: req.endDate,
        existing: await this.repo.othersOf(tx, me.id),
      });
      if (!verdict.allowed) throw refusal(verdict.reason);
      const id = await this.ids.allocate('DLG', undefined, tx);
      await this.repo.insert(tx, {
        id,
        fromUserId: me.id,
        toUserId: delegate.id,
        roleCode: verdict.roleCode,
        startDate: req.startDate,
        endDate: req.endDate,
        reason: req.reason,
      });
      await this.approvals.create(
        { kind: 'DELEGATION', subject_type: ENTITY, subject_id: id, remark: req.reason },
        { userId: me.id, hrEmployeeNo: actor.hrEmployeeNo },
      );
      const row = (await this.repo.get(tx, id))!;
      await this.record(
        tx,
        row,
        null,
        'requested',
        'DELEGATION.REQUESTED',
        actor,
        req.reason,
        null,
      );
      return this.view(row, today);
    });
  }

  /**
   * `delegations.cancel` (WF-007 rows 4 and 5, requester only): a pending request becomes `withdrawn` through the
   * approvals core; an approved delegation ends at once, so access is gone on the next read. Audit `DELEGATION.CANCELLED`.
   */
  async cancel(id: string, body: unknown, actor: DelegationActor): Promise<DelegationView> {
    const checked = rules.checkReasonBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    if (!rules.isDelegationId(id)) throw errors.notFound();
    const today = this.clock.today();
    return this.uow.run(async (tx) => {
      const row = await this.repo.getForUpdate(tx, id);
      if (!row || (row.from_user_id !== actor.userId && row.to_user_id !== actor.userId))
        throw errors.notFound();
      if (row.from_user_id !== actor.userId)
        throw errors.forbidden('You do not have permission to do this.');
      if (row.row_version !== checked.value.rowVersion)
        throw errors.conflict(this.view(row, today));
      const state = rules.derivedState(this.facts(row), today);
      if (
        !rules.mayCancel({
          actorId: actor.userId,
          fromUserId: row.from_user_id,
          storedStatus: row.stored_status,
        }) ||
        !(state === 'pending' || state === 'scheduled' || state === 'active')
      )
        throw errors.conflict(this.view(row, today));
      return this.endRow(tx, row, state, checked.value, actor, 'DELEGATION.CANCELLED', today);
    });
  }

  /** `delegations.end` (PERM-103, Admin only): ends a scheduled or active delegation early. Audit `DELEGATION.ENDED`. */
  async end(id: string, body: unknown, actor: DelegationActor): Promise<DelegationView> {
    const checked = rules.checkReasonBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    if (!rules.isDelegationId(id)) throw errors.notFound();
    const today = this.clock.today();
    return this.uow.run(async (tx) => {
      const row = await this.repo.getForUpdate(tx, id);
      if (!row) throw errors.notFound();
      // Role first (FORBIDDEN); a delegation that is already cancelled or not running is a CONFLICT below.
      if (!rules.mayEnd({ actorRole: actor.roleCode, storedStatus: 'requested' }))
        throw errors.forbidden('You do not have permission to do this.');
      if (row.row_version !== checked.value.rowVersion)
        throw errors.conflict(this.view(row, today));
      const state = rules.derivedState(this.facts(row), today);
      if (state !== 'scheduled' && state !== 'active') throw errors.conflict(this.view(row, today));
      return this.endRow(tx, row, state, checked.value, actor, 'DELEGATION.ENDED', today);
    });
  }

  /**
   * Ends every pending, scheduled or active delegation of a deactivated user, as delegator or delegate (WF-007 row 7;
   * DL-08; FS-36). Runs in the caller's transaction: a pending request is withdrawn, each delegation gets its history
   * and audit row `DELEGATION.ENDED`. Returns how many ended. The reason is a fixed text: no person value.
   */
  async endAllForUserInTx(
    tx: Transaction,
    userId: string,
    by: Pick<DelegationActor, 'userId' | 'hrEmployeeNo'>,
  ): Promise<number> {
    const today = this.clock.today();
    let ended = 0;
    for (const row of await this.repo.openForUser(tx, userId, today)) {
      const state = rules.derivedState(this.facts(row), today);
      if (state !== 'pending' && state !== 'scheduled' && state !== 'active') continue;
      await this.endRow(
        tx,
        row,
        state,
        { rowVersion: row.row_version, reason: END_REASON },
        by,
        'DELEGATION.ENDED',
        today,
      );
      ended += 1;
    }
    return ended;
  }

  /** The caller's delegations: as delegator or delegate, the pending ones they may decide, all for an Admin. */
  async list(
    query: unknown,
    who: DelegationActor,
  ): Promise<{ items: DelegationView[]; page: CursorPage }> {
    const checked = rules.checkListQuery(query);
    if (!checked.ok) throw errors.validation(checked.fields);
    const q = checked.value;
    const today = this.clock.today();
    return this.uow.run(async (tx) => {
      const rows = await this.repo.page(tx, q, visibility(who));
      const hasMore = rows.length > q.limit;
      const shown = hasMore ? rows.slice(0, q.limit) : rows;
      const last = shown[shown.length - 1];
      return {
        items: shown.map((r) => this.view(r, today)),
        page: {
          mode: 'cursor',
          page: null,
          page_size: q.limit,
          total: null,
          has_more: hasMore,
          next_cursor:
            hasMore && last ? rules.encodeCursor({ at: last.created_at, id: last.id }) : null,
        },
      };
    });
  }

  /** One delegation the caller may see; anything else answers NOT_FOUND (no leak). */
  async get(id: string, who: DelegationActor): Promise<DelegationView> {
    if (!rules.isDelegationId(id)) throw errors.notFound();
    const today = this.clock.today();
    const row = await this.uow.run((tx) => this.repo.getVisible(tx, id, visibility(who)));
    if (!row) throw errors.notFound();
    return this.view(row, today);
  }

  /** Writes the cancel (stored status `cancelled`), withdraws a pending request, history and audit. */
  private async endRow(
    tx: Transaction,
    row: DelegationRow,
    state: rules.DerivedState,
    input: { rowVersion: number; reason: string },
    actor: Pick<DelegationActor, 'userId' | 'hrEmployeeNo'>,
    action: 'DELEGATION.CANCELLED' | 'DELEGATION.ENDED',
    today: string,
  ): Promise<DelegationView> {
    const version = await this.repo.cancel(tx, {
      id: row.id,
      rowVersion: input.rowVersion,
      by: actor.userId,
    });
    if (version === null)
      throw errors.conflict(this.view((await this.repo.get(tx, row.id))!, today));
    if (state === 'pending')
      await this.approvals.withdraw(row.approval_id, input.reason, {
        userId: actor.userId,
        hrEmployeeNo: actor.hrEmployeeNo,
      });
    const after = (await this.repo.get(tx, row.id))!;
    await this.record(tx, after, row.stored_status, 'cancelled', action, actor, input.reason, {
      status: state,
    });
    return this.view(after, today);
  }

  /** Called by the approval hook after a decision: the delegation's history and audit rows. */
  async recordDecision(
    tx: Transaction,
    delegationId: string,
    decision: 'approved' | 'rejected',
    by: string,
    remark: string | null,
  ): Promise<void> {
    const row = await this.repo.get(tx, delegationId);
    const user = await this.repo.getUser(tx, by);
    if (!row || !user) throw errors.notFound();
    const actor = { userId: user.id, hrEmployeeNo: user.hr_employee_no, roleCode: user.role_code };
    // DELEGATION.APPROVED is a sensitive action: it always carries a reason (the approver's remark, else the request's).
    const reason = remark ?? row.reason;
    await this.record(
      tx,
      row,
      'requested',
      decision,
      decision === 'approved' ? 'DELEGATION.APPROVED' : 'DELEGATION.REJECTED',
      actor,
      reason,
      { status: 'pending' },
    );
  }

  private facts(r: DelegationRow) {
    return {
      startDate: r.start_date,
      endDate: r.end_date,
      storedStatus: r.stored_status,
      decision: r.decision,
    };
  }

  private view(r: DelegationRow, today: string): DelegationView {
    return {
      id: r.id,
      from_user_id: r.from_user_id,
      to_user_id: r.to_user_id,
      role_code: r.role_code,
      start_date: r.start_date,
      end_date: r.end_date,
      reason: r.reason,
      status: rules.derivedState(this.facts(r), today),
      approval_id: r.approval_id,
      row_version: r.row_version,
      created_at: r.created_at,
    };
  }

  /** The `status_history` row and the audit row of one change, in the caller's transaction. */
  private async record(
    tx: Transaction,
    row: DelegationRow,
    from: string | null,
    to: string,
    action: string,
    by: Pick<DelegationActor, 'userId' | 'hrEmployeeNo'>,
    reason: string | null,
    old: Record<string, unknown> | null,
  ): Promise<void> {
    await this.history.writeStatus(tx, {
      id: await this.ids.allocate('HIS', undefined, tx),
      entity: ENTITY,
      recordId: row.id,
      fromStatus: from,
      toStatus: to,
      effectiveDate: this.clock.today(),
      remark: reason,
      userId: by.userId,
    });
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action,
      entity: ENTITY,
      recordId: row.id,
      oldValue: old,
      newValue: {
        status: to,
        from_user_id: row.from_user_id,
        to_user_id: row.to_user_id,
        role_code: row.role_code,
        start_date: row.start_date,
        end_date: row.end_date,
      },
      userId: by.userId,
      hrEmployeeNo: by.hrEmployeeNo,
      reason,
    });
  }
}

function visibility(who: DelegationActor): Visibility {
  return {
    userId: who.userId,
    all: who.roleCode === 'admin',
    approverOf: approvalRules.inboxFilter(who.roleCode).delegationRequesterRoles,
  };
}

/** Maps a rule refusal to the error the API answers (API-CONTRACT section 4). */
function refusal(reason: rules.RefusalReason) {
  switch (reason) {
    case 'REQUESTER_ROLE':
    case 'RE_DELEGATION':
    case 'ROLE_NOT_OWN':
      return errors.forbidden('You do not have permission to do this.');
    case 'DELEGATE_IS_SELF':
    case 'DELEGATE_INACTIVE':
      return errors.validation([
        { path: 'to_user_id', code: 'VALUE', message: 'Not an allowed value.' },
      ]);
    case 'DELEGATE_NOT_LOWER':
    case 'OVERLAP':
      return errors.blockedByRule('DL-01');
  }
}
