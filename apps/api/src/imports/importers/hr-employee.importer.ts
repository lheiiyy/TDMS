import { Injectable } from '@nestjs/common';
import { errors, hrMasterlistRules as hr, importRules, personRules } from '@tdms/shared';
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

/** What the importer decided for one row, read from the database (never stored): used by validate, create and the report. */
export type HrRowOutcome =
  | { kind: 'invalid'; errors: importRules.RowError[] }
  | { kind: 'matched'; personId: string }
  | { kind: 'create' };

/**
 * FS-38: the HR masterlist importer (kind `hr_employee`). One row is one employee: a person and an employee, never a
 * sign-in account. Matching (plan L(d) option A): the framework key `legacy_ref` first; then the HR number; then the
 * D006 duplicate check by name and mobile and by name and store. A same-name HR number holder is `matched`: the row
 * is recorded and nothing is written. An ambiguous row is rejected with a review code and never written or merged.
 * Existing records are never updated. Every write goes through the owning services' `createIn` inside the
 * framework's commit transaction, so audit and history rows commit or roll back with the row.
 */
@Injectable()
export class HrEmployeeImporter implements ImporterPort {
  readonly kind = 'hr_employee' as const;
  readonly columns = hr.REQUIRED_COLUMNS;
  readonly optionalColumns = hr.OPTIONAL_COLUMNS;
  readonly refusedColumns = hr.REFUSED_COLUMNS;
  /** An unknown column (for example `temp_password`) is refused at upload, so no account data reaches `import_rows.raw`. */
  readonly strictColumns = true;

  constructor(
    private readonly repo: MasterImportRepository,
    private readonly persons: PersonsService,
    private readonly employees: EmployeesService,
    private readonly clock: Clock,
  ) {}

  naturalKeys(raw: Raw): NaturalKey[] {
    return hr.fileKeys(raw);
  }

  async validate(raw: Raw, tx: Transaction): Promise<RowCheck> {
    const row = hr.checkHrRow(raw);
    if (row.errors.length > 0) return { legacyRef: row.legacyRef, errors: row.errors };
    const key = row.legacyRef === null ? null : importRules.legacyRefKey(this.kind, row.legacyRef);
    if (key !== null && (await this.findExisting(key, tx)) !== null)
      return { legacyRef: row.legacyRef, errors: [] };
    const outcome = await this.decide(row, tx);
    return {
      legacyRef: row.legacyRef,
      errors: outcome.kind === 'invalid' ? outcome.errors : [],
    };
  }

  findExisting(legacyKey: string, tx: Transaction): Promise<CreatedRecord | null> {
    return this.repo.createdRecord(tx, legacyKey, 'persons');
  }

  private async decide(row: hr.HrRowCheck, tx: Transaction): Promise<HrRowOutcome> {
    const person = row.person!;
    const employee = row.employee!;
    const bad = await this.employees.referenceProblem(
      tx,
      employee.location_id,
      employee.position_id,
    );
    const found: importRules.RowError[] = [];
    if (bad === 'location_id') found.push({ field: 'location_ref', code: 'VALUE' });
    if (bad === 'position_id') found.push({ field: 'position_ref', code: 'VALUE' });
    if (employee.date_hired !== null && employee.date_hired > this.clock.today())
      found.push({ field: 'date_hired', code: 'RANGE' });
    if (found.length > 0) return { kind: 'invalid', errors: found };

    const holder = await this.employees.holderIdentity(tx, employee.hr_employee_no);
    const mobileMatches =
      holder === null ? (await this.persons.possibleDuplicateIds(tx, person)).length : 0;
    const storeMatches =
      holder === null && mobileMatches === 0
        ? await this.employees.countNameAtLocation(
            tx,
            employee.location_id,
            personRules.normaliseName(person.first_name),
            personRules.normaliseName(person.last_name),
          )
        : 0;
    const decision = hr.decideMatch(person, { holder, mobileMatches, storeMatches });
    if (decision.outcome === 'matched') return { kind: 'matched', personId: decision.personId };
    if (decision.outcome === 'review') return { kind: 'invalid', errors: [decision.error] };
    return { kind: 'create' };
  }

  async create(
    raw: Raw,
    ctx: { legacyKey: string; actor: ImportActor },
    tx: Transaction,
  ): Promise<CreatedRecord> {
    const row = hr.checkHrRow(raw);
    // The row passed the dry run; a change since then is refused here by the same checks, and the batch rolls back.
    const outcome: HrRowOutcome =
      row.errors.length > 0 ? { kind: 'invalid', errors: row.errors } : await this.decide(row, tx);
    if (outcome.kind === 'invalid' || row.person === null || row.employee === null)
      throw errors.validation(
        (outcome.kind === 'invalid' ? outcome.errors : []).map((p) => ({
          path: p.field,
          code: p.code,
          message: 'Not an allowed value.',
        })),
      );
    // Matched: the person and employee already exist with this HR number and name. Nothing is written or updated;
    // the row keeps the matched person as its record, so a re-run of the same `legacy_ref` is unchanged.
    if (outcome.kind === 'matched')
      return {
        type: 'persons',
        id: outcome.personId,
        note: { field: 'hr_employee_no', code: hr.MATCHED_NOTE },
      };
    const person = await this.persons.createIn(
      tx,
      { ...row.person, confirm_not_duplicate: false },
      ctx.actor,
    );
    await this.employees.createIn(
      tx,
      { ...row.employee, person_id: person.id, legacy_ref: row.legacyRef },
      ctx.actor,
    );
    return { type: 'persons', id: person.id };
  }

  /**
   * Created and matched counts for the report (FS-38). Reads only, no per-row query. A committed row says what the
   * commit did (the `MATCHED` note written in the commit transaction), so a report signed after the commit never
   * changes. A `valid` row is counted from one read of the HR numbers it carries: it is matched when an active
   * employee holds the number (the dry run already refused a holder with another name), otherwise it will be created.
   */
  async tally(
    rows: readonly {
      raw: Raw;
      row_status: string;
      errors: readonly importRules.RowError[];
      created_record_id: string | null;
    }[],
    tx: Transaction,
  ): Promise<{ created: number; matched: number }> {
    let created = 0;
    let matched = 0;
    for (const r of rows)
      if (r.row_status === 'committed' && r.created_record_id !== null) {
        if (r.errors.some((e) => e.code === hr.MATCHED_NOTE)) matched++;
        else created++;
      }
    const open = rows.filter((r) => r.row_status === 'valid');
    if (open.length === 0) return { created, matched };
    const holders = await this.employees.holderIdentities(
      tx,
      open.map((r) => r.raw.hr_employee_no ?? ''),
    );
    for (const r of open) {
      const h = holders.get(r.raw.hr_employee_no ?? '');
      if (
        h !== undefined &&
        hr.sameName(h, {
          first_name: r.raw.first_name ?? '',
          last_name: r.raw.last_name ?? '',
        })
      )
        matched++;
      else created++;
    }
    return { created, matched };
  }
}
