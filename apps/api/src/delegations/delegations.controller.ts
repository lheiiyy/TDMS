import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { DelegationsService, type DelegationActor } from './delegations.service.js';

/**
 * API-CONTRACT section 8.2 `delegation.*` (FS-20, plan L1, option A; only PERM ids that already exist):
 * request and cancel PERM-101 (the service lets only the requester cancel), list and get PERM-100 (the service shows
 * only the caller's own rows, the ones they may decide, or all rows for an Admin), end PERM-103 (the matrix allows
 * Admin only). Approve and reject stay on `POST /api/v1/approvals/:id/decision` (FS-19); there is no delegation approve route.
 */
@Controller('api/v1/delegations')
export class DelegationsController {
  constructor(
    private readonly delegations: DelegationsService,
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

  /** The actor comes from the session only. These routes are organisation-wide, so they need the `all` scope. */
  private actor(req: AuthRequest): DelegationActor {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const u = req.authSession.user;
    return { userId: u.userId, hrEmployeeNo: u.hrEmployeeNo, roleCode: u.roleCode };
  }

  /** `delegation.request`: `{to_user_id, role_code?, start_date, end_date, reason}`. Audit `DELEGATION.REQUESTED`. */
  @Post()
  @Perm('PERM-101')
  async request(@Req() req: AuthRequest, @Body() body: unknown) {
    return envelope.success(await this.delegations.request(body, this.actor(req)), this.meta());
  }

  /** `delegation.list`: `?cursor=&limit=1..50`. */
  @Get()
  @Perm('PERM-100')
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    const { items, page } = await this.delegations.list(query, this.actor(req));
    return envelope.success(items, this.meta(), { page });
  }

  /** `delegation.get`. */
  @Get(':id')
  @Perm('PERM-100')
  async get(@Req() req: AuthRequest, @Param('id') id: string) {
    return envelope.success(await this.delegations.get(id, this.actor(req)), this.meta());
  }

  /** `delegation.cancel`: `{row_version, reason}`, requester only. Audit `DELEGATION.CANCELLED`. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Perm('PERM-101')
  async cancel(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.delegations.cancel(id, body, this.actor(req)), this.meta());
  }

  /** `delegation.end`: `{row_version, reason}`, Admin only (PERM-103). Audit `DELEGATION.ENDED`. */
  @Post(':id/end')
  @HttpCode(200)
  @Perm('PERM-103')
  async end(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.delegations.end(id, body, this.actor(req)), this.meta());
  }
}
