import { Module, type OnModuleInit } from '@nestjs/common';
import { ApprovalHookRegistry } from '../approvals/approval-ports.js';
import { ApprovalsModule } from '../approvals/approvals.module.js';
import { AuthzModule } from '../authz/authz.module.js';
import { DelegatedRolesRegistry } from '../authz/delegated-roles.js';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { DelegationApprovalHook } from './delegation-approval.hook.js';
import { DelegationsController } from './delegations.controller.js';
import { DelegationsRepository } from './delegations.repository.js';
import { DelegationsService } from './delegations.service.js';

/**
 * Delegations (FS-20, ENT-029). Registers the DELEGATION approval hook with the approvals core and the
 * delegated-roles provider with the authorization core, so effective roles reach the PERM check (DL-04, DL-05).
 */
@Module({
  imports: [DatabaseModule, SettingsModule, AuthzModule, ApprovalsModule],
  controllers: [DelegationsController],
  providers: [DelegationsRepository, DelegationsService, DelegationApprovalHook],
  exports: [DelegationsService],
})
export class DelegationsModule implements OnModuleInit {
  constructor(
    private readonly hooks: ApprovalHookRegistry,
    private readonly hook: DelegationApprovalHook,
    private readonly roles: DelegatedRolesRegistry,
    private readonly service: DelegationsService,
  ) {}

  onModuleInit(): void {
    this.hooks.register(this.hook);
    this.roles.register(this.service);
  }
}
