import { Injectable } from '@nestjs/common';
import type { Transaction } from '../database/transaction.js';

/**
 * Port: is a lookup item referenced by any record? (DATA-MODEL ENT-003: "Delete B only if never
 * referenced".) Each later module that stores a lookup value registers its own check in the PR that
 * adds the reference (FS-11 decision 3).
 */
export abstract class LookupReferenceCheck {
  abstract isReferenced(tx: Transaction, lookupId: string): Promise<boolean>;
}

/**
 * TEMPORARY adapter (FS-11): no table references a lookup item yet, so nothing is ever referenced.
 * It is replaced, not extended, when the first referencing module arrives.
 */
@Injectable()
export class NotReferencedCheck extends LookupReferenceCheck {
  async isReferenced(): Promise<boolean> {
    return false;
  }
}
