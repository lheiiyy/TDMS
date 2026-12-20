import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ApprovalHookRegistry, CaseEndorsementPort, NoCaseEndorsement } from './approval-ports.js';
import { ApprovalsController } from './approvals.controller.js';
import { ApprovalsRepository } from './approvals.repository.js';
import { ApprovalsService } from './approvals.service.js';

/**
 * The approvals core (FS-19, PERM-100). Exported: the delegation module (FS-20), the deactivation flow (FS-36)
 * and the CAPAR module call `ApprovalsService.create` and `withdraw` and register their `ApprovalSubjectHook`;
 * the CAPAR module also replaces the `CaseEndorsementPort` default (no endorser known: the decision answers CONFLICT).
 */
@Module({
  imports: [DatabaseModule, SettingsModule, AuthzModule],
  controllers: [ApprovalsController],
  providers: [
    ApprovalHookRegistry,
    ApprovalsRepository,
    ApprovalsService,
    { provide: CaseEndorsementPort, useClass: NoCaseEndorsement },
  ],
  exports: [ApprovalsService, ApprovalHookRegistry, CaseEndorsementPort],
})
export class ApprovalsModule {}
