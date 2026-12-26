import { Module, type OnModuleInit } from '@nestjs/common';
import { ApprovalHookRegistry } from '../approvals/approval-ports.js';
import { AdminModule } from '../admin/admin.module.js';
import { ApprovalsModule } from '../approvals/approvals.module.js';
import { AuthzModule } from '../authz/authz.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { DelegationsModule } from '../delegations/delegations.module.js';
import { EmployeesModule } from '../employees/employees.module.js';
import { QueueModule } from '../queue/queue.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { DeactivationApprovalHook } from './deactivation-approval.hook.js';
import { DeactivationsController } from './deactivations.controller.js';
import { DeactivationsRepository } from './deactivations.repository.js';
import { DeactivationsService } from './deactivations.service.js';

/**
 * Deactivation workflows (FS-36; WF-008, WF-012). Registers the EMPLOYEE_DEACTIVATION approval hook (employees and users) with the
 * approvals core (PLAN section 15 item 11); the deactivation queue is called from the hook (item 9).
 */
@Module({
  imports: [
    DatabaseModule,
    SettingsModule,
    AuthzModule,
    ApprovalsModule,
    EmployeesModule,
    AdminModule,
    DelegationsModule,
    QueueModule,
  ],
  controllers: [DeactivationsController],
  providers: [DeactivationsRepository, DeactivationsService, DeactivationApprovalHook],
})
export class DeactivationsModule implements OnModuleInit {
  constructor(
    private readonly hooks: ApprovalHookRegistry,
    private readonly hook: DeactivationApprovalHook,
  ) {}

  onModuleInit(): void {
    this.hooks.register(this.hook);
  }
}
