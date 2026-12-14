import { Injectable } from '@nestjs/common';
import type { Transaction } from '../../database/transaction.js';

/**
 * Port: is a position referenced by any record? (DATA-MODEL ENT-013: "D; B if unreferenced".) FS-29 builds
 * no delete: the delete through the Recycle bin is FS-24, which uses this port. The module that first
 * stores a position id (employees, station plans) registers its own check (FS-28 plan L4, the FS-11 port style).
 */
export abstract class PositionReferenceCheck {
  abstract isReferenced(tx: Transaction, positionId: string): Promise<boolean>;
}

/** TEMPORARY adapter: no table references a position yet. Replaced, not extended, by the first reference. */
@Injectable()
export class PositionNotReferencedCheck extends PositionReferenceCheck {
  async isReferenced(): Promise<boolean> {
    return false;
  }
}
