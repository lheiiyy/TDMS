import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@tdms/shared';
import { Public } from './authz/perm.decorator.js';

/**
 * PUBLIC: one of the two endpoints without a PERM id (CLAUDE.md, PLAN section 5; /ready is the
 * second, D085). It returns { status: "ok" } and nothing else: no version, commit or database
 * information. The FS-18 PERM registry test must list /health and /ready as the public endpoints.
 */
@Controller('health')
export class HealthController {
  @Get()
  @Public()
  get(): HealthResponse {
    return { status: 'ok' };
  }
}
