import { Injectable } from '@nestjs/common';
import { errors, recycleRules } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { AdminDeletableRegistry } from './admin-delete.registry.js';
import { RecycleRepository, type BinRow, type BinRowWithSnapshot } from './recycle.repository.js';

/** The signed-in Admin (from the session only, never from the body; AR-02). */
export interface Actor {
  userId: string;
  hrEmployeeNo: string;
}

/** meta.page of a cursor list (API-CONTRACT section 6.1). */
export interface CursorPage {
  mode: 'cursor';
  page: null;
  page_size: number;
  total: null;
  has_more: boolean;
  next_cursor: string | null;
}

/** RULE-022: a record that others point to cannot be deleted, only deactivated. */
const RULE_REFERENCED = 'RULE-022';

/** The database error code (SQLSTATE) of a failed raw query, wherever the client put it; undefined if none. */
export function pgCodeOf(e: unknown): string | undefined {
  const seen = new Set<unknown>();
  const walk = (x: unknown, depth: number): string | undefined => {
    if (x === null || typeof x !== 'object' || depth > 6 || seen.has(x)) return undefined;
    seen.add(x);
    const o = x as Record<string, unknown>;
    for (const k of ['originalCode', 'sqlState', 'code']) {
      const v = o[k];
      if (typeof v === 'string' && /^[0-9A-Z]{5}$/.test(v) && /^[0-9]{2}/.test(v)) return v;
    }
    for (const k of ['meta', 'driverAdapterError', 'cause', 'error', 'kind']) {
      const r = walk(o[k], depth + 1);
      if (r) return r;
    }
    return undefined;
  };
  return walk(e, 0);
}

/**
 * `admin.delete`, `admin.restore` and the Recycle bin reads (API-CONTRACT section 8.15, PERM-114; D021;
 * WORKFLOWS `ADMIN.DELETED`, `ADMIN.RESTORED`). The reason is required. The row snapshot, the delete and the
 * audit row commit or roll back together; so do the re-insert, the restored mark and the audit row.
 */
@Injectable()
export class RecycleService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly registry: AdminDeletableRegistry,
    private readonly repo: RecycleRepository,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  async delete(
    body: unknown,
    actor: Actor,
  ): Promise<{ recycle_id: string; entity: string; id: string }> {
    const checked = recycleRules.checkDeleteRequest(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    const deletable = this.registry.get(req.entity);
    if (!deletable)
      throw errors.validation([
        { path: 'entity', code: 'VALUE', message: 'This entity cannot be deleted.' },
      ]);
    return this.uow.run(async (tx) => {
      const current = await deletable.load(tx, req.id);
      if (!current) throw errors.notFound();
      if (current.rowVersion !== req.rowVersion)
        throw errors.conflict({ ...current.row, row_version: current.rowVersion });
      if (await deletable.isReferenced(tx, req.id))
        throw errors.blockedByRule(
          RULE_REFERENCED,
          'A referenced record cannot be deleted; deactivate it instead.',
        );
      const snap = recycleRules.serializeSnapshot(current.row);
      if (!snap.ok)
        throw errors.validation([
          {
            path: 'id',
            code: snap.reason === 'TOO_LARGE' ? 'LENGTH' : 'TYPE',
            message: snap.reason === 'TOO_LARGE' ? 'Wrong length.' : 'Wrong type.',
          },
        ]);
      const recycleId = await this.ids.allocate('RCB', undefined, tx);
      // The snapshot is written first: a failed insert aborts the delete.
      await this.repo.insert(tx, {
        id: recycleId,
        tableName: req.entity,
        recordId: req.id,
        snapshotJson: snap.json,
        reason: req.reason,
        deletedBy: actor.userId,
      });
      if (!(await deletable.remove(tx, req.id, req.rowVersion))) throw errors.conflict(null);
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'ADMIN.DELETED',
        entity: req.entity,
        recordId: req.id,
        oldValue: { recycle_id: recycleId },
        userId: actor.userId,
        hrEmployeeNo: actor.hrEmployeeNo,
        reason: req.reason,
      });
      return { recycle_id: recycleId, entity: req.entity, id: req.id };
    });
  }

  async restore(
    body: unknown,
    actor: Actor,
  ): Promise<{ recycle_id: string; entity: string; id: string }> {
    const checked = recycleRules.checkRestoreRequest(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    return this.uow.run(async (tx) => {
      const bin = await this.repo.getForUpdate(tx, req.recycleId);
      if (!bin) throw errors.notFound();
      if (bin.restored_at !== null)
        throw errors.conflict({ recycle_id: bin.id, restored_at: bin.restored_at });
      const deletable = this.registry.get(bin.table_name);
      if (!deletable)
        throw errors.validation([
          { path: 'recycle_id', code: 'VALUE', message: 'This entity cannot be restored.' },
        ]);
      try {
        await deletable.reinsert(tx, bin.snapshot);
      } catch (e) {
        const kind = recycleRules.classifyRestoreError(pgCodeOf(e));
        if (kind === 'OTHER') throw e;
        // The whole transaction rolls back: the bin row stays unrestored and nothing is half done.
        throw errors.conflict(
          { recycle_id: bin.id, cause: kind },
          kind === 'DUPLICATE'
            ? 'A record with the same unique key already exists.'
            : 'A parent record of this row no longer exists.',
        );
      }
      if (!(await this.repo.markRestored(tx, bin.id, actor.userId)))
        throw errors.conflict({ recycle_id: bin.id });
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'ADMIN.RESTORED',
        entity: bin.table_name,
        recordId: bin.record_id,
        newValue: { recycle_id: bin.id },
        userId: actor.userId,
        hrEmployeeNo: actor.hrEmployeeNo,
        reason: req.reason,
      });
      return { recycle_id: bin.id, entity: bin.table_name, id: bin.record_id };
    });
  }

  async list(query: unknown): Promise<{ items: BinRow[]; page: CursorPage }> {
    const checked = recycleRules.checkListQuery(query);
    if (!checked.ok) throw errors.validation(checked.fields);
    const q = checked.value;
    return this.uow.run(async (tx) => {
      const rows = await this.repo.page(tx, q);
      const hasMore = rows.length > q.limit;
      const items = hasMore ? rows.slice(0, q.limit) : rows;
      const last = items[items.length - 1];
      return {
        items,
        page: {
          mode: 'cursor',
          page: null,
          page_size: q.limit,
          total: null,
          has_more: hasMore,
          next_cursor:
            hasMore && last
              ? recycleRules.encodeCursor({ at: last.deleted_at, id: last.id })
              : null,
        },
      };
    });
  }

  async get(id: string): Promise<BinRowWithSnapshot> {
    if (!recycleRules.isBinId(id)) throw errors.notFound();
    return this.uow.run(async (tx) => {
      const row = await this.repo.get(tx, id);
      if (!row) throw errors.notFound();
      return row;
    });
  }
}
