import { Injectable } from '@nestjs/common';
import type { Transaction } from '../database/transaction.js';

/** The signed-in user as the owner rules see them (from the session only). */
export interface FileActor {
  userId: string;
  hrEmployeeNo: string;
  roleCode: string;
  /** The scope kind the permission matrix gave for PERM-130. */
  scopeKind: 'all' | 'brand' | 'stores' | 'own';
}

/**
 * The rule of one owning record type (PERM-130 "by category/role rule, checked per request"; FS-25 plan L1).
 * The owning slice implements and registers it (CAPAR, library, proofs), so the file service never reads
 * another module's table and never decides a role's right itself. Each method runs inside the caller's transaction.
 */
export interface FileOwnerRule {
  /** The `owner_ref.type` of the request and of `files.owner_record_type`. */
  readonly ownerType: string;
  /** True while the owning record exists (orphan detection). */
  exists(tx: Transaction, ownerId: string): Promise<boolean>;
  /** The owning record's create right: may this user attach a file to it? */
  canAttach(tx: Transaction, actor: FileActor, ownerId: string): Promise<boolean>;
  /** May this user open the files of the owning record (its view right and scope)? */
  canView(tx: Transaction, actor: FileActor, ownerId: string): Promise<boolean>;
}

/**
 * The owner types the file service knows. A type that is not registered cannot receive an upload, and its
 * files are opened by Admin only, so nothing is open by default. FS-25 registers no production type; each
 * owning slice registers its own.
 */
@Injectable()
export class FileOwnerRegistry {
  private readonly rules = new Map<string, FileOwnerRule>();

  register(rule: FileOwnerRule): void {
    if (this.rules.has(rule.ownerType))
      throw new Error(`File owner type already registered: ${rule.ownerType}`);
    this.rules.set(rule.ownerType, rule);
  }

  get(ownerType: string): FileOwnerRule | undefined {
    return this.rules.get(ownerType);
  }

  types(): string[] {
    return [...this.rules.keys()].sort();
  }
}
