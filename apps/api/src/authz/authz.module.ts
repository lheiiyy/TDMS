import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { PermissionService } from './permission.service.js';
import { PermissionsRepository } from './permissions.repository.js';

/** Authorization core (FS-18). The global guard is registered in AppModule, after the CSRF guard. */
@Module({
  imports: [DatabaseModule, SettingsModule],
  providers: [PermissionsRepository, PermissionService],
  exports: [PermissionService],
})
export class AuthzModule {}
