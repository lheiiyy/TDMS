import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { DeactivationsService, type DeactivationActor } from './deactivations.service.js';

/**
 * API-CONTRACT section 8.12 `deactivations.*` (FS-36, plan L1 option A; existing PERM ids only): request and withdraw
 * use PERM-115 ("Request deactivation", Admin only). The Admin decides on `POST /api/v1/approvals/:id/decision`
 * (PERM-100 plus the kind's own PERM-115 check); there is no decision route here.
 */
const REQUEST = 'PERM-115';

@Controller('api/v1/deactivations')
export class DeactivationsController {
  constructor(
    private readonly deactivations: DeactivationsService,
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

  /** The actor comes from the session only. Organisation-wide, so the `all` scope is required (fail closed). */
  private actor(req: AuthRequest): DeactivationActor {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const u = req.authSession.user;
    return { userId: u.userId, hrEmployeeNo: u.hrEmployeeNo };
  }

  /** `deactivations.request`: `{subject_type, subject_id, reason}`. */
  @Post()
  @Perm(REQUEST)
  async request(@Req() req: AuthRequest, @Body() body: unknown) {
    return envelope.success(await this.deactivations.request(body, this.actor(req)), this.meta());
  }

  /** `deactivations.withdraw`: `{reason}`, requester only. */
  @Post(':approvalId/withdraw')
  @HttpCode(200)
  @Perm(REQUEST)
  async withdraw(
    @Req() req: AuthRequest,
    @Param('approvalId') approvalId: string,
    @Body() body: unknown,
  ) {
    return envelope.success(
      await this.deactivations.withdraw(approvalId, body, this.actor(req)),
      this.meta(),
    );
  }
}
