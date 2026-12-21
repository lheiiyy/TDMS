import { Injectable } from '@nestjs/common';

/**
 * The roles a user holds only through an active delegation, on today's Manila date (FS-20, DL-04). The delegations
 * module registers the one provider; until then nobody holds a delegated role. Read on every request (DL-05).
 */
export interface DelegatedRolesProvider {
  delegatedRoles(userId: string): Promise<string[]>;
}

/** The hook point between the authorization core (FS-18) and the delegations module (FS-20), like `ApprovalHookRegistry`. */
@Injectable()
export class DelegatedRolesRegistry {
  private provider: DelegatedRolesProvider | null = null;

  register(provider: DelegatedRolesProvider): void {
    if (this.provider) throw new Error('A delegated roles provider is already registered.');
    this.provider = provider;
  }

  async rolesOf(userId: string): Promise<string[]> {
    return this.provider ? this.provider.delegatedRoles(userId) : [];
  }
}
