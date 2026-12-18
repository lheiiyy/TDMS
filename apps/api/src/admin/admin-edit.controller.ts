import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { AdminEditService } from './admin-edit.service.js';

/** API-CONTRACT section 8.15 `admin.edit`: Admin only. */
const EDIT = 'PERM-114';

/**
 * Admin correction (FS-23). One route, one marker. Admin is organisation-wide, so the route needs the `all`
 * scope. The actor is read from the session only; a role or user id in the body is an unknown field.
 */
@Controller('api/v1/admin')
export class AdminEditController {
  constructor(
    private readonly admin: AdminEditService,
    private readonly clock: Clock,
  ) {}

  /** `admin.edit`: `{entity, id, row_version, changes, reason}`. Audit `ADMIN.EDITED`. */
  @Post('edit')
  @HttpCode(200)
  @Perm(EDIT)
  async edit(@Req() req: AuthRequest, @Body() body: unknown) {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const user = req.authSession.user;
    const data = await this.admin.edit(body, {
      userId: user.userId,
      hrEmployeeNo: user.hrEmployeeNo,
    });
    const now = this.clock.now();
    return envelope.success(data, {
      requestId: currentRequestId() ?? 'unknown',
      serverTime: now.toISOString(),
      serverDate: this.clock.today(),
      build: process.env.BUILD_ID ?? 'dev',
    });
  }
}
