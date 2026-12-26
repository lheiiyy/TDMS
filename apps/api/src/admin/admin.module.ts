import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuthzModule } from '../authz/authz.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AdminEditController } from './admin-edit.controller.js';
import { AdminEditRegistry } from './admin-edit.registry.js';
import { AdminEditService } from './admin-edit.service.js';
import { ClosedMonthPort, NoMonthClosed } from './closed-month.port.js';
import { ExecomFlagController } from './execom-flag.controller.js';
import { UsersAdminController } from './users-admin.controller.js';
import { UsersAdminService } from './users-admin.service.js';
import { UsersReadController } from './users-read.controller.js';
import { UsersReadRepository } from './users-read.repository.js';
import { UsersReadService } from './users-read.service.js';

/**
 * Admin correction (FS-23, PERM-114). The registry is exported: each owning slice registers its entity. The
 * closed-month port defaults to "no month is closed" until the month-close slice provides the real one. FS-22:
 * the EXECom flag route (PERM-117); its service lives in the authorization module.
 */
@Module({
  imports: [DatabaseModule, SettingsModule, AuthzModule, AuthModule],
  controllers: [
    AdminEditController,
    ExecomFlagController,
    UsersAdminController,
    UsersReadController,
  ],
  providers: [
    AdminEditRegistry,
    AdminEditService,
    UsersAdminService,
    UsersReadRepository,
    UsersReadService,
    { provide: ClosedMonthPort, useClass: NoMonthClosed },
  ],
  exports: [AdminEditRegistry, ClosedMonthPort, UsersAdminService],
})
export class AdminModule {}
