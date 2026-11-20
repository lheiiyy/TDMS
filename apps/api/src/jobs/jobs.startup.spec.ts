import { JobSchedulerService } from './job-scheduler.service.js';
import { JobWorkerService } from './job-worker.service.js';
import { startJobsIfEnabled } from './jobs.startup.js';

describe('startJobsIfEnabled (FS-13 JOBS_WORKER_ENABLED)', () => {
  const fakeApp = () => {
    const calls = { get: 0, worker: 0, scheduler: 0 };
    const worker = { start: () => void (calls.worker += 1) };
    const scheduler = { start: () => void (calls.scheduler += 1) };
    const get = (token: unknown): unknown => {
      calls.get += 1;
      if (token === JobWorkerService) return worker;
      if (token === JobSchedulerService) return scheduler;
      throw new Error('unexpected token');
    };
    return { app: { get } as never, calls };
  };

  it('off: no poller and no scheduler start (nothing is even looked up)', () => {
    const f = fakeApp();
    expect(startJobsIfEnabled(f.app, { jobsWorkerEnabled: false })).toBe(false);
    expect(f.calls).toEqual({ get: 0, worker: 0, scheduler: 0 });
  });

  it('on: the worker and the scheduler start once', () => {
    const f = fakeApp();
    expect(startJobsIfEnabled(f.app, { jobsWorkerEnabled: true })).toBe(true);
    expect(f.calls).toEqual({ get: 2, worker: 1, scheduler: 1 });
  });
});
