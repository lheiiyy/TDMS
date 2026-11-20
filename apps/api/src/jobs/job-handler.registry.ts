import { Injectable } from '@nestjs/common';

/** What a handler gets for one attempt of one job (FS-13). */
export interface JobContext {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
  /** 1 on the first try. */
  readonly attempt: number;
  /** The last saved resume point; null on a fresh start. */
  readonly cursor: string | null;
  /** Aborted when the lease is lost or the shutdown grace runs out: stop at the next safe point. */
  readonly signal: AbortSignal;
  /**
   * Saves the resume point after an idempotent step and renews the lease (ARCHITECTURE §10.3). Throws
   * LeaseLostError when another worker has taken the job: stop at once, write nothing more.
   */
  checkpoint(cursor: string | null): Promise<void>;
}

/**
 * One job type's work. It runs outside any database transaction; every write it makes is its own
 * short statement. A thrown error is one failed attempt (retry with back-off, then Failed).
 */
export type JobHandler = (ctx: JobContext) => Promise<void>;

/** The checkpoint found the job taken by another worker (its lease ran out). */
export class LeaseLostError extends Error {
  constructor() {
    super('The job lease was lost.');
    this.name = 'LeaseLostError';
  }
}

/** A claimed job whose type has no handler. Counts as a failed attempt. */
export class UnknownJobTypeError extends Error {
  constructor() {
    super('No handler is registered for this job type.');
    this.name = 'UnknownJobTypeError';
  }
}

const TYPE_RE = /^[a-z][a-z0-9_.-]{0,63}$/;

/**
 * Job type to handler. FS-13 registers none in production code (J-01..J-12 arrive with their
 * slices); the tests register a test job type.
 */
@Injectable()
export class JobHandlerRegistry {
  private readonly handlers = new Map<string, JobHandler>();

  register(type: string, handler: JobHandler): void {
    if (!TYPE_RE.test(type)) throw new Error('Invalid job type name.');
    if (this.handlers.has(type)) throw new Error(`Job type ${type} already has a handler.`);
    this.handlers.set(type, handler);
  }

  get(type: string): JobHandler | undefined {
    return this.handlers.get(type);
  }
}
