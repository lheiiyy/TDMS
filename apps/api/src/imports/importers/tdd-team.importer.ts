import { Injectable } from '@nestjs/common';
import { errors, importRules, tddTeamRules } from '@tdms/shared';
import { UsersAdminService } from '../../admin/users-admin.service.js';
import type { Transaction } from '../../database/transaction.js';
import { EmployeesService } from '../../employees/employees.service.js';
import { PersonsService } from '../../persons/persons.service.js';
import { Clock } from '../../settings/clock.port.js';
import type {
  CreatedRecord,
  ImportActor,
  ImporterPort,
  NaturalKey,
  RowCheck,
} from '../importer.port.js';
import { MasterImportRepository } from '../master-import.repository.js';

type Raw = Readonly<Record<string, string>>;

/**
 * FS-37: the TDD team importer (kind `tdd_team`). One row is one team member: a person, an employee and, when the
 * row names a `user_role`, a sign-in account. The importer only checks and sequences; every write goes through the
 * owning service's `createIn` (persons, employees, users administration) inside the framework's commit transaction,
 * so audit and history rows commit or roll back with the row.
 *
 * The record kept for the idempotency key is the person (`import_rows.created_record_type = 'persons'`); the
 * employee carries the row's `legacy_ref` as well. A possible duplicate person (D006) is rejected with
 * `POSSIBLE_DUPLICATE` and never merged or overridden; the matches are read with the existing duplicate check.
 * A temporary password is made only for a new account, returned in memory as the record's secret, and never stored,
 * logged or audited here.
 */
@Injectable()
export class TddTeamImporter implements ImporterPort {
  readonly kind = 'tdd_team' as const;
  readonly columns = tddTeamRules.REQUIRED_COLUMNS;
  readonly optionalColumns = tddTeamRules.OPTIONAL_COLUMNS;

  constructor(
    private readonly repo: MasterImportRepository,
    private readonly persons: PersonsService,
    private readonly employees: EmployeesService,
    private readonly users: UsersAdminService,
    private readonly clock: Clock,
  ) {}

  naturalKeys(raw: Raw): NaturalKey[] {
    return tddTeamRules.fileKeys(raw);
  }

  async validate(raw: Raw, tx: Transaction): Promise<RowCheck> {
    const row = tddTeamRules.checkTddRow(raw);
    if (row.errors.length > 0) return { legacyRef: row.legacyRef, errors: row.errors };
    // A row whose `legacy_ref` already made a record is "unchanged" (FS-31 rule); its HR number is held by that record.
    const key = row.legacyRef === null ? null : importRules.legacyRefKey(this.kind, row.legacyRef);
    if (key !== null && (await this.findExisting(key, tx)) !== null)
      return { legacyRef: row.legacyRef, errors: [] };
    return { legacyRef: row.legacyRef, errors: await this.lookups(row, tx) };
  }

  findExisting(legacyKey: string, tx: Transaction): Promise<CreatedRecord | null> {
    return this.repo.createdRecord(tx, legacyKey, 'persons');
  }

  /** Database checks of a row that passed the shared rules; one problem per column, in column order. */
  private async lookups(
    row: tddTeamRules.TddRowCheck,
    tx: Transaction,
  ): Promise<importRules.RowError[]> {
    const person = row.person!;
    const employee = row.employee!;
    const found: importRules.RowError[] = [];
    const bad = await this.employees.referenceProblem(
      tx,
      employee.location_id,
      employee.position_id,
    );
    if (bad === 'location_id') found.push({ field: 'location_ref', code: 'VALUE' });
    if (bad === 'position_id') found.push({ field: 'position_ref', code: 'VALUE' });
    if (employee.date_hired !== null && employee.date_hired > this.clock.today())
      found.push({ field: 'date_hired', code: 'RANGE' });
    if ((await this.employees.activeHolderOfHrNumber(tx, employee.hr_employee_no)) !== null)
      found.push({ field: 'hr_employee_no', code: 'DUPLICATE' });
    if (row.user !== null) {
      const taken = await this.users.takenIn(tx, employee.hr_employee_no, row.user.short_name);
      if (taken.employeeNo && !found.some((f) => f.field === 'hr_employee_no'))
        found.push({ field: 'hr_employee_no', code: 'DUPLICATE' });
      if (taken.shortName) found.push({ field: 'short_name', code: 'DUPLICATE' });
    }
    const matches = await this.persons.possibleDuplicateIds(tx, person);
    if (matches.length > 0) found.push({ field: 'mobile', code: 'POSSIBLE_DUPLICATE' });
    return found;
  }

  async create(
    raw: Raw,
    ctx: { legacyKey: string; actor: ImportActor },
    tx: Transaction,
  ): Promise<CreatedRecord> {
    const row = tddTeamRules.checkTddRow(raw);
    // The row passed the dry run; a change since then (an HR number taken, a duplicate person added) is refused here
    // by the same checks, and the whole batch rolls back.
    const problems = row.errors.length > 0 ? row.errors : await this.lookups(row, tx);
    if (problems.length > 0 || row.person === null || row.employee === null)
      throw errors.validation(
        problems.map((p) => ({ path: p.field, code: p.code, message: 'Not an allowed value.' })),
      );
    const actor = ctx.actor;
    const person = await this.persons.createIn(
      tx,
      { ...row.person, confirm_not_duplicate: false },
      actor,
    );
    await this.employees.createIn(
      tx,
      { ...row.employee, person_id: person.id, legacy_ref: row.legacyRef },
      actor,
    );
    if (row.user === null) return { type: 'persons', id: person.id };
    const credential = await this.users.newTemporaryCredential();
    const account = await this.users.createIn(
      tx,
      {
        hrEmployeeNo: row.employee.hr_employee_no,
        shortName: row.user.short_name,
        roleCode: row.user.role_code,
        reason: '',
      },
      credential.hash,
      actor,
      person.id,
    );
    return {
      type: 'persons',
      id: person.id,
      secret: { userId: account.id, temporaryPassword: credential.password },
    };
  }
}
