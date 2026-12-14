import { Injectable } from '@nestjs/common';
import type { Transaction } from '../../database/transaction.js';

/**
 * Port: is a region referenced by any record? (DATA-MODEL ENT-011: "D; B if unreferenced".) FS-29 builds
 * no delete: the delete through the Recycle bin is FS-24, which uses this port. The module that first
 * stores a region id (locations, FS-29 PR 2) registers its own check (FS-28 plan L4, the FS-11 port style).
 */
export abstract class RegionReferenceCheck {
  abstract isReferenced(tx: Transaction, regionId: string): Promise<boolean>;
}

/** TEMPORARY adapter: no table references a region yet. Replaced, not extended, by the first reference. */
@Injectable()
export class RegionNotReferencedCheck extends RegionReferenceCheck {
  async isReferenced(): Promise<boolean> {
    return false;
  }
}
