import { Injectable } from '@nestjs/common';
import type { Transaction } from '../database/transaction.js';

/** A record as the owning entity loads it for a delete: the whole row, as columns. */
export interface DeletableRecord {
  /** Every column of the row (the Recycle bin snapshot; ENT-116). */
  row: Record<string, unknown>;
  rowVersion: number;
}

/**
 * An entity that Admin may delete to the Recycle bin and restore. The owning slice implements and registers it
 * (DATA-MODEL section 13: through the owning service only), so admin.delete never touches another module's
 * table and never skips that module's reference check. FS-24 registers no production entity (plan L2).
 */
export interface AdminDeletable {
  /** The table name; the `entity` of the request, the audit row and `recycle_bin.table_name`. */
  readonly entity: string;
  /** Loads the whole row inside the transaction; null when it does not exist (or is out of scope). */
  load(tx: Transaction, id: string): Promise<DeletableRecord | null>;
  /** Does any other record point to this one? A referenced record is never deleted (RULE-022). */
  isReferenced(tx: Transaction, id: string): Promise<boolean>;
  /** Deletes the row when `rowVersion` is current; false when it is stale or the row is gone. */
  remove(tx: Transaction, id: string, rowVersion: number): Promise<boolean>;
  /** Puts the row back from the snapshot. A unique or foreign key violation is thrown as the database error. */
  reinsert(tx: Transaction, snapshot: Record<string, unknown>): Promise<void>;
}

/** The entities Admin may delete. An entity that is not registered is refused with VALIDATION. */
@Injectable()
export class AdminDeletableRegistry {
  private readonly entries = new Map<string, AdminDeletable>();

  register(deletable: AdminDeletable): void {
    if (this.entries.has(deletable.entity))
      throw new Error(`Admin delete entity already registered: ${deletable.entity}`);
    this.entries.set(deletable.entity, deletable);
  }

  get(entity: string): AdminDeletable | undefined {
    return this.entries.get(entity);
  }
}
