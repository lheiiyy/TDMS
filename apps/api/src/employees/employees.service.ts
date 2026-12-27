import { Injectable } from '@nestjs/common';
import { employeeRules, errors, scope as scopes, validate } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter, type FieldChange } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { requireInScope } from '../authz/scope.js';
import { Clock } from '../settings/clock.port.js';
import {
  EmployeesRepository,
  type AssignmentRow,
  type EmployeeRow,
} from './employees.repository.js';

const ENTITY = 'employees';
const ASSIGNMENT_ENTITY = 'employee_assignments';
const HISTORY_FIELDS = [
  'person_id',
  'hr_employee_no',
  'location_id',
  'position_id',
  'employment_type',
  'agency_name',
  'status',
  'date_hired',
  'regularization_date',
  'date_separated',
  'legacy_ref',
] as const;

/** The signed-in user who makes the change (from the session only, never from the body; AR-02). */
export interface Actor {
  userId: string;
  hrEmployeeNo: string;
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
 * Audit event names (WORKFLOWS employee events). Audit rows hold ids and changed field names only, never a value
 * (as FS-34 L4): the history table keeps the values, as the data model requires.
 */
export const EMPLOYEE_EVENTS = {
  created: 'EMPLOYEE.CREATED',
  updated: 'EMPLOYEE.UPDATED',
  deactivated: 'EMPLOYEE.DEACTIVATED',
  reactivated: 'EMPLOYEE.REACTIVATED',
  assignmentAdded: 'EMPLOYEE.ASSIGNMENT_ADDED',
  assignmentEnded: 'EMPLOYEE.ASSIGNMENT_ENDED',
  personLinkMoved: 'EMPLOYEE.PERSON_LINK_MOVED',
} as const;

export type EmployeeWithAssignments = EmployeeRow & { assignments: AssignmentRow[] };

function check<T>(r: employeeRules.Checked<T>): T {
  if (!r.ok) throw validate.toError(r)!;
  return r.value;
}

/** Fixed texts: a message never carries an HR number, a name or a date. */
const HR_TAKEN = 'This HR number is already used by an active employee.';
const PERSON_TAKEN = 'This person already has an employee record.';
const bad = (path: string, message: string) =>
  errors.validation([{ path, code: 'VALUE', message }]);

/**
 * EmployeesService (FS-35; DATA-MODEL ENT-022 and ENT-023). Input is checked by the shared employee rules; every
 * change runs in one transaction with its field history and its audit row, so they commit or roll back together; a
 * stale `row_version` gives CONFLICT with the current record. An employee is never deleted, only deactivated; the HR
 * number is text and is stored exactly as sent. Location and position change only through an assignment.
 */
@Injectable()
export class EmployeesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: EmployeesRepository,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
    private readonly clock: Clock,
  ) {}

  async list(query: unknown): Promise<{ items: EmployeeRow[]; page: CursorPage }> {
    const q = check(employeeRules.checkEmployeeListQuery(query));
    const rows = await this.uow.run((tx) =>
      this.repo.listPage(tx, scopes.SCOPE_ALL, {
        includeInactive: q.includeInactive,
        after: q.after,
        limit: q.pageSize + 1,
      }),
    );
    const hasMore = rows.length > q.pageSize;
    const items = hasMore ? rows.slice(0, q.pageSize) : rows;
    return {
      items,
      page: {
        mode: 'cursor',
        page: null,
        page_size: q.pageSize,
        total: null,
        has_more: hasMore,
        next_cursor: hasMore ? items[items.length - 1]!.id : null,
      },
    };
  }

  /** One employee with its assignments; unknown gives NOT_FOUND. */
  async get(id: string): Promise<EmployeeWithAssignments> {
    return this.uow.run(async (tx) => {
      const employee = requireInScope(await this.repo.findById(tx, scopes.SCOPE_ALL, id));
      return { ...employee, assignments: await this.repo.assignmentsOf(tx, id) };
    });
  }

  /** Creates the employee and its first assignment (from the hire date, or today) in one transaction. */
  async create(body: unknown, actor: Actor): Promise<EmployeeRow> {
    const input = check(employeeRules.checkEmployeeCreate(body));
    this.assertNotFuture(input);
    return this.uow.run((tx) => this.insertIn(tx, input, actor));
  }

  /**
   * Creates the employee and its first assignment inside the caller's transaction (FS-37: the import commit;
   * `create` runs the same code). Same checks, history-free insert, audit row and errors as `create`.
   */
  async createIn(tx: Transaction, body: unknown, actor: Actor): Promise<EmployeeRow> {
    const input = check(employeeRules.checkEmployeeCreate(body));
    this.assertNotFuture(input);
    return this.insertIn(tx, input, actor);
  }

  /** Read only (FS-37): the id of the active employee that holds an HR number, if any. The caller owns the transaction. */
  async activeHolderOfHrNumber(tx: Transaction, hrNumber: string): Promise<string | null> {
    return this.repo.activeHolderOfHrNumber(tx, hrNumber);
  }

  /** Read only (FS-38): the active holder of an HR number with the person's id and name, or null. The caller owns the transaction. */
  holderIdentity(
    tx: Transaction,
    hrNumber: string,
  ): Promise<{
    employee_id: string;
    person_id: string;
    first_name: string;
    last_name: string;
  } | null> {
    return this.repo.holderIdentity(tx, hrNumber);
  }

  /** Read only (FS-38): the active holders of these HR numbers, by number, in one query (no personal data besides the names). */
  holderIdentities(
    tx: Transaction,
    hrNumbers: readonly string[],
  ): Promise<Map<string, { person_id: string; first_name: string; last_name: string }>> {
    return this.repo.holderIdentities(tx, hrNumbers);
  }

  /** Read only (FS-38): how many active employees at the location (open assignment) have this name. Counts only. */
  countNameAtLocation(
    tx: Transaction,
    locationId: string,
    first: string,
    last: string,
  ): Promise<number> {
    return this.repo.countNameAtLocation(tx, locationId, first, last);
  }

  /** Read only (FS-37): do the location and position exist and are they active? Returns the failing field or null. */
  async referenceProblem(
    tx: Transaction,
    locationId: string,
    positionId: string,
  ): Promise<'location_id' | 'position_id' | null> {
    if (!(await this.repo.locationActive(tx, locationId))) return 'location_id';
    if (!(await this.repo.positionActive(tx, positionId))) return 'position_id';
    return null;
  }

  private assertNotFuture(input: employeeRules.EmployeeCreateInput): void {
    if (input.date_hired !== null && input.date_hired > this.clock.today())
      throw bad('date_hired', 'Cannot be in the future.');
  }

  private async insertIn(
    tx: Transaction,
    input: employeeRules.EmployeeCreateInput,
    actor: Actor,
  ): Promise<EmployeeRow> {
    await this.repo.lockKey(tx, `employee-hr:${input.hr_employee_no}`);
    await this.repo.lockKey(tx, `employee-person:${input.person_id}`);
    const person = await this.repo.personState(tx, input.person_id);
    if (!person) throw bad('person_id', 'Unknown person.');
    if (!person.is_active || person.merged_into_id !== null)
      throw bad('person_id', 'Person is not active.');
    await this.requireLocationAndPosition(tx, input.location_id, input.position_id);
    if ((await this.repo.employeeOfPerson(tx, input.person_id)) !== null)
      throw errors.conflict({}, PERSON_TAKEN);
    if ((await this.repo.activeHolderOfHrNumber(tx, input.hr_employee_no)) !== null)
      throw errors.conflict({}, HR_TAKEN);
    const saved = await this.repo.insert(
      tx,
      { id: await this.ids.allocate('EMP', undefined, tx), ...input },
      actor.userId,
    );
    await this.repo.insertAssignment(
      tx,
      {
        id: await this.ids.allocate('ASG', undefined, tx),
        employee_id: saved.id,
        location_id: saved.location_id,
        position_id: saved.position_id,
        effective_from: input.date_hired ?? this.clock.today(),
        reason: null,
      },
      actor.userId,
    );
    await this.writeAudit(tx, EMPLOYEE_EVENTS.created, saved.id, null, actor, null);
    return saved;
  }

  async update(id: string, body: unknown, actor: Actor): Promise<EmployeeRow> {
    const input = check(employeeRules.checkEmployeeUpdate(body));
    const { rowVersion, ...changes } = input;
    return this.uow.run(async (tx) => {
      if (changes.hr_employee_no !== undefined)
        await this.repo.lockKey(tx, `employee-hr:${changes.hr_employee_no}`);
      const old = await this.lockedFor(tx, id, rowVersion);
      // A request that changes no value is no change: the current row is returned, row_version stays, nothing is written.
      const changed = Object.entries(changes).some(
        ([k, v]) => old[k as keyof EmployeeRow] !== (v as unknown),
      );
      if (!changed) return old;
      const order = employeeRules.dateOrderProblems(
        changes.date_hired !== undefined ? changes.date_hired : old.date_hired,
        changes.regularization_date !== undefined
          ? changes.regularization_date
          : old.regularization_date,
        changes.date_separated !== undefined ? changes.date_separated : old.date_separated,
      );
      if (order.length > 0) throw validate.toError({ ok: false, fields: order })!;
      if (
        changes.hr_employee_no !== undefined &&
        changes.hr_employee_no !== old.hr_employee_no &&
        old.status === 'active'
      ) {
        const holder = await this.repo.activeHolderOfHrNumber(tx, changes.hr_employee_no);
        if (holder !== null && holder !== id) throw errors.conflict({}, HR_TAKEN);
      }
      const saved = await this.repo.update(tx, id, rowVersion, changes, actor.userId);
      const fields = await this.writeHistory(tx, old, saved, actor);
      if (fields.length > 0)
        await this.writeAudit(tx, EMPLOYEE_EVENTS.updated, id, { fields }, actor, null);
      return saved;
    });
  }

  deactivate(id: string, body: unknown, actor: Actor): Promise<EmployeeRow> {
    return this.transition(id, body, actor, 'deactivated');
  }

  reactivate(id: string, body: unknown, actor: Actor): Promise<EmployeeRow> {
    return this.transition(id, body, actor, 'active');
  }

  /** The same status again is no change: the current record is returned and nothing is written. */
  private async transition(
    id: string,
    body: unknown,
    actor: Actor,
    to: employeeRules.EmployeeStatus,
  ): Promise<EmployeeRow> {
    const input = check(employeeRules.checkEmployeeTransition(body));
    return this.uow.run(async (tx) => {
      const probe = await this.repo.findById(tx, scopes.SCOPE_ALL, id);
      if (!probe) throw errors.notFound();
      await this.repo.lockKey(tx, `employee-hr:${probe.hr_employee_no}`);
      const old = await this.lockedFor(tx, id, input.rowVersion);
      if (!employeeRules.canTransition(old.status, to)) return old;
      if (to === 'active') {
        const person = await this.repo.personState(tx, old.person_id);
        if (!person || !person.is_active || person.merged_into_id !== null)
          throw bad('person_id', 'Person is not active.');
        const holder = await this.repo.activeHolderOfHrNumber(tx, old.hr_employee_no);
        if (holder !== null && holder !== id) throw errors.conflict({}, HR_TAKEN);
      }
      return this.applyStatus(tx, old, to, input.reason, actor);
    });
  }

  /**
   * Deactivates the employee inside the caller's transaction (FS-36, the approval hook). The row is locked first; a
   * missing employee gives NOT_FOUND and one that is no longer active gives CONFLICT, so a stale request rolls the
   * whole decision back. Writes the same field history, status history and audit rows as `deactivate`.
   */
  async deactivateInTx(
    tx: Transaction,
    id: string,
    reason: string,
    actor: Actor,
  ): Promise<EmployeeRow> {
    const probe = await this.repo.findById(tx, scopes.SCOPE_ALL, id);
    if (!probe) throw errors.notFound();
    await this.repo.lockKey(tx, `employee-hr:${probe.hr_employee_no}`);
    const old = await this.repo.getForUpdate(tx, id);
    if (!old) throw errors.notFound();
    if (!employeeRules.canTransition(old.status, 'deactivated')) throw errors.conflict(old);
    return this.applyStatus(tx, old, 'deactivated', reason, actor);
  }

  /** The employee as a request needs it (status, HR number, person); null when unknown. Read only. */
  async findForRequest(tx: Transaction, id: string): Promise<EmployeeRow | null> {
    return this.repo.findById(tx, scopes.SCOPE_ALL, id);
  }

  /** Writes the status change with its field history, status history and audit rows; the row is locked by the caller. */
  private async applyStatus(
    tx: Transaction,
    old: EmployeeRow,
    to: employeeRules.EmployeeStatus,
    reason: string | null,
    actor: Actor,
  ): Promise<EmployeeRow> {
    const saved = await this.repo.update(tx, old.id, old.row_version, { status: to }, actor.userId);
    const fields = await this.writeHistory(tx, old, saved, actor);
    await this.history.writeStatus(tx, {
      id: await this.ids.allocate('HIS', undefined, tx),
      entity: ENTITY,
      recordId: old.id,
      fromStatus: old.status,
      toStatus: saved.status,
      effectiveDate: this.clock.today(),
      remark: reason,
      userId: actor.userId,
    });
    await this.writeAudit(
      tx,
      to === 'active' ? EMPLOYEE_EVENTS.reactivated : EMPLOYEE_EVENTS.deactivated,
      old.id,
      { fields },
      actor,
      reason,
    );
    return saved;
  }

  /**
   * Adds an assignment: closes the open one the day before, adds the new one, and sets the employee's current
   * location and position, all in one transaction with history and audit rows.
   */
  async addAssignment(employeeId: string, body: unknown, actor: Actor): Promise<AssignmentRow> {
    const input = check(employeeRules.checkAssignmentCreate(body));
    return this.uow.run(async (tx) => {
      const old = await this.repo.getForUpdate(tx, employeeId);
      if (!old) throw errors.notFound();
      if (old.status !== 'active') throw bad('id', 'Employee is not active.');
      await this.requireLocationAndPosition(tx, input.location_id, input.position_id);
      const existing = await this.repo.assignmentsForUpdate(tx, employeeId);
      const refusal = employeeRules.assignmentRefusal(
        existing,
        input.effective_from,
        this.clock.today(),
      );
      if (refusal === 'FUTURE') throw bad('effective_from', 'Cannot be in the future.');
      if (refusal !== null)
        throw bad('effective_from', 'Must start after the earlier assignments.');
      const open = existing.find((a) => a.effective_to === null);
      if (open)
        await this.repo.endDateAssignment(
          tx,
          open.id,
          employeeRules.dayBefore(input.effective_from),
        );
      const saved = await this.repo.insertAssignment(
        tx,
        {
          id: await this.ids.allocate('ASG', undefined, tx),
          employee_id: employeeId,
          ...input,
        },
        actor.userId,
      );
      if (old.location_id !== input.location_id || old.position_id !== input.position_id) {
        const now = await this.repo.update(
          tx,
          employeeId,
          old.row_version,
          { location_id: input.location_id, position_id: input.position_id },
          actor.userId,
        );
        await this.writeHistory(tx, old, now, actor);
      }
      await this.writeAudit(
        tx,
        EMPLOYEE_EVENTS.assignmentAdded,
        saved.id,
        { employee_id: employeeId, closed_assignment_id: open ? open.id : null },
        actor,
        null,
      );
      return saved;
    });
  }

  /** Ends the open assignment once; the employee's current location and position stay as they are. */
  async endDateAssignment(
    employeeId: string,
    assignmentId: string,
    body: unknown,
    actor: Actor,
  ): Promise<AssignmentRow> {
    const input = check(employeeRules.checkAssignmentEnd(body));
    return this.uow.run(async (tx) => {
      const employee = await this.repo.getForUpdate(tx, employeeId);
      if (!employee) throw errors.notFound();
      const all = await this.repo.assignmentsForUpdate(tx, employeeId);
      const target = all.find((a) => a.id === assignmentId);
      if (!target) throw errors.notFound();
      if (!employeeRules.canEndDate(target, input.effective_to, this.clock.today()))
        throw bad('effective_to', 'Cannot end this assignment.');
      const saved = await this.repo.endDateAssignment(tx, assignmentId, input.effective_to);
      await this.writeAudit(
        tx,
        EMPLOYEE_EVENTS.assignmentEnded,
        assignmentId,
        { employee_id: employeeId },
        actor,
        null,
      );
      return saved;
    });
  }

  private async requireLocationAndPosition(
    tx: Transaction,
    locationId: string,
    positionId: string,
  ): Promise<void> {
    if (!(await this.repo.locationActive(tx, locationId)))
      throw bad('location_id', 'Unknown location.');
    if (!(await this.repo.positionActive(tx, positionId)))
      throw bad('position_id', 'Unknown position.');
  }

  /** Locks the row; NOT_FOUND when missing, CONFLICT (with the current record) for a stale version. */
  /** What a person merge would do with the employee of the merged-away person (FS-35 L4). */
  async planPersonLink(
    tx: Transaction,
    fromPersonId: string,
    intoPersonId: string,
  ): Promise<'none' | 'move' | 'refuse'> {
    if ((await this.repo.employeeOfPerson(tx, fromPersonId)) === null) return 'none';
    return (await this.repo.employeeOfPerson(tx, intoPersonId)) === null ? 'move' : 'refuse';
  }

  /**
   * Moves the employee of the merged-away person to the survivor inside the caller's transaction. The employee row,
   * its assignments and its history stay; only `person_id` changes, with one history row and one audit row.
   */
  async movePersonLink(
    tx: Transaction,
    fromPersonId: string,
    intoPersonId: string,
    actor: Actor,
    reason: string | null,
  ): Promise<boolean> {
    const employeeId = await this.repo.employeeOfPerson(tx, fromPersonId);
    if (employeeId === null) return false;
    const old = await this.repo.getForUpdate(tx, employeeId);
    if (!old) return false;
    const saved = await this.repo.update(
      tx,
      employeeId,
      old.row_version,
      { person_id: intoPersonId },
      actor.userId,
    );
    const fields = await this.writeHistory(tx, old, saved, actor);
    await this.writeAudit(
      tx,
      EMPLOYEE_EVENTS.personLinkMoved,
      employeeId,
      { fields },
      actor,
      reason,
    );
    return true;
  }

  private async lockedFor(tx: Transaction, id: string, rowVersion: number): Promise<EmployeeRow> {
    const row = await this.repo.getForUpdate(tx, id);
    if (!row) throw errors.notFound();
    if (row.row_version !== rowVersion) throw errors.conflict(row);
    return row;
  }

  /** One record_history row per changed field (ENT-022 History F). Returns the changed field names. */
  private async writeHistory(
    tx: Transaction,
    old: EmployeeRow,
    now: EmployeeRow,
    actor: Actor,
  ): Promise<string[]> {
    const changes: FieldChange[] = [];
    for (const f of HISTORY_FIELDS) {
      if (old[f] === now[f]) continue;
      changes.push({
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: ENTITY,
        recordId: now.id,
        field: f,
        oldValue: old[f],
        newValue: now[f],
        userId: actor.userId,
      });
    }
    await this.history.writeFields(tx, changes);
    return changes.map((c) => c.field);
  }

  /** Audit rows carry ids and field names only; the employee's values never go in. */
  private async writeAudit(
    tx: Transaction,
    action: string,
    recordId: string,
    detail: Record<string, unknown> | null,
    actor: Actor,
    reason: string | null,
  ): Promise<void> {
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action,
      entity: action.startsWith('EMPLOYEE.ASSIGNMENT') ? ASSIGNMENT_ENTITY : ENTITY,
      recordId,
      oldValue: null,
      newValue: detail,
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason,
    });
  }
}
