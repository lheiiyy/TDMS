import { Injectable } from '@nestjs/common';
import type { Transaction } from '../../database/transaction.js';

/**
 * Port: is a station referenced by any record? (DATA-MODEL ENT-014: "D; B if unreferenced".) FS-29 builds
 * no delete: the delete through the Recycle bin is FS-24, which uses this port. The module that first
 * stores a station id (station plans, certifications) registers its own check (FS-28 plan L4, the FS-11 port style).
 */
export abstract class StationReferenceCheck {
  abstract isReferenced(tx: Transaction, stationId: string): Promise<boolean>;
}

/** TEMPORARY adapter: no table references a station yet. Replaced, not extended, by the first reference. */
@Injectable()
export class StationNotReferencedCheck extends StationReferenceCheck {
  async isReferenced(): Promise<boolean> {
    return false;
  }
}
