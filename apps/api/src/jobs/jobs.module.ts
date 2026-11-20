import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { JobHandlerRegistry } from './job-handler.registry.js';
import { JobScheduleRepository } from './job-schedule.repository.js';
import { JobSchedulerService } from './job-scheduler.service.js';
import { DEFAULT_JOB_TIMINGS, JOB_ENVIRONMENT, JOB_TIMINGS } from './job-timings.js';
import { JobWorkerService } from './job-worker.service.js';
import { JobsRepository } from './jobs.repository.js';

/**
 * The job queue and scheduler (FS-13). Nothing starts on its own: main.ts starts the worker and the
 * scheduler only when JOBS_WORKER_ENABLED=on (startJobsIfEnabled). On shutdown both stop before the
 * database client closes (this module is nearer the root than DatabaseModule, so Nest destroys it
 * first).
 */
@Module({
  imports: [DatabaseModule],
  providers: [
    JobsRepository,
    JobScheduleRepository,
    JobHandlerRegistry,
    JobWorkerService,
    JobSchedulerService,
    { provide: JOB_TIMINGS, useValue: DEFAULT_JOB_TIMINGS },
    // Same environment name as the request error_log rows (observability/all-exceptions.filter.ts).
    { provide: JOB_ENVIRONMENT, useFactory: () => process.env.NODE_ENV || 'development' },
  ],
  exports: [JobsRepository, JobHandlerRegistry, JobWorkerService, JobSchedulerService],
})
export class JobsModule {}
