import { Module } from '@nestjs/common';
import { BackupModule } from '../backup/backup.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { FilesModule } from '../files/files.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ImporterRegistry } from './importer.port.js';
import { ImportsController } from './imports.controller.js';
import { ImportsRepository } from './imports.repository.js';
import { ImportsService } from './imports.service.js';

/**
 * The import framework (FS-31). No importer is registered here: FS-32 and FS-37 add theirs through
 * `ImporterRegistry`, so until then `POST /api/v1/imports` refuses every kind.
 */
@Module({
  imports: [DatabaseModule, SettingsModule, BackupModule, FilesModule],
  controllers: [ImportsController],
  providers: [ImportsRepository, ImportsService, ImporterRegistry],
  exports: [ImporterRegistry, ImportsService],
})
export class ImportsModule {}
