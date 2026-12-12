import { Injectable } from '@nestjs/common';
import { errors, permissionMatrix, permissionRules } from '@tdms/shared';
import type { CurrentSession } from '../auth/auth.service.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from '../settings/clock.port.js';
import { PermissionsRepository } from './permissions.repository.js';

/**
 * Answers "may this session user do PERM-nnn?" from the seeded matrix (FS-18). The role comes only from
 * the session (AR-02); nothing is read from the client. A deny writes one `PERMISSION.DENIED` audit row
 * (PERMISSIONS section 7, SL-11) in its own committed transaction, then throws FORBIDDEN.
 */
@Injectable()
export class PermissionService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: PermissionsRepository,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
    private readonly clock: Clock,
  ) {}

  /** The verdict for a role, without any audit row (used by the matrix tests and by `authorize`). */
  async check(roleCode: string, perm: string): Promise<permissionRules.PermissionVerdict> {
    if (!permissionMatrix.isPermId(perm)) return { allowed: false };
    const rows = await this.uow.run((tx) => this.repo.rowsFor(tx, roleCode, perm));
    return permissionRules.decide(rows, roleCode, perm, this.clock.now());
  }

  /** Returns the allowed scope kind, or audits the attempt and throws FORBIDDEN. */
  async authorize(session: CurrentSession, perm: string): Promise<permissionRules.StoredScopeKind> {
    const verdict = await this.check(session.user.roleCode, perm);
    if (verdict.allowed) return verdict.scopeKind;
    await this.uow.run(async (tx) => {
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'PERMISSION.DENIED',
        entity: 'role_permissions',
        recordId: perm,
        newValue: { perm, role: session.user.roleCode },
        userId: session.user.userId,
        hrEmployeeNo: session.user.hrEmployeeNo,
      });
    });
    throw errors.forbidden('You do not have permission to do this.');
  }
}
