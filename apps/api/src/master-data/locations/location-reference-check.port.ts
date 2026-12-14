import { Injectable } from '@nestjs/common';
import type { Transaction } from '../../database/transaction.js';

/**
 * Port: is a location referenced by any record? (DATA-MODEL ENT-012: "B only if unreferenced"; WF-011
 * Prohibited: deleting a store that records point to.) FS-29 builds no delete: the delete through the
 * Recycle bin is FS-24, which uses this port. The module that first stores a location id (visits,
 * assignments, trainee enrollments) registers its own check (FS-28 plan L4, the FS-11 port style).
 */
export abstract class LocationReferenceCheck {
  abstract isReferenced(tx: Transaction, locationId: string): Promise<boolean>;
}

/** TEMPORARY adapter: no table references a location yet. Replaced, not extended, by the first reference. */
@Injectable()
export class LocationNotReferencedCheck extends LocationReferenceCheck {
  async isReferenced(): Promise<boolean> {
    return false;
  }
}
