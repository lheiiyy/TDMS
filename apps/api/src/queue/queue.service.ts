import { Injectable } from '@nestjs/common';
import { errors, queueRules } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from '../settings/clock.port.js';
import { DeactivationHookRegistry } from './deactivation-hook.registry.js';
import { QueueRepository, type QueueRow } from './queue.repository.js';

const ENTITY = 'reassignment_queue';

/** The signed-in user who resolves (from the session only, never from the body; AR-02). */
export interface Resolver {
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

/**
 * The reassignment queue (FS-24; DATA-MODEL ENT-115; D042; WF-013). `enqueueForDeactivation` is called by the
 * deactivation workflow (FS-36) inside its own transaction; the queue endpoints list and resolve. Every
 * resolve, with its `status_history` row and audit row, commits or rolls back as one.
 */
@Injectable()
export class QueueService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly hooks: DeactivationHookRegistry,
    private readonly repo: QueueRepository,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
    private readonly clock: Clock,
  ) {}

  /**
   * Runs every registered hook for a deactivated person and queues each open item with the previous owner and
   * the cause (D042). Joins the caller's transaction. An item that already has an open queue row is skipped.
   * Returns the ids of the new queue rows.
   */
  async enqueueForDeactivation(
    tx: Transaction,
    person: { id: string },
    cause: string,
    actorId?: string,
  ): Promise<string[]> {
    const created: string[] = [];
    for (const hook of this.hooks.all()) {
      for (const sourceId of await hook.findOpenItems(tx, person.id)) {
        const checked = queueRules.checkOpenItem({
          source_type: hook.sourceType,
          source_id: sourceId,
          previous_owner: person.id,
          reason: cause,
        });
        if (!checked.ok) throw errors.validation(checked.fields);
        const id = await this.ids.allocate('RAQ', undefined, tx);
        const item = checked.value;
        if (
          await this.repo.insert(tx, {
            id,
            sourceType: item.sourceType,
            sourceId: item.sourceId,
            previousOwner: item.previousOwner,
            reason: item.reason,
            createdBy: actorId ?? null,
          })
        )
          created.push(id);
      }
    }
    return created;
  }

  async list(query: unknown): Promise<{ items: QueueRow[]; page: CursorPage }> {
    const checked = queueRules.checkListQuery(query);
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
            hasMore && last ? queueRules.encodeCursor({ at: last.created_at, id: last.id }) : null,
        },
      };
    });
  }

  async reassign(id: string, body: unknown, by: Resolver): Promise<QueueRow> {
    const checked = queueRules.checkReassignRequest(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    return this.resolve(id, req.rowVersion, 'Reassigned', by, req.remark, async (tx, item) => {
      if (!(await this.repo.isActiveUser(tx, req.newAssignee)))
        throw errors.validation([
          { path: 'new_assignee', code: 'VALUE', message: 'Not an allowed value.' },
        ]);
      await this.hooks.get(item.source_type)?.onReassign?.(tx, item.source_id, req.newAssignee);
      return { newAssignee: req.newAssignee, auditReason: req.remark };
    });
  }

  async close(id: string, body: unknown, by: Resolver): Promise<QueueRow> {
    const checked = queueRules.checkCloseRequest(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    return this.resolve(id, req.rowVersion, 'Closed', by, req.reason, async (tx, item) => {
      await this.hooks.get(item.source_type)?.onClose?.(tx, item.source_id, req.reason);
      return { newAssignee: null, auditReason: req.reason };
    });
  }

  private async resolve(
    id: string,
    rowVersion: number,
    to: 'Reassigned' | 'Closed',
    by: Resolver,
    remark: string | null,
    apply: (
      tx: Transaction,
      item: QueueRow,
    ) => Promise<{ newAssignee: string | null; auditReason: string | null }>,
  ): Promise<QueueRow> {
    if (!queueRules.isQueueId(id)) throw errors.notFound();
    return this.uow.run(async (tx) => {
      const item = await this.repo.getForUpdate(tx, id);
      if (!item) throw errors.notFound();
      if (!queueRules.canTransition(item.status, to) || item.row_version !== rowVersion)
        throw errors.conflict(item);
      const { newAssignee, auditReason } = await apply(tx, item);
      const version = await this.repo.resolve(tx, {
        id,
        rowVersion,
        status: to,
        resolution: queueRules.resolutionOf(to),
        resolvedBy: by.userId,
        newAssignee,
        remark,
      });
      if (version === null) throw errors.conflict(await this.repo.getForUpdate(tx, id));
      await this.history.writeStatus(tx, {
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: ENTITY,
        recordId: id,
        fromStatus: 'Queued',
        toStatus: to,
        effectiveDate: this.clock.today(),
        remark,
        userId: by.userId,
      });
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: to === 'Reassigned' ? 'QUEUE.REASSIGNED' : 'QUEUE.CLOSED',
        entity: ENTITY,
        recordId: id,
        oldValue: { status: 'Queued', previous_owner: item.previous_owner },
        newValue: { status: to, ...(newAssignee ? { new_assignee: newAssignee } : {}) },
        userId: by.userId,
        hrEmployeeNo: by.hrEmployeeNo,
        reason: auditReason,
      });
      const after = await this.repo.getForUpdate(tx, id);
      return after!;
    });
  }
}
