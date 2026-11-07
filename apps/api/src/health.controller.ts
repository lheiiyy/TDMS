import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@tdms/shared';

/**
 * PUBLIC: the only endpoint without a PERM id (CLAUDE.md, PLAN section 5).
 * It returns { status: "ok" } and nothing else: no version, commit or database information.
 * The FS-18 PERM registry test must list it as the one public endpoint.
 */
@Controller('health')
export class HealthController {
  @Get()
  get(): HealthResponse {
    return { status: 'ok' };
  }
}
