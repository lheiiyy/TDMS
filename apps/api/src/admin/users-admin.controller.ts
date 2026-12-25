import { Body, Controller, Header, Param, Post, Put, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { PermissionService } from '../authz/permission.service.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { UsersAdminService, type Actor } from './users-admin.service.js';

/**
 * User administration (FS-21). PERMISSIONS Appendix A: PERM-110 creates, changes a role and reactivates;
 * PERM-115 deactivates (checked in `setStatus`, because one route carries both directions). Both are Admin
 * only with the `all` scope. The actor is read from the session only; a user or role in the body is an
 * unknown field.
 */
@Controller('api/v1/admin/users')
export class UsersAdminController {
  constructor(
    private readonly service: UsersAdminService,
    private readonly permissions: PermissionService,
    private readonly clock: Clock,
  ) {}

  /** `users.create`: the response carries `temporary_password` once; it is never stored, logged or cached. */
  @Post()
  @Header('Cache-Control', 'no-store')
  @Perm('PERM-110')
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    const actor = this.actor(req);
    return this.wrap(await this.service.create(body, actor));
  }

  /** `users.update` (role only): `{role_code, reason, row_version}`. Audit `USER.ROLE_CHANGED`. */
  @Put(':id/role')
  @Perm('PERM-110')
  async role(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const actor = this.actor(req);
    return this.wrap(await this.service.changeRole(id, body, actor));
  }

  /** `users.deactivate` (PERM-115) and `users.reactivate` (PERM-110): `{status, reason, row_version}`. */
  @Put(':id/status')
  @Perm('PERM-110')
  async status(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const actor = this.actor(req);
    const wanted = (body as { status?: unknown } | null)?.status;
    if (wanted === 'deactivated') {
      const scope = await this.permissions.authorize(req.authSession!, 'PERM-115');
      if (scope !== 'all') throw errors.forbidden('You do not have permission to do this.');
    }
    return this.wrap(await this.service.setStatus(id, body, actor));
  }

  private actor(req: AuthRequest): Actor {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const user = req.authSession.user;
    return { userId: user.userId, hrEmployeeNo: user.hrEmployeeNo };
  }

  private wrap<T>(data: T) {
    const now = this.clock.now();
    return envelope.success(data, {
      requestId: currentRequestId() ?? 'unknown',
      serverTime: now.toISOString(),
      serverDate: this.clock.today(),
      build: process.env.BUILD_ID ?? 'dev',
    });
  }
}
