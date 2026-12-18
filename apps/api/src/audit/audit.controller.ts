import { Controller, Get, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { AuditViewService } from './audit-view.service.js';

/** API-CONTRACT section 8.15 `audit.list`: Admin, and Senior (view, including Admin actions). */
const VIEW = 'PERM-113';

/**
 * Audit viewer (FS-23). One route, one marker. The audit log is organisation-wide, so the route needs the
 * `all` scope; any narrower scope kind is refused (fail closed), never widened.
 */
@Controller('api/v1/audit')
export class AuditController {
  constructor(
    private readonly view: AuditViewService,
    private readonly clock: Clock,
  ) {}

  /** `audit.list`: `?cursor=&limit=1..50&user_id=&entity=&record_id=&action=&from=&to=`. Audit `AUDIT.VIEWED`. */
  @Get()
  @Perm(VIEW)
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const user = req.authSession.user;
    const { items, page } = await this.view.list(query, {
      userId: user.userId,
      hrEmployeeNo: user.hrEmployeeNo,
    });
    const now = this.clock.now();
    return envelope.success(
      items,
      {
        requestId: currentRequestId() ?? 'unknown',
        serverTime: now.toISOString(),
        serverDate: this.clock.today(),
        build: process.env.BUILD_ID ?? 'dev',
      },
      { page },
    );
  }
}
