import { Injectable } from '@nestjs/common';
import type { Transaction } from '../../database/transaction.js';

/**
 * Port: is a program referenced by any record? (DATA-MODEL ENT-019: "D; B if unreferenced".) FS-29 builds
 * no delete: the delete through the Recycle bin is FS-24, which uses this port. The module that first
 * stores a program id (batches, training sessions) registers its own check (FS-28 plan L4, the FS-11 port style).
 */
export abstract class ProgramReferenceCheck {
  abstract isReferenced(tx: Transaction, programId: string): Promise<boolean>;
}

/** TEMPORARY adapter: no table references a program yet. Replaced, not extended, by the first reference. */
@Injectable()
export class ProgramNotReferencedCheck extends ProgramReferenceCheck {
  async isReferenced(): Promise<boolean> {
    return false;
  }
}
