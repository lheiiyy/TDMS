import { Controller, Get, Logger, Res } from '@nestjs/common';
import { ReadinessRepository } from './database/readiness.repository.js';

const READY_TIMEOUT_MS = 2000;

/**
 * PUBLIC: the second endpoint without a PERM id (D085), under the same rule as /health.
 * 200 { status: "ready" } or 503 { status: "not_ready" }; never a version, commit, host or
 * database detail. The cause is logged (with the request id) and never returned.
 * The FS-18 PERM registry test must list /health and /ready.
 */
@Controller('ready')
export class ReadyController {
  private readonly logger = new Logger(ReadyController.name);

  constructor(private readonly readiness: ReadinessRepository) {}

  @Get()
  async get(
    @Res({ passthrough: true }) res: { status: (code: number) => unknown },
  ): Promise<{ status: 'ready' | 'not_ready' }> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.readiness.check(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('readiness timeout')), READY_TIMEOUT_MS);
        }),
      ]);
      return { status: 'ready' };
    } catch (error) {
      this.logger.error({ msg: 'not ready', errorClass: (error as Error).constructor.name });
      res.status(503);
      return { status: 'not_ready' };
    } finally {
      clearTimeout(timer);
    }
  }
}
