import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AdminEditController } from './admin-edit.controller.js';
import { AdminEditRegistry } from './admin-edit.registry.js';
import { AdminEditService } from './admin-edit.service.js';
import { ClosedMonthPort, NoMonthClosed } from './closed-month.port.js';

/**
 * Admin correction (FS-23, PERM-114). The registry is exported: each owning slice registers its entity. The
 * closed-month port defaults to "no month is closed" until the month-close slice provides the real one.
 */
@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [AdminEditController],
  providers: [
    AdminEditRegistry,
    AdminEditService,
    { provide: ClosedMonthPort, useClass: NoMonthClosed },
  ],
  exports: [AdminEditRegistry, ClosedMonthPort],
})
export class AdminModule {}
