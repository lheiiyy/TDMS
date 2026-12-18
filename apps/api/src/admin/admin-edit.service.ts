import { Injectable } from '@nestjs/common';
import { adminEditRules, errors } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { AdminEditRegistry } from './admin-edit.registry.js';
import { ClosedMonthPort } from './closed-month.port.js';

/** The signed-in Admin (from the session only, never from the body; AR-02). */
export interface Editor {
  userId: string;
  hrEmployeeNo: string;
}

export interface AdminEditResult {
  entity: string;
  id: string;
  row_version: number;
  changed_fields: string[];
  /** The open month of a closed-month correction (RULE-145), else null. */
  recorded_in_month: string | null;
}

/**
 * `admin.edit` (API-CONTRACT section 8.15, PERM-114; WORKFLOWS `ADMIN.EDITED`). The reason is required. The
 * owning entity checks the changes with its own schema; the change, `row_version` plus 1 and the audit row
 * (old and new values, reason) commit or roll back together. AMB-16: a record inside a closed month is
 * corrected only with the reason, the correction is recorded in the next open month, and the closed month's
 * stored results are not touched (this service never writes to a snapshot).
 */
@Injectable()
export class AdminEditService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly registry: AdminEditRegistry,
    private readonly months: ClosedMonthPort,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  async edit(body: unknown, actor: Editor): Promise<AdminEditResult> {
    const checked = adminEditRules.checkEditRequest(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    const editable = this.registry.get(req.entity);
    if (!editable)
      throw errors.validation([
        { path: 'entity', code: 'VALUE', message: 'This entity cannot be corrected.' },
      ]);
    const changes = editable.check(req.changes);

    return this.uow.run(async (tx) => {
      const current = await editable.load(tx, req.id);
      if (!current) throw errors.notFound();
      if (current.rowVersion !== req.rowVersion)
        throw errors.conflict({ ...current.values, row_version: current.rowVersion });
      const d = adminEditRules.diff(current.values, changes);
      if (d.fields.length === 0)
        throw errors.validation([
          { path: 'changes', code: 'VALUE', message: 'Nothing would change.' },
        ]);

      // AMB-16 / RULE-145.
      const closed = current.businessDate
        ? await this.months.isClosed(current.businessDate)
        : false;
      const decision = adminEditRules.decideClosedMonth({
        closed,
        reason: req.reason,
        nextOpenMonth:
          closed && current.businessDate
            ? await this.months.nextOpenMonth(current.businessDate)
            : null,
      });
      if (!decision.allowed) {
        if (decision.reason === 'REASON_REQUIRED')
          throw errors.validation([{ path: 'reason', code: 'REQUIRED', message: 'Required.' }]);
        throw errors.blockedByRule('RULE-145');
      }

      const version = await editable.save(tx, req.id, req.rowVersion, changes);
      if (version === null) {
        const now = await editable.load(tx, req.id);
        throw errors.conflict(now ? { ...now.values, row_version: now.rowVersion } : null);
      }
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'ADMIN.EDITED',
        entity: req.entity,
        recordId: req.id,
        oldValue: d.oldValue,
        newValue: adminEditRules.auditNewValue(d.newValue, decision.recordedInMonth),
        userId: actor.userId,
        hrEmployeeNo: actor.hrEmployeeNo,
        reason: req.reason,
      });
      return {
        entity: req.entity,
        id: req.id,
        row_version: version,
        changed_fields: d.fields,
        recorded_in_month: decision.recordedInMonth,
      };
    });
  }
}
