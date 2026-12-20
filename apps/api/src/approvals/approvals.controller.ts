import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { ApprovalsService, type ApprovalActor } from './approvals.service.js';

/**
 * API-CONTRACT section 8.12 `approvals.*`: PERM-100 opens the inbox. `decide` then needs the kind's own right,
 * checked in the service (CAPAR_CLOSURE PERM-024 and EMPLOYEE_DEACTIVATION PERM-115 from the matrix; DELEGATION by the
 * DL-02 approver rule, because the PERM-102 cells are qualified and stay denied until FS-20). No route creates or withdraws a request (plan L1, option A).
 */
const INBOX = 'PERM-100';

@Controller('api/v1/approvals')
export class ApprovalsController {
  constructor(
    private readonly approvals: ApprovalsService,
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

  /** The actor comes from the session only. The inbox is organisation-wide, so the route needs the `all` scope. */
  private actor(req: AuthRequest): ApprovalActor {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const u = req.authSession.user;
    return { userId: u.userId, hrEmployeeNo: u.hrEmployeeNo, roleCode: u.roleCode };
  }

  /** `approvals.list`: `?cursor=&limit=1..50&status=`. */
  @Get()
  @Perm(INBOX)
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    const { items, page } = await this.approvals.list(query, this.actor(req));
    return envelope.success(items, this.meta(), { page });
  }

  /** `approvals.get`. */
  @Get(':id')
  @Perm(INBOX)
  async get(@Req() req: AuthRequest, @Param('id') id: string) {
    return envelope.success(await this.approvals.get(id, this.actor(req)), this.meta());
  }

  /** `approvals.decide`: `{row_version, decision, remark?}`. Audit `APPROVAL.APPROVED` or `.REJECTED`. */
  @Post(':id/decision')
  @HttpCode(200)
  @Perm(INBOX)
  async decide(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.approvals.decide(id, body, this.actor(req)), this.meta());
  }
}
