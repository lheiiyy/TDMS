import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../../auth/auth-http.js';
import { Perm, SessionOnly } from '../../authz/perm.decorator.js';
import { currentRequestId } from '../../observability/request-context.js';
import { Clock } from '../../settings/clock.port.js';
import { BrandsService, type Actor } from './brands.service.js';

/**
 * The write PERM id of master data (API-CONTRACT section 8.4: write PERM-061, M Sr A; Leo, plan L2).
 * Reads are "view all": any signed-in role, so the two GET routes are session-only (plan L2).
 */
const WRITE = 'PERM-061';

/**
 * Brands are organisation-wide, so a write needs the `all` scope. The matrix gives PERM-061 only as `all`;
 * any narrower scope kind is refused (fail closed) rather than widened.
 */
function writer(req: AuthRequest): Actor {
  if (req.authScopeKind !== 'all' || !req.authSession)
    throw errors.forbidden('You do not have permission to do this.');
  return { userId: req.authSession.user.userId, hrEmployeeNo: req.authSession.user.hrEmployeeNo };
}

/**
 * Brands API (FS-28; API-CONTRACT section 8.4 `brands.*`; DATA-MODEL ENT-010). The reference controller of
 * master data: every route carries one marker (`@Perm` or `@SessionOnly`), the body and query are checked
 * by the shared rules in the service, and every answer is the API envelope. No delete route (plan L3).
 */
@Controller('api/v1/brands')
export class BrandsController {
  constructor(
    private readonly brands: BrandsService,
    private readonly clock: Clock,
  ) {}

  private ok(data: unknown, page?: unknown): envelope.SuccessEnvelope {
    const now = this.clock.now();
    return envelope.success(
      data,
      {
        requestId: currentRequestId() ?? 'unknown',
        serverTime: now.toISOString(),
        serverDate: this.clock.today(),
        build: process.env.BUILD_ID ?? 'dev',
      },
      page === undefined ? undefined : { page },
    );
  }

  /** `brands.list`: `?status=active|inactive|all&page_size=1..50&cursor=<last id>`. */
  @Get()
  @SessionOnly()
  async list(@Query() query: unknown) {
    const { items, page } = await this.brands.list(query);
    return this.ok(items, page);
  }

  /** `brands.get`. */
  @Get(':id')
  @SessionOnly()
  async get(@Param('id') id: string) {
    return this.ok(await this.brands.get(id));
  }

  /** `brands.create`: `{code, name, colour?}`. Audit `MASTER.BRAND.CREATED`. */
  @Post()
  @Perm(WRITE)
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.ok(await this.brands.create(body, writer(req)));
  }

  /** `brands.update`: `{row_version, name?, colour?}`. Audit `MASTER.BRAND.UPDATED`. */
  @Patch(':id')
  @Perm(WRITE)
  async update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.brands.update(id, body, writer(req)));
  }

  /** `brands.deactivate`: `{row_version, reason?}`. Audit `MASTER.BRAND.DEACTIVATED`. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @Perm(WRITE)
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.brands.deactivate(id, body, writer(req)));
  }

  /** `brands.reactivate`: `{row_version, reason?}`. Audit `MASTER.BRAND.REACTIVATED`. */
  @Post(':id/reactivate')
  @HttpCode(200)
  @Perm(WRITE)
  async reactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.brands.reactivate(id, body, writer(req)));
  }
}
