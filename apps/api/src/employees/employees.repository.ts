import { Injectable } from '@nestjs/common';
import { scope as scopes } from '@tdms/shared';
import { BaseRepository } from '../database/base.repository.js';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** The employee as the API returns it (API-CONTRACT section 1.5: listed fields only, no star). */
export interface EmployeeRow {
  id: string;
  person_id: string;
  hr_employee_no: string;
  location_id: string;
  position_id: string;
  employment_type: string | null;
  agency_name: string | null;
  status: 'active' | 'deactivated';
  date_hired: string | null;
  regularization_date: string | null;
  date_separated: string | null;
  legacy_ref: string | null;
  row_version: number;
  created_at: string;
  updated_at: string;
}

export interface AssignmentRow {
  id: string;
  employee_id: string;
  location_id: string;
  position_id: string;
  effective_from: string;
  effective_to: string | null;
  reason: string | null;
  created_at: string;
}

const EMPLOYEE_COLUMNS = [
  'id',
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
  'row_version',
  'created_at',
  'updated_at',
] as const;
const ASSIGNMENT_COLUMNS =
  'id, employee_id, location_id, position_id, effective_from, effective_to, reason, created_at';
const SELECT = EMPLOYEE_COLUMNS.join(', ');
const DATE_FIELDS = ['date_hired', 'regularization_date', 'date_separated'] as const;

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const day = (v: unknown): string | null =>
  v === null || v === undefined
    ? null
    : v instanceof Date
      ? v.toISOString().slice(0, 10)
      : String(v);

function toEmployee(r: Record<string, unknown>): EmployeeRow {
  return {
    id: r.id as string,
    person_id: r.person_id as string,
    hr_employee_no: r.hr_employee_no as string,
    location_id: r.location_id as string,
    position_id: r.position_id as string,
    employment_type: (r.employment_type as string | null) ?? null,
    agency_name: (r.agency_name as string | null) ?? null,
    status: r.status as 'active' | 'deactivated',
    date_hired: day(r.date_hired),
    regularization_date: day(r.regularization_date),
    date_separated: day(r.date_separated),
    legacy_ref: (r.legacy_ref as string | null) ?? null,
    row_version: r.row_version as number,
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  };
}

function toAssignment(r: Record<string, unknown>): AssignmentRow {
  return {
    id: r.id as string,
    employee_id: r.employee_id as string,
    location_id: r.location_id as string,
    position_id: r.position_id as string,
    effective_from: day(r.effective_from)!,
    effective_to: day(r.effective_to),
    reason: (r.reason as string | null) ?? null,
    created_at: iso(r.created_at),
  };
}

/** Employees are organisation-wide: no owner and no store column, so only the `all` scope applies. */
function assertAllScope(scope: scopes.Scope): void {
  scopes.assertScope(scope);
  if (scope.kind !== 'all')
    throw new Error('employees has no owner or store column; only the all scope can be applied.');
}

export interface NewEmployee {
  id: string;
  person_id: string;
  hr_employee_no: string;
  location_id: string;
  position_id: string;
  employment_type: string | null;
  agency_name: string | null;
  date_hired: string | null;
  regularization_date: string | null;
  date_separated: string | null;
  legacy_ref: string | null;
}

/** The only place with SQL on `employees` and `employee_assignments` (layers). Built on the FS-09 base repository. */
@Injectable()
export class EmployeesRepository extends BaseRepository {
  /** One page in id order (cursor mode): active employees only unless `includeInactive`. */
  async listPage(
    tx: Transaction,
    scope: scopes.Scope,
    options: { includeInactive: boolean; after: string | null; limit: number },
  ): Promise<EmployeeRow[]> {
    assertAllScope(scope);
    assertTransaction(tx, 'EmployeesRepository.listPage');
    if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 201)
      throw new Error('listPage needs a limit of 1 to 201.');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${SELECT} from employees
       where ($1::boolean or status = 'active') and ($2::text is null or id > $2)
       order by id limit $3`,
      options.includeInactive,
      options.after,
      options.limit,
    );
    return rows.map(toEmployee);
  }

  async findById(tx: Transaction, scope: scopes.Scope, id: string): Promise<EmployeeRow | null> {
    assertAllScope(scope);
    const found = await this.findInScope(tx, 'employees', id, scope, EMPLOYEE_COLUMNS);
    return found ? toEmployee(found) : null;
  }

  /** Reads one employee and locks it until the transaction ends. */
  async getForUpdate(tx: Transaction, id: string): Promise<EmployeeRow | null> {
    assertTransaction(tx, 'EmployeesRepository.getForUpdate');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${SELECT} from employees where id = $1 for update`,
      id,
    );
    return rows[0] ? toEmployee(rows[0]) : null;
  }

  /** Serialises writers of the same key (HR number or person), so the uniqueness checks cannot race. */
  async lockKey(tx: Transaction, key: string): Promise<void> {
    assertTransaction(tx, 'EmployeesRepository.lockKey');
    await tx.$executeRawUnsafe(`select pg_advisory_xact_lock(hashtext($1))`, key);
  }

  /** The id of the active employee that holds the HR number (compared exactly), or null. */
  async activeHolderOfHrNumber(tx: Transaction, hrNumber: string): Promise<string | null> {
    assertTransaction(tx, 'EmployeesRepository.activeHolderOfHrNumber');
    const rows = await tx.$queryRawUnsafe<{ id: string }[]>(
      `select id from employees where hr_employee_no = $1 and status = 'active'`,
      hrNumber,
    );
    return rows[0]?.id ?? null;
  }

  /** FS-38 (read only): the active employee that holds the HR number, with the person's id and name, or null. */
  async holderIdentity(
    tx: Transaction,
    hrNumber: string,
  ): Promise<{
    employee_id: string;
    person_id: string;
    first_name: string;
    last_name: string;
  } | null> {
    assertTransaction(tx, 'EmployeesRepository.holderIdentity');
    const rows = await tx.$queryRawUnsafe<
      { employee_id: string; person_id: string; first_name: string; last_name: string }[]
    >(
      `select e.id as employee_id, e.person_id, p.first_name, p.last_name
       from employees e join persons p on p.id = e.person_id
       where e.hr_employee_no = $1 and e.status = 'active'`,
      hrNumber,
    );
    return rows[0] ?? null;
  }

  /** FS-38 (read only): the active holders of these HR numbers in one query, keyed by the number as stored. */
  async holderIdentities(
    tx: Transaction,
    hrNumbers: readonly string[],
  ): Promise<Map<string, { person_id: string; first_name: string; last_name: string }>> {
    assertTransaction(tx, 'EmployeesRepository.holderIdentities');
    const out = new Map<string, { person_id: string; first_name: string; last_name: string }>();
    if (hrNumbers.length === 0) return out;
    const rows = await tx.$queryRaw<
      { hr_employee_no: string; person_id: string; first_name: string; last_name: string }[]
    >`select e.hr_employee_no, e.person_id, p.first_name, p.last_name
      from employees e join persons p on p.id = e.person_id
      where e.hr_employee_no = any(${hrNumbers as string[]}) and e.status = 'active'`;
    for (const r of rows) out.set(r.hr_employee_no, r);
    return out;
  }

  /**
   * FS-38 (read only): how many active employees with an open assignment at the location have this normalised name
   * (first and last name; trimmed, inner spaces collapsed, case ignored: the same rule as `normaliseName`).
   */
  async countNameAtLocation(
    tx: Transaction,
    locationId: string,
    first: string,
    last: string,
  ): Promise<number> {
    assertTransaction(tx, 'EmployeesRepository.countNameAtLocation');
    const norm = (c: string): string => `lower(regexp_replace(btrim(${c}), '\\s+', ' ', 'g'))`;
    const rows = await tx.$queryRawUnsafe<{ n: number }[]>(
      `with m as materialized (
         select p.id from persons p
         where ${norm('p.first_name')} = $2 and ${norm('p.last_name')} = $3
       )
       select count(distinct e.id)::int as n
       from m
       join employees e on e.person_id = m.id
       join employee_assignments a on a.employee_id = e.id and a.effective_to is null
       where e.status = 'active' and a.location_id = $1`,
      locationId,
      first,
      last,
    );
    return rows[0]?.n ?? 0;
  }

  /** The id of the employee of a person (any status), or null: one employee per person. */
  async employeeOfPerson(tx: Transaction, personId: string): Promise<string | null> {
    assertTransaction(tx, 'EmployeesRepository.employeeOfPerson');
    const rows = await tx.$queryRawUnsafe<{ id: string }[]>(
      `select id from employees where person_id = $1`,
      personId,
    );
    return rows[0]?.id ?? null;
  }

  /** The person row state an employee may be linked to; locked so it cannot be merged away meanwhile. */
  async personState(
    tx: Transaction,
    personId: string,
  ): Promise<{ is_active: boolean; merged_into_id: string | null } | null> {
    assertTransaction(tx, 'EmployeesRepository.personState');
    const rows = await tx.$queryRawUnsafe<{ is_active: boolean; merged_into_id: string | null }[]>(
      `select is_active, merged_into_id from persons where id = $1 for share`,
      personId,
    );
    return rows[0] ?? null;
  }

  /** True when the location exists and is active. */
  async locationActive(tx: Transaction, id: string): Promise<boolean> {
    assertTransaction(tx, 'EmployeesRepository.locationActive');
    const rows = await tx.$queryRawUnsafe<unknown[]>(
      `select 1 from locations where id = $1 and status = 'active'`,
      id,
    );
    return rows.length > 0;
  }

  /** True when the position exists and is active. */
  async positionActive(tx: Transaction, id: string): Promise<boolean> {
    assertTransaction(tx, 'EmployeesRepository.positionActive');
    const rows = await tx.$queryRawUnsafe<unknown[]>(
      `select 1 from positions where id = $1 and status = 'active'`,
      id,
    );
    return rows.length > 0;
  }

  async insert(tx: Transaction, row: NewEmployee, userId: string | null): Promise<EmployeeRow> {
    assertTransaction(tx, 'EmployeesRepository.insert');
    await tx.$executeRawUnsafe(
      `insert into employees (id, person_id, hr_employee_no, location_id, position_id, employment_type, agency_name,
         date_hired, regularization_date, date_separated, legacy_ref, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::date, $10::date, $11, $12, $12)`,
      row.id,
      row.person_id,
      row.hr_employee_no,
      row.location_id,
      row.position_id,
      row.employment_type,
      row.agency_name,
      row.date_hired,
      row.regularization_date,
      row.date_separated,
      row.legacy_ref,
      userId,
    );
    return (await this.getForUpdate(tx, row.id))!;
  }

  /** Optimistic update through `updateVersioned`: row_version +1, CONFLICT with the current row when stale. */
  async update(
    tx: Transaction,
    id: string,
    expectedVersion: number,
    changes: Record<string, unknown>,
    userId: string | null,
  ): Promise<EmployeeRow> {
    const written = { ...changes };
    for (const f of DATE_FIELDS)
      if (f in written && written[f] !== null)
        written[f] = new Date(`${written[f] as string}T00:00:00Z`);
    await this.updateVersioned(
      tx,
      'employees',
      id,
      expectedVersion,
      { ...written, updated_by: userId },
      EMPLOYEE_COLUMNS,
      { stampUpdatedAt: true },
    );
    return (await this.getForUpdate(tx, id))!;
  }

  async assignmentsOf(tx: Transaction, employeeId: string): Promise<AssignmentRow[]> {
    assertTransaction(tx, 'EmployeesRepository.assignmentsOf');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${ASSIGNMENT_COLUMNS} from employee_assignments where employee_id = $1 order by effective_from, id`,
      employeeId,
    );
    return rows.map(toAssignment);
  }

  /** The assignments of the employee, locked (the employee row is locked first by the caller). */
  async assignmentsForUpdate(tx: Transaction, employeeId: string): Promise<AssignmentRow[]> {
    assertTransaction(tx, 'EmployeesRepository.assignmentsForUpdate');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${ASSIGNMENT_COLUMNS} from employee_assignments where employee_id = $1 order by effective_from, id for update`,
      employeeId,
    );
    return rows.map(toAssignment);
  }

  async insertAssignment(
    tx: Transaction,
    row: {
      id: string;
      employee_id: string;
      location_id: string;
      position_id: string;
      effective_from: string;
      reason: string | null;
    },
    userId: string | null,
  ): Promise<AssignmentRow> {
    assertTransaction(tx, 'EmployeesRepository.insertAssignment');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `insert into employee_assignments (id, employee_id, location_id, position_id, effective_from, reason, created_by)
       values ($1, $2, $3, $4, $5::date, $6, $7) returning ${ASSIGNMENT_COLUMNS}`,
      row.id,
      row.employee_id,
      row.location_id,
      row.position_id,
      row.effective_from,
      row.reason,
      userId,
    );
    return toAssignment(rows[0]!);
  }

  async endDateAssignment(tx: Transaction, id: string, to: string): Promise<AssignmentRow> {
    assertTransaction(tx, 'EmployeesRepository.endDateAssignment');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `update employee_assignments set effective_to = $2::date where id = $1 returning ${ASSIGNMENT_COLUMNS}`,
      id,
      to,
    );
    return toAssignment(rows[0]!);
  }
}
