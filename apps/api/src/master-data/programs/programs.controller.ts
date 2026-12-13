import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthRequest } from '../../auth/auth-http.js';
import { Perm, SessionOnly } from '../../authz/perm.decorator.js';
import { Clock } from '../../settings/clock.port.js';
import { MASTER_WRITE, MasterRecordController, writer } from '../master-record.controller.js';
import { ProgramsService } from './programs.service.js';

/**
 * Programs API (FS-29 T5; API-CONTRACT section 8.4 `programs.*`; DATA-MODEL ENT-019). Reads are
 * session-only (any signed-in role); writes carry PERM-061 (plan S5). Every answer is the API envelope.
 * No delete route.
 */
@Controller('api/v1/programs')
export class ProgramsController extends MasterRecordController {
  constructor(
    private readonly programs: ProgramsService,
    clock: Clock,
  ) {
    super(clock);
  }

  /** `programs.list`: `?status=active|inactive|all&page_size=1..50&cursor=<last id>`. */
  @Get()
  @SessionOnly()
  async list(@Query() query: unknown) {
    const { items, page } = await this.programs.list(query);
    return this.ok(items, page);
  }

  /** `programs.get`. */
  @Get(':id')
  @SessionOnly()
  async get(@Param('id') id: string) {
    return this.ok(await this.programs.get(id));
  }

  /** `programs.create`: `{name, training_type, duration_days, has_post_test}`. Audit `PROGRAM.CREATED`. */
  @Post()
  @Perm(MASTER_WRITE)
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.ok(await this.programs.create(body, writer(req)));
  }

  /** `programs.update`: `{row_version, name?, training_type?, duration_days?, has_post_test?}`. Audit `PROGRAM.UPDATED`. */
  @Patch(':id')
  @Perm(MASTER_WRITE)
  async update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.programs.update(id, body, writer(req)));
  }

  /** `programs.deactivate`: `{row_version, reason?}`. Audit `PROGRAM.DEACTIVATED`. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.programs.deactivate(id, body, writer(req)));
  }

  /** `programs.reactivate`: `{row_version, reason?}`. Audit `PROGRAM.REACTIVATED`. */
  @Post(':id/reactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async reactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.programs.reactivate(id, body, writer(req)));
  }
}
