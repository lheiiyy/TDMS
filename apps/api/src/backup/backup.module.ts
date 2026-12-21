import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { FilesModule } from '../files/files.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { IntegrityModule } from '../integrity/integrity.module.js';
import { BackupController } from './backup.controller.js';
import { BackupJobs } from './backup-jobs.js';
import { BACKUP_DATABASE_URL } from './backup.config.js';
import { BackupRepository } from './backup.repository.js';
import { BackupService } from './backup.service.js';
import { RestoreDrill } from './restore-drill.service.js';
import { RestoreRepository } from './restore.repository.js';

/**
 * The database backup (FS-26): service, nightly job handler and restore drill. The FileStore provider is the
 * FS-25 one (FILE_STORE_PROVIDER); with `off` a backup is refused. No schedule is created here.
 */
@Module({
  imports: [DatabaseModule, SettingsModule, FilesModule, JobsModule, IntegrityModule],
  controllers: [BackupController],
  providers: [
    { provide: BACKUP_DATABASE_URL, useFactory: () => process.env.DATABASE_URL },
    BackupRepository,
    BackupService,
    BackupJobs,
    RestoreRepository,
    RestoreDrill,
  ],
  exports: [BackupService, RestoreDrill],
})
export class BackupModule {}
