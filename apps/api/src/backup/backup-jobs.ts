import { Injectable, OnModuleInit } from '@nestjs/common';
import { JobHandlerRegistry } from '../jobs/job-handler.registry.js';
import { BackupService } from './backup.service.js';

/** The job type of the nightly backup (FS-26). No schedule row is created here; the host schedule is Leo's (PLAN section 15). */
export const BACKUP_NIGHTLY_JOB = 'backup.nightly';

/** Registers `backup.nightly` with the FS-13 queue. It runs only when a job of this type is queued and the worker runs. */
@Injectable()
export class BackupJobs implements OnModuleInit {
  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly backups: BackupService,
  ) {}

  onModuleInit(): void {
    this.registry.register(BACKUP_NIGHTLY_JOB, async () => {
      await this.backups.take('nightly', null);
    });
  }
}
