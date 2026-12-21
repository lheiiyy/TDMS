import { Injectable, OnModuleInit } from '@nestjs/common';
import { JobHandlerRegistry } from '../jobs/job-handler.registry.js';
import { IntegrityService } from './integrity.service.js';

/** The job type of the daily integrity run (FS-26). No schedule row is created here. */
export const INTEGRITY_DAILY_JOB = 'integrity.daily';

/** Registers `integrity.daily` with the FS-13 queue. A defect is a report entry, not a failed job. */
@Injectable()
export class IntegrityJobs implements OnModuleInit {
  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly integrity: IntegrityService,
  ) {}

  onModuleInit(): void {
    this.registry.register(INTEGRITY_DAILY_JOB, async () => {
      await this.integrity.run(null);
    });
  }
}
