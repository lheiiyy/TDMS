import { Controller, Get, Res } from '@nestjs/common';
import { Public } from './authz/perm.decorator.js';
import { ReadinessService } from './readiness.service.js';

/**
 * PUBLIC: the second endpoint without a PERM id (D085), under the same rule as /health.
 * 200 { status: "ready" } or 503 { status: "not_ready" }; never a version, commit, host or
 * database detail. The cause is logged (with the request id) and never returned.
 * The FS-18 PERM registry test must list /health and /ready.
 */
@Controller('ready')
export class ReadyController {
  constructor(private readonly readiness: ReadinessService) {}

  @Get()
  @Public()
  async get(
    @Res({ passthrough: true }) res: { status: (code: number) => unknown },
  ): Promise<{ status: 'ready' | 'not_ready' }> {
    if (await this.readiness.isReady()) return { status: 'ready' };
    res.status(503);
    return { status: 'not_ready' };
  }
}
