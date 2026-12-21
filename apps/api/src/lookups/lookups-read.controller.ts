import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { LookupService } from './lookup.service.js';

/** PERMISSIONS Appendix A PERM-061 "Programs and master data" (view: Officer, Supervisor; full: Manager, Senior, Admin). */
const MASTER_DATA = 'PERM-061';

/** `lookups.list` and `lookups.group` (FS-27a, plan L1 option A). Read only; the writes stay in the service. */
@Controller('api/v1/lookups')
export class LookupsReadController {
  constructor(
    private readonly lookups: LookupService,
    private readonly clock: Clock,
  ) {}

  private meta() {
    const now = this.clock.now();
    return {
      requestId: currentRequestId() ?? 'unknown',
      serverTime: now.toISOString(),
      serverDate: this.clock.today(),
      build: process.env.BUILD_ID ?? 'dev',
    };
  }

  private check(req: AuthRequest): void {
    if (!req.authSession) throw errors.forbidden('You do not have permission to do this.');
  }

  /** The categories with their item counts. */
  @Get()
  @Perm(MASTER_DATA)
  async list(@Req() req: AuthRequest) {
    this.check(req);
    return envelope.success(await this.lookups.categories(), this.meta());
  }

  /** The items of one category by sort order; `?active_only=true` hides inactive items. */
  @Get(':group')
  @Perm(MASTER_DATA)
  async group(@Req() req: AuthRequest, @Param('group') group: string, @Query() query: unknown) {
    this.check(req);
    const q = (query ?? {}) as Record<string, unknown>;
    const bad = Object.keys(q).filter((k) => k !== 'active_only');
    if (
      bad.length > 0 ||
      (q.active_only !== undefined && q.active_only !== 'true' && q.active_only !== 'false')
    )
      throw errors.validation([
        { path: bad[0] ?? 'active_only', code: 'VALUE', message: 'Not an allowed value.' },
      ]);
    return envelope.success(await this.lookups.list(group, q.active_only === 'true'), this.meta());
  }
}
