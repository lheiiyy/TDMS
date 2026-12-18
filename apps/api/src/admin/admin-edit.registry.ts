import { Injectable } from '@nestjs/common';
import type { Transaction } from '../database/transaction.js';

/** A record as the owning entity loads it for a correction. */
export interface EditableRecord {
  /** The current values of the editable fields (also used as `current` of a CONFLICT). */
  values: Record<string, unknown>;
  rowVersion: number;
  /** The business date (yyyy-mm-dd) that puts the record in a month, or null when it belongs to no month. */
  businessDate: string | null;
}

/**
 * An entity that Admin may correct. The owning slice implements and registers it (DATA-MODEL section 13:
 * through the owning service only), so admin.edit never touches another module's table and never bypasses
 * that entity's validation. FS-23 registers no production entity (plan L2).
 */
export interface AdminEditable {
  /** The table name; the `entity` of the request and of the audit row. */
  readonly entity: string;
  /** The owning schema: returns the checked changes or throws VALIDATION. Unknown or locked fields are refused here. */
  check(changes: Record<string, unknown>): Record<string, unknown>;
  /** Loads the record inside the transaction; null when it does not exist (or is out of scope). */
  load(tx: Transaction, id: string): Promise<EditableRecord | null>;
  /** Saves the checked changes with `row_version` plus 1 in one statement; the new version, or null when `rowVersion` is stale. */
  save(
    tx: Transaction,
    id: string,
    rowVersion: number,
    changes: Record<string, unknown>,
  ): Promise<number | null>;
}

/** The entities Admin may correct. An entity that is not registered is refused with VALIDATION. */
@Injectable()
export class AdminEditRegistry {
  private readonly entries = new Map<string, AdminEditable>();

  register(editable: AdminEditable): void {
    if (this.entries.has(editable.entity))
      throw new Error(`Admin edit entity already registered: ${editable.entity}`);
    this.entries.set(editable.entity, editable);
  }

  get(entity: string): AdminEditable | undefined {
    return this.entries.get(entity);
  }
}
