import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { DeactivationHookRegistry } from './deactivation-hook.registry.js';
import { QueueController } from './queue.controller.js';
import { QueueRepository } from './queue.repository.js';
import { QueueService } from './queue.service.js';

/**
 * The reassignment queue and the deactivation hook registry (FS-24, PERM-116). Both are exported: each owning
 * slice registers its hook, and the deactivation workflow (FS-36) calls `QueueService.enqueueForDeactivation`.
 */
@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [QueueController],
  providers: [DeactivationHookRegistry, QueueRepository, QueueService],
  exports: [DeactivationHookRegistry, QueueService],
})
export class QueueModule {}
