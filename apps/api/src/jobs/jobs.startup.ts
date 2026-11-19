import type { INestApplicationContext } from '@nestjs/common';
import { JobSchedulerService } from './job-scheduler.service.js';
import { JobWorkerService } from './job-worker.service.js';

/**
 * FS-13 option (a): starts the job worker and the scheduler inside the API process only when
 * JOBS_WORKER_ENABLED=on. Off (the default) starts nothing: no poll, no schedule. Returns whether
 * they were started.
 */
export function startJobsIfEnabled(
  app: Pick<INestApplicationContext, 'get'>,
  config: { jobsWorkerEnabled: boolean },
): boolean {
  if (!config.jobsWorkerEnabled) return false;
  app.get(JobWorkerService).start();
  app.get(JobSchedulerService).start();
  return true;
}
