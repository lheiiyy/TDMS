import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthRequest } from '../../auth/auth-http.js';
import { Perm, SessionOnly } from '../../authz/perm.decorator.js';
import { Clock } from '../../settings/clock.port.js';
import { MASTER_WRITE, MasterRecordController, writer } from '../master-record.controller.js';
import { RegionsService } from './regions.service.js';

/**
 * Regions API (FS-29 T2; API-CONTRACT section 8.4 `regions.*`; DATA-MODEL ENT-011). Reads are session-only
 * (any signed-in role); writes carry PERM-061 (plan S5). Every answer is the API envelope. No delete route.
 */
@Controller('api/v1/regions')
export class RegionsController extends MasterRecordController {
  constructor(
    private readonly regions: RegionsService,
    clock: Clock,
  ) {
    super(clock);
  }

  /** `regions.list`: `?status=active|inactive|all&page_size=1..50&cursor=<last id>`. */
  @Get()
  @SessionOnly()
  async list(@Query() query: unknown) {
    const { items, page } = await this.regions.list(query);
    return this.ok(items, page);
  }

  /** `regions.get`. */
  @Get(':id')
  @SessionOnly()
  async get(@Param('id') id: string) {
    return this.ok(await this.regions.get(id));
  }

  /** `regions.create`: `{name}`. Audit `MASTER.REGION.CREATED`. */
  @Post()
  @Perm(MASTER_WRITE)
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.ok(await this.regions.create(body, writer(req)));
  }

  /** `regions.update`: `{row_version, name}`. Audit `MASTER.REGION.UPDATED`. */
  @Patch(':id')
  @Perm(MASTER_WRITE)
  async update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.regions.update(id, body, writer(req)));
  }

  /** `regions.deactivate`: `{row_version, reason?}`. Audit `MASTER.REGION.DEACTIVATED`. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.regions.deactivate(id, body, writer(req)));
  }

  /** `regions.reactivate`: `{row_version, reason?}`. Audit `MASTER.REGION.REACTIVATED`. */
  @Post(':id/reactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async reactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.regions.reactivate(id, body, writer(req)));
  }
}
