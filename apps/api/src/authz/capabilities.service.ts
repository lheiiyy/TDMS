import { Injectable } from '@nestjs/common';
import { capabilitiesRules, permissionMatrix, permissionRules } from '@tdms/shared';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from '../settings/clock.port.js';
import { CapabilitiesRepository } from './capabilities.repository.js';
import { DelegatedRolesRegistry } from './delegated-roles.js';

/** The additive block of `auth.me` and sign-in (FS-27a; API-CONTRACT section 12). */
export interface CapabilityBlock {
  capabilities: { perm: string; scope: string }[];
  scope: string | null;
  flags: { execom_officer: boolean };
  acting_as?: capabilitiesRules.ActingAs;
}

/**
 * Builds the capability block for the signed-in user from the same matrix rows and the same pure rule the
 * guard uses (`permissionRules.decide`), over the own role plus every active delegated role (DL-04). Computed
 * on every call from the database, never cached across requests (AR-08, DL-05); one matrix read per call. The
 * role and the user id come from the session only. Writes nothing and no audit row.
 */
@Injectable()
export class CapabilitiesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: CapabilitiesRepository,
    private readonly delegated: DelegatedRolesRegistry,
    private readonly clock: Clock,
  ) {}

  async forUser(user: { userId: string; roleCode: string }): Promise<CapabilityBlock> {
    const delegatedRoles = await this.delegated.rolesOf(user.userId);
    const roles = [user.roleCode, ...delegatedRoles.filter((r) => r !== user.roleCode)];
    const now = this.clock.now();
    const today = this.clock.today();
    const { rows, flag, held } = await this.uow.run(async (tx) => ({
      rows: await this.repo.rowsForRoles(tx, roles),
      flag: await this.repo.execomFlag(tx, user.userId),
      held: await this.repo.heldDelegations(tx, user.userId, today),
    }));
    const list = capabilitiesRules.capabilityList(
      permissionMatrix.PERM_IDS.map((perm) => ({
        perm,
        verdicts: roles.map((role) => permissionRules.decide(rows, role, perm, now)),
      })),
    );
    const block: CapabilityBlock = {
      capabilities: list.map((c) => ({ perm: c.perm, scope: c.scope })),
      scope: capabilitiesRules.widestScope(list),
      flags: { execom_officer: flag },
    };
    const acting = capabilitiesRules.actingAs(held, today);
    if (acting) block.acting_as = acting;
    return block;
  }
}
