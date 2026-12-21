import { Injectable } from '@nestjs/common';
import { errors, matrixAdminRules as rules } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from '../settings/clock.port.js';
import type { Actor } from './execom-flag.service.js';
import { MatrixAdminRepository } from './matrix-admin.repository.js';

export interface CellDto {
  permission_code: string;
  role_code: string;
  decision: 'allow' | 'deny';
  scope_kind: string;
  effective_from: string | null;
}

export interface EditedCellDto extends CellDto {
  id: string;
  supersedes_id: string | null;
}

const dto = (c: rules.CellInForce): CellDto => ({
  permission_code: c.permissionCode,
  role_code: c.roleCode,
  decision: c.decision,
  scope_kind: c.scopeKind,
  effective_from: c.effectiveFrom ? c.effectiveFrom.toISOString() : null,
});

/**
 * The permission matrix editor (FS-22 items 2 and 3; D094 (a), PERM-118). The read comes from the database on
 * every request (AR-08), never from the seed file. An edit is one to ten new superseding rows in one
 * transaction with one `PERMISSION_MATRIX.EDITED` audit row; the guard reads the table on every request, so the
 * change counts from the next request. Locked cells (L2 A) and an Admin lock-out (L1 A) are refused.
 */
@Injectable()
export class MatrixAdminService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: MatrixAdminRepository,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
    private readonly clock: Clock,
  ) {}

  async read(): Promise<{ cells: CellDto[] }> {
    const now = this.clock.now();
    const rows = await this.uow.run((tx) => this.repo.matrixRows(tx));
    return { cells: rules.cellsInForce(rows, now).map(dto) };
  }

  async edit(body: unknown, actor: Actor): Promise<{ cells: EditedCellDto[] }> {
    const checked = rules.validateMatrixEdits(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const { reason, edits } = checked.value;
    for (const e of edits) {
      const locked = rules.lockedCellRule(e.permissionCode, e.roleCode);
      if (locked) throw errors.blockedByRule(locked);
    }
    const now = this.clock.now();

    return this.uow.run(async (tx) => {
      const before = rules.cellsInForce(await this.repo.matrixRows(tx), now);
      const find = (cells: rules.CellInForce[], p: string, r: string) =>
        cells.find((c) => c.permissionCode === p && c.roleCode === r)!;
      const nothing: { path: string; code: string; message: string }[] = [];
      edits.forEach((e, i) => {
        const cur = find(before, e.permissionCode, e.roleCode);
        if (cur.id !== null && cur.decision === e.decision && cur.scopeKind === e.scopeKind)
          nothing.push({ path: `edits.${i}`, code: 'VALUE', message: 'Nothing would change.' });
      });
      if (nothing.length > 0) throw errors.validation(nothing);

      const out: EditedCellDto[] = [];
      for (const e of edits) {
        const cur = find(before, e.permissionCode, e.roleCode);
        const id = await this.ids.allocate('RPM', undefined, tx);
        const done = await this.repo.insertCell(tx, {
          id,
          roleCode: e.roleCode,
          permissionCode: e.permissionCode,
          decision: e.decision,
          scopeKind: e.scopeKind,
          effectiveFrom: now,
          supersedesId: cur.id,
          createdBy: actor.userId,
        });
        // The same cell edited twice at one instant, or a row already superseded: never a silent overwrite.
        if (done === 'duplicate') throw errors.conflict(null);
        out.push({
          id,
          supersedes_id: cur.id,
          permission_code: e.permissionCode,
          role_code: e.roleCode,
          decision: e.decision,
          scope_kind: e.scopeKind,
          effective_from: now.toISOString(),
        });
      }

      // L1 (A): re-read the result of the edits before commit; refuse an Admin lock-out.
      const after = rules.cellsInForce(await this.repo.matrixRows(tx), now);
      const lockOut = rules.wouldLockOutAdmin({
        adminCells: after.filter((c) => c.roleCode === 'admin'),
        activeAdmins: await this.repo.countActiveAdmins(tx),
      });
      if (lockOut) throw errors.blockedByRule(rules.RULE_ADMIN_LOCKOUT);

      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'PERMISSION_MATRIX.EDITED',
        entity: 'role_permissions',
        // One audit row per request; the new row ids are in new_value.
        recordId: 'permission-matrix',
        oldValue: {
          cells: edits.map((e) => {
            const c = find(before, e.permissionCode, e.roleCode);
            return { id: c.id, ...dto(c) };
          }),
        },
        newValue: { cells: out },
        userId: actor.userId,
        hrEmployeeNo: actor.hrEmployeeNo,
        reason,
      });
      return { cells: out };
    });
  }
}
