import type { Transaction } from '../transaction.js';

/** One seed: idempotent (a second run changes nothing) and written only through the given `tx`. */
export interface Seed {
  /** Stable name, used in the result and in logs. */
  readonly name: string;
  run(tx: Transaction): Promise<void>;
}

/** The only environments a seed may run in. Anything else, including a missing value, is refused. */
export const SEEDABLE_ENVS = ['development', 'test', 'staging'] as const;

/** Raised before any query when the environment is not one of SEEDABLE_ENVS. */
export class SeedRefusedError extends Error {
  constructor(appEnv: string | undefined) {
    super(
      `SeedRunner refused: APP_ENV is ${appEnv ? `"${appEnv}"` : 'not set'}; seeds run only in ${SEEDABLE_ENVS.join(', ')}`,
    );
    this.name = 'SeedRefusedError';
  }
}

/**
 * Seed framework (FS-09, plan decision 6). Fail-closed: it runs only when APP_ENV is explicitly
 * development, test or staging, so production and a missing or unknown APP_ENV are refused before
 * any query. Seeds run in the listed order, all in one transaction (all or nothing). It adds no
 * seed data itself; FS-10 and FS-18 add the seeds.
 */
export class SeedRunner {
  /**
   * @param appEnv the value of APP_ENV, read by the caller (the runner reads no environment)
   * @param runInTransaction opens one transaction, e.g. `(fn) => unitOfWork.run(fn)`
   */
  constructor(
    private readonly appEnv: string | undefined,
    private readonly runInTransaction: <T>(fn: (tx: Transaction) => Promise<T>) => Promise<T>,
  ) {}

  /** Runs the seeds in order and returns their names. Throws SeedRefusedError first when refused. */
  async run(seeds: readonly Seed[]): Promise<string[]> {
    if (!this.appEnv || !(SEEDABLE_ENVS as readonly string[]).includes(this.appEnv)) {
      throw new SeedRefusedError(this.appEnv);
    }
    const names = seeds.map((s) => s.name);
    if (new Set(names).size !== names.length)
      throw new Error('SeedRunner: seed names must be unique');
    return this.runInTransaction(async (tx) => {
      for (const seed of seeds) await seed.run(tx);
      return names;
    });
  }
}
