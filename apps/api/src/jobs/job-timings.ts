/**
 * Queue timings (FS-13 decision 5): code constants, not CFG settings. Tests pass shorter ones through
 * the JOB_TIMINGS provider.
 */
export interface JobTimings {
  /** A Running job with no heartbeat for this long is treated as crashed. */
  leaseSeconds: number;
  /** How often a running job renews its lease. Well under the lease. */
  heartbeatMs: number;
  /** On shutdown, how long the current job may still run before it is released. */
  graceMs: number;
  /** Wait between claims when the queue is empty. */
  pollMs: number;
  /** How often the scheduler looks for due job_schedule rows. */
  schedulerMs: number;
}

export const DEFAULT_JOB_TIMINGS: Readonly<JobTimings> = Object.freeze({
  leaseSeconds: 300,
  heartbeatMs: 30_000,
  graceMs: 20_000, // under Render's 30-second stop window
  pollMs: 10_000,
  schedulerMs: 60_000,
});

/** Injection token for the timings. */
export const JOB_TIMINGS = Symbol('JOB_TIMINGS');

/** Injection token for the environment name written to error_log. */
export const JOB_ENVIRONMENT = Symbol('JOB_ENVIRONMENT');
