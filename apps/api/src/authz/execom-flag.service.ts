import { Injectable } from '@nestjs/common';
import { errors, matrixAdminRules as rules } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { MatrixAdminRepository } from './matrix-admin.repository.js';

/** The signed-in Admin (from the session only, never from the body; AR-02). */
export interface Actor {
  userId: string;
  hrEmployeeNo: string;
}

export interface ExecomFlagResult {
  id: string;
  execom_officer: boolean;
  row_version: number;
}

const USER_ID = /^USR-[0-9]{4}$/;

/**
 * Set or clear FLAG-001 (FS-22 item 1; D037, PERM-117). The flag is a column of the user, never a role: it is not
 * delegated and never reaches the effective roles (AMB-14). The change, `row_version` plus 1 and the audit row
 * (old and new value, reason) commit or roll back together. L3 (A): only clearing the last active holder is refused.
 */
@Injectable()
export class ExecomFlagService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: MatrixAdminRepository,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  async set(userId: string, body: unknown, actor: Actor): Promise<ExecomFlagResult> {
    const checked = rules.checkExecomFlagBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    if (!USER_ID.test(userId)) throw errors.notFound();

    return this.uow.run(async (tx) => {
      // Lock the holders first, then the target, in one fixed order for every flag change.
      const holders = await this.repo.lockActiveHolders(tx);
      const current = await this.repo.lockUser(tx, userId);
      if (!current) throw errors.notFound();
      const view = (u: { id: string; execomOfficer: boolean; rowVersion: number }) => ({
        id: u.id,
        execom_officer: u.execomOfficer,
        row_version: u.rowVersion,
      });
      if (current.rowVersion !== req.rowVersion) throw errors.conflict(view(current));
      if (current.execomOfficer === req.execomOfficer)
        throw errors.validation([
          { path: 'execom_officer', code: 'VALUE', message: 'Nothing would change.' },
        ]);
      if (req.execomOfficer && current.status !== 'active')
        throw errors.validation([
          { path: 'execom_officer', code: 'VALUE', message: 'The user is not active.' },
        ]);
      if (!req.execomOfficer && !rules.canClearExecomFlag(holders, userId))
        throw errors.blockedByRule(rules.RULE_LAST_HOLDER);

      const version = await this.repo.setFlag(
        tx,
        userId,
        req.execomOfficer,
        req.rowVersion,
        actor.userId,
      );
      if (version === null) throw errors.conflict(view(current));
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: req.execomOfficer ? 'USER.EXECOM_FLAG_SET' : 'USER.EXECOM_FLAG_CLEARED',
        entity: 'users',
        recordId: userId,
        oldValue: { execom_officer: current.execomOfficer },
        newValue: { execom_officer: req.execomOfficer },
        userId: actor.userId,
        hrEmployeeNo: actor.hrEmployeeNo,
        reason: req.reason,
      });
      return { id: userId, execom_officer: req.execomOfficer, row_version: version };
    });
  }
}
