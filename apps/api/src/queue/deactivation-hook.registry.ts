import { Injectable } from '@nestjs/common';
import type { Transaction } from '../database/transaction.js';

/**
 * What one module does with a person's open items when the person is deactivated (D042, WF-013). The owning
 * slice implements and registers it; FS-24 registers no production hook (plan: registry and queue only).
 * A hook never moves an item itself: it only names the items, and the queue records them with the previous
 * owner and the reason. A supervisor then reassigns or closes each item, and the hook's handlers apply that.
 */
export interface DeactivationHook {
  /** The `source_type` of the items this hook owns (a table name). */
  readonly sourceType: string;
  /** The ids of the person's open items of this type, loaded inside the deactivation transaction. */
  findOpenItems(tx: Transaction, personId: string): Promise<string[]>;
  /** Applies a reassignment to the owning record (in the resolving transaction). */
  onReassign?(tx: Transaction, sourceId: string, newAssignee: string): Promise<void>;
  /** Applies a close to the owning record (in the resolving transaction). */
  onClose?(tx: Transaction, sourceId: string, reason: string): Promise<void>;
}

/** The deactivation hooks, one per source type. */
@Injectable()
export class DeactivationHookRegistry {
  private readonly hooks = new Map<string, DeactivationHook>();

  register(hook: DeactivationHook): void {
    if (this.hooks.has(hook.sourceType))
      throw new Error(`Deactivation hook already registered: ${hook.sourceType}`);
    this.hooks.set(hook.sourceType, hook);
  }

  get(sourceType: string): DeactivationHook | undefined {
    return this.hooks.get(sourceType);
  }

  all(): DeactivationHook[] {
    return [...this.hooks.values()];
  }
}
