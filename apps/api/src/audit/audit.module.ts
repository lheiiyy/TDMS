import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AuditViewService } from './audit-view.service.js';
import { AuditController } from './audit.controller.js';
import { AuditRepository } from './audit.repository.js';

/** The audit viewer (FS-23, PERM-113). The authorization guard is global (AppModule). */
@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [AuditController],
  providers: [AuditRepository, AuditViewService],
})
export class AuditModule {}
