import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { UsersReadService } from './users-read.service.js';

/** PERMISSIONS Appendix A PERM-110 "Create/edit users, roles, brands" (Admin only); FS-27a plan L1, option A. */
const USERS = 'PERM-110';

/**
 * `admin.users.list` and `admin.users.get` (FS-27a). Read only; organisation-wide, so the `all` scope is needed.
 * The writes (create, role change, deactivate) arrive with FS-21.
 */
@Controller('api/v1/admin/users')
export class UsersReadController {
  constructor(
    private readonly users: UsersReadService,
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
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
  }

  @Get()
  @Perm(USERS)
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    this.check(req);
    const { items, page } = await this.users.list(query);
    return envelope.success(items, this.meta(), { page });
  }

  @Get(':id')
  @Perm(USERS)
  async get(@Req() req: AuthRequest, @Param('id') id: string) {
    this.check(req);
    return envelope.success(await this.users.get(id), this.meta());
  }
}
