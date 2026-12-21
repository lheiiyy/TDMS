import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { CapabilitiesRepository } from './capabilities.repository.js';
import { CapabilitiesService } from './capabilities.service.js';
import { DelegatedRolesRegistry } from './delegated-roles.js';
import { ExecomFlagService } from './execom-flag.service.js';
import { MatrixAdminController } from './matrix-admin.controller.js';
import { MatrixAdminRepository } from './matrix-admin.repository.js';
import { MatrixAdminService } from './matrix-admin.service.js';
import { PermissionService } from './permission.service.js';
import { PermissionsRepository } from './permissions.repository.js';

/**
 * Authorization core (FS-18). The global guard is registered in AppModule, after the CSRF guard. FS-22: the
 * permission matrix editor (PERM-118) and the EXECom flag service (PERM-117; its route is in the admin module).
 */
@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [MatrixAdminController],
  providers: [
    PermissionsRepository,
    PermissionService,
    DelegatedRolesRegistry,
    MatrixAdminRepository,
    MatrixAdminService,
    ExecomFlagService,
    CapabilitiesRepository,
    CapabilitiesService,
  ],
  exports: [PermissionService, DelegatedRolesRegistry, ExecomFlagService, CapabilitiesService],
})
export class AuthzModule {}
