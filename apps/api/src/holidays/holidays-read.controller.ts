import { Controller, Get, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { HolidayService } from './holidays.service.js';

/** PERMISSIONS Appendix A PERM-061 "Programs and master data" (FS-27a plan L1, option A). */
const MASTER_DATA = 'PERM-061';

/** `holidays.list` (FS-27a): `?from=&to=&active_only=`. Read only. */
@Controller('api/v1/holidays')
export class HolidaysReadController {
  constructor(
    private readonly holidays: HolidayService,
    private readonly clock: Clock,
  ) {}

  @Get()
  @Perm(MASTER_DATA)
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    if (!req.authSession) throw errors.forbidden('You do not have permission to do this.');
    const q = (query ?? {}) as Record<string, unknown>;
    const bad = Object.keys(q).filter((k) => !['from', 'to', 'active_only'].includes(k));
    const typed = (['from', 'to'] as const).filter(
      (k) => q[k] !== undefined && typeof q[k] !== 'string',
    );
    if (
      bad.length > 0 ||
      typed.length > 0 ||
      (q.active_only !== undefined && q.active_only !== 'true' && q.active_only !== 'false')
    )
      throw errors.validation([
        {
          path: bad[0] ?? typed[0] ?? 'active_only',
          code: 'VALUE',
          message: 'Not an allowed value.',
        },
      ]);
    const rows = await this.holidays.list({
      from: q.from as string | undefined,
      to: q.to as string | undefined,
      activeOnly: q.active_only === 'true',
    });
    const now = this.clock.now();
    return envelope.success(rows, {
      requestId: currentRequestId() ?? 'unknown',
      serverTime: now.toISOString(),
      serverDate: this.clock.today(),
      build: process.env.BUILD_ID ?? 'dev',
    });
  }
}
