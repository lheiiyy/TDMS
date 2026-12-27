import { Injectable } from '@nestjs/common';
import type { importRules } from '@tdms/shared';
import type { Transaction } from '../database/transaction.js';

/** The signed-in user who commits: the owning service writes with this user's authority (WORKFLOWS rule 6, SL-12). */
export interface ImportActor {
  userId: string;
  hrEmployeeNo: string;
  roleCode: string;
}

export interface RowCheck {
  /** The source system's own reference for the row (every imported row carries one); null when the row has none. */
  legacyRef: string | null;
  /** Problems found, by column and stable code. Never the cell values. */
  errors: importRules.RowError[];
}

/** A value that must be unique inside one file (for example a brand code); `field` is the CSV column to flag. */
export interface NaturalKey {
  field: string;
  /** The code flagged on the later row; default `DUPLICATE`. FS-38 uses `POSSIBLE_DUPLICATE` (a review item). */
  code?: string;
  key: string;
}

export interface CreatedRecord {
  type: string;
  id: string;
  /**
   * A one-time secret made by the create (FS-37: a temporary password). It lives in memory for the commit request and
   * is shown once in the commit response; the framework never writes it to a row, the summary, an audit row or a log.
   */
  secret?: OneTimeSecret;
  /**
   * FS-38: a note kept on the committed row (a stable field and code, never a cell value). The HR importer sets it on
   * a matched row (nothing was written), so the signed report is fixed at commit and never inferred afterwards.
   */
  note?: importRules.RowError;
}

export interface OneTimeSecret {
  userId: string;
  temporaryPassword: string;
}

/**
 * One importer per kind (FS-31; FS-32 and FS-37 add the real ones). The framework owns batches, rows, review, the
 * dry run, the `legacy_ref` lookup, the backup and the transaction; an importer owns the field rules and the write
 * to the target record, which it makes only through its owning service.
 */
export interface ImporterPort {
  readonly kind: importRules.ImportKind;
  /** Columns the file must have (checked once at upload). */
  readonly columns: readonly string[];
  /** Columns read when the file has them (FS-32); a missing optional column is not an upload error. */
  readonly optionalColumns?: readonly string[];
  /** Columns the file must NOT have (FS-38: an account column); a file with one is refused at upload (`NOT_ALLOWED`). */
  readonly refusedColumns?: readonly string[];
  /** FS-38: when true, a column that is neither required nor optional is refused at upload (`NOT_ALLOWED`). */
  readonly strictColumns?: boolean;
  /**
   * Keys that must be unique among the rows of one file besides `legacy_ref` (FS-32: the code and name a master
   * record is unique by). The framework flags the later row with `DUPLICATE` on `field`. Pure, reads no database.
   */
  naturalKeys?(raw: Readonly<Record<string, string>>): NaturalKey[];
  /**
   * FS-38: splits the rows that make (or made) a record into created and matched (a matched row is recorded without a
   * write), for the signed reconciliation report. Reads only; given the batch's `valid` and `committed` rows.
   */
  tally?(
    rows: readonly {
      raw: Readonly<Record<string, string>>;
      row_status: string;
      errors: readonly importRules.RowError[];
      created_record_id: string | null;
    }[],
    tx: Transaction,
  ): Promise<{ created: number; matched: number }>;
  /** Validates one row's raw text values. Reads only; a dry run runs this and nothing else. */
  validate(raw: Readonly<Record<string, string>>, tx: Transaction): Promise<RowCheck>;
  /** The record already created for this `legacy_ref` key (`<kind>:<ref>`), or null. Reads only. */
  findExisting(legacyKey: string, tx: Transaction): Promise<CreatedRecord | null>;
  /** Creates the target record inside the commit transaction, with the acting user. */
  create(
    raw: Readonly<Record<string, string>>,
    ctx: { legacyKey: string; actor: ImportActor },
    tx: Transaction,
  ): Promise<CreatedRecord>;
}

/** The importers that are installed. Empty in FS-31 (only tests register one); a module registers its importer at start. */
@Injectable()
export class ImporterRegistry {
  private readonly byKind = new Map<string, ImporterPort>();

  register(importer: ImporterPort): void {
    if (this.byKind.has(importer.kind))
      throw new Error(`An importer for ${importer.kind} is already registered.`);
    this.byKind.set(importer.kind, importer);
  }

  get(kind: string): ImporterPort | null {
    return this.byKind.get(kind) ?? null;
  }

  /** Removes an importer (tests only). */
  unregister(kind: string): void {
    this.byKind.delete(kind);
  }
}
