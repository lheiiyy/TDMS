import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AdminDeletableRegistry } from './admin-delete.registry.js';
import { RecycleController } from './recycle.controller.js';
import { RecycleRepository } from './recycle.repository.js';
import { RecycleService } from './recycle.service.js';

/**
 * The Recycle bin (FS-24, PERM-114). The registry is exported: each owning slice registers its entity (plan L2).
 * Purge is not built (CD-25 deferred).
 */
@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [RecycleController],
  providers: [AdminDeletableRegistry, RecycleRepository, RecycleService],
  exports: [AdminDeletableRegistry],
})
export class RecycleModule {}
