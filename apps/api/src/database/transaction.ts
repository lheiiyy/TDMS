import type { Prisma } from '../generated/client.js';

/** The transaction client handed to the callback of prisma.$transaction(async (tx) => ...). */
export type Transaction = Prisma.TransactionClient;

/**
 * Only the root client has $connect (Prisma hides it on a transaction client). A root client would
 * commit an audit or history row on its own, outside the business transaction, so writers refuse it.
 */
export function assertTransaction(tx: Transaction, writer: string): void {
  if (typeof (tx as { $connect?: unknown }).$connect === 'function') {
    throw new Error(`${writer} needs the transaction client of prisma.$transaction`);
  }
}
