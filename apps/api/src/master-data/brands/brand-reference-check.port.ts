import { Injectable } from '@nestjs/common';
import type { Transaction } from '../../database/transaction.js';

/**
 * Port: is a brand referenced by any record? (DATA-MODEL ENT-010: "D; B if unreferenced": a brand can
 * always be deactivated; it can be deleted only while nothing references it.) FS-28 builds no delete
 * (Leo, plan L3): the delete through the Recycle bin is FS-24, which uses this port. Each later module
 * that stores a brand id (user_brands, locations, batches, ...) registers its own check in the PR that
 * adds the reference (plan L4, the FS-11 port style).
 */
export abstract class BrandReferenceCheck {
  abstract isReferenced(tx: Transaction, brandId: string): Promise<boolean>;
}

/**
 * TEMPORARY adapter (FS-28, plan L4): no table references a brand yet, so nothing is ever referenced.
 * It is replaced, not extended, when the first referencing module arrives.
 */
@Injectable()
export class NotReferencedCheck extends BrandReferenceCheck {
  async isReferenced(): Promise<boolean> {
    return false;
  }
}
