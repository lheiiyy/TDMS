import { errors, importRules, masterImportRules } from '@tdms/shared';
import type { Transaction } from '../../database/transaction.js';
import type {
  CreatedRecord,
  ImportActor,
  ImporterPort,
  NaturalKey,
  RowCheck,
} from '../importer.port.js';
import type { MasterImportRepository, MasterTable } from '../master-import.repository.js';

type Raw = Readonly<Record<string, string>>;

/**
 * Shared shape of the five FS-32 importers (plan T3). A subclass names its kind, its target table and what it needs
 * beyond the shared row rules: `lookups` reads the database for the row's references and natural key (a dry run runs
 * it and writes nothing), `write` creates the record through the owning service's `createIn` (S3).
 */
export abstract class MasterImporter implements ImporterPort {
  abstract readonly kind: importRules.MasterImportKind;
  protected abstract readonly table: MasterTable;

  protected constructor(protected readonly repo: MasterImportRepository) {}

  get columns(): readonly string[] {
    return masterImportRules.CONTRACTS[this.kind].required;
  }
  get optionalColumns(): readonly string[] {
    return masterImportRules.CONTRACTS[this.kind].optional;
  }

  /** Database checks of a row that passed the shared rules; returns problems by CSV column. */
  protected abstract lookups(
    row: masterImportRules.MasterRowCheck,
    tx: Transaction,
  ): Promise<importRules.RowError[]>;

  /** Creates the record inside the commit transaction. `row.body` is the checked service body. */
  protected abstract write(
    row: masterImportRules.MasterRowCheck,
    actor: ImportActor,
    tx: Transaction,
  ): Promise<CreatedRecord>;

  /** The natural keys of the row inside one file, to catch two rows that would take the same name. */
  abstract naturalKeys(raw: Raw): NaturalKey[];

  async validate(raw: Raw, tx: Transaction): Promise<RowCheck> {
    const row = masterImportRules.checkMasterRow(this.kind, raw);
    if (row.errors.length > 0) return { legacyRef: row.legacyRef, errors: row.errors };
    // S2 A: a row whose `legacy_ref` already made a record is "unchanged"; its name is of course taken, by that record.
    const key = row.legacyRef === null ? null : importRules.legacyRefKey(this.kind, row.legacyRef);
    if (key !== null && (await this.findExisting(key, tx)) !== null)
      return { legacyRef: row.legacyRef, errors: [] };
    return { legacyRef: row.legacyRef, errors: await this.lookups(row, tx) };
  }

  findExisting(legacyKey: string, tx: Transaction): Promise<CreatedRecord | null> {
    return this.repo.createdRecord(tx, legacyKey, this.table);
  }

  async create(
    raw: Raw,
    ctx: { legacyKey: string; actor: ImportActor },
    tx: Transaction,
  ): Promise<CreatedRecord> {
    const row = masterImportRules.checkMasterRow(this.kind, raw);
    // The row passed the dry run; a change since then (a brand deactivated, a name taken by hand) is refused here
    // by the same checks, and the whole batch rolls back.
    const problems = row.errors.length > 0 ? row.errors : await this.lookups(row, tx);
    if (problems.length > 0 || row.body === null)
      throw errors.validation(
        problems.map((p) => ({ path: p.field, code: p.code, message: 'Not an allowed value.' })),
      );
    return this.write(row, ctx.actor, tx);
  }
}

export const lower = (v: string | null): string => (v ?? '').trim().toLowerCase();
