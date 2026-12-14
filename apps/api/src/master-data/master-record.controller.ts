import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { currentRequestId } from '../observability/request-context.js';
import type { Clock } from '../settings/clock.port.js';
import type { Actor } from './master-record.service.js';

/**
 * The write PERM id of master data (API-CONTRACT section 8.4: write PERM-061, M Sr A; plan S5). Reads are
 * "view all": any signed-in role, so the GET routes are session-only (FS-28 plan L2, FS-29 plan S5).
 */
export const MASTER_WRITE = 'PERM-061';

/**
 * Master data is organisation-wide, so a write needs the `all` scope. The matrix gives PERM-061 only as
 * `all`; any narrower scope kind is refused (fail closed) rather than widened. As the brands controller.
 */
export function writer(req: AuthRequest): Actor {
  if (req.authScopeKind !== 'all' || !req.authSession)
    throw errors.forbidden('You do not have permission to do this.');
  return { userId: req.authSession.user.userId, hrEmployeeNo: req.authSession.user.hrEmployeeNo };
}

/**
 * Base of the FS-29 master data controllers: the success envelope only. Each entity controller declares
 * its own routes, each with one marker (`@Perm` or `@SessionOnly`), as the brands controller does.
 */
export abstract class MasterRecordController {
  protected constructor(private readonly clock: Clock) {}

  protected ok(data: unknown, page?: unknown): envelope.SuccessEnvelope {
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
}
