import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { FilesModule } from '../files/files.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { IntegrityJobs } from './integrity-jobs.js';
import { IntegrityRepository } from './integrity.repository.js';
import { IntegrityService } from './integrity.service.js';

/** The read-only integrity job (FS-26): service and the `integrity.daily` handler. */
@Module({
  imports: [DatabaseModule, SettingsModule, FilesModule, JobsModule],
  providers: [IntegrityRepository, IntegrityService, IntegrityJobs],
  exports: [IntegrityService],
})
export class IntegrityModule {}
