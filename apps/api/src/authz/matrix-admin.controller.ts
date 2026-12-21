import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { MatrixAdminService } from './matrix-admin.service.js';
import { Perm } from './perm.decorator.js';

/** PERMISSIONS Appendix A PERM-118 "Edit the permission matrix" (D094 (a): Admin only). */
const MATRIX = 'PERM-118';

/**
 * The permission matrix (FS-22 items 2 and 3). Admin is organisation-wide, so both routes need the `all` scope.
 * The actor is read from the session only; an actor in the body is an unknown field.
 */
@Controller('api/v1/admin/permission-matrix')
export class MatrixAdminController {
  constructor(
    private readonly matrix: MatrixAdminService,
    private readonly clock: Clock,
  ) {}

  /** `admin.matrix.read`: every PERM id and matrix role with the cell in force now, read from the database. */
  @Get()
  @Perm(MATRIX)
  async read(@Req() req: AuthRequest) {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    return this.ok(await this.matrix.read());
  }

  /** `admin.matrix.edit`: `{reason, edits: [{permission_code, role_code, decision, scope_kind}]}`. Audit `PERMISSION_MATRIX.EDITED`. */
  @Put()
  @Perm(MATRIX)
  async edit(@Req() req: AuthRequest, @Body() body: unknown) {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const user = req.authSession.user;
    return this.ok(
      await this.matrix.edit(body, { userId: user.userId, hrEmployeeNo: user.hrEmployeeNo }),
    );
  }

  private ok<T>(data: T) {
    const now = this.clock.now();
    return envelope.success(data, {
      requestId: currentRequestId() ?? 'unknown',
      serverTime: now.toISOString(),
      serverDate: this.clock.today(),
      build: process.env.BUILD_ID ?? 'dev',
    });
  }
}
