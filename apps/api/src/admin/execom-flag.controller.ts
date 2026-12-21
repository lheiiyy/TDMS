import { Body, Controller, Param, Put, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { ExecomFlagService } from '../authz/execom-flag.service.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';

/** PERMISSIONS Appendix A PERM-117 "Set FLAG-001 (EXECom officer)" (D037: Admin only). */
const SET_FLAG = 'PERM-117';

/**
 * `admin.user.execom_flag` (FS-22 item 1). Admin is organisation-wide, so the route needs the `all` scope. The
 * actor is read from the session only; a user or role in the body is an unknown field.
 */
@Controller('api/v1/admin/users')
export class ExecomFlagController {
  constructor(
    private readonly flags: ExecomFlagService,
    private readonly clock: Clock,
  ) {}

  /** `{execom_officer, reason, row_version}`. Audit `USER.EXECOM_FLAG_SET` or `USER.EXECOM_FLAG_CLEARED`. */
  @Put(':id/execom-flag')
  @Perm(SET_FLAG)
  async set(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const user = req.authSession.user;
    const data = await this.flags.set(id, body, {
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
