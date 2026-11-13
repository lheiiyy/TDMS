import { Injectable, Logger } from '@nestjs/common';
import { ReadinessRepository } from './database/readiness.repository.js';

export const READY_TIMEOUT_MS = 2000;

@Injectable()
export class ReadinessService {
  private readonly logger = new Logger(ReadinessService.name);

  constructor(private readonly repository: ReadinessRepository) {}

  /** True when the database answers within the timeout. The cause of a failure is logged, never returned. */
  async isReady(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.repository.check(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('readiness timeout')), READY_TIMEOUT_MS);
        }),
      ]);
      return true;
    } catch (error) {
      this.logger.error({ msg: 'not ready', errorClass: (error as Error).constructor.name });
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
