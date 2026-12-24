import { Injectable } from '@nestjs/common';
import { errors, masterData, scope as scopes, validate } from '@tdms/shared';
import { AuditWriter } from '../../database/audit.writer.js';
import { HistoryWriter, type FieldChange } from '../../database/history.writer.js';
import { IdService } from '../../database/id.service.js';
import type { Transaction } from '../../database/transaction.js';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { requireInScope } from '../../authz/scope.js';
import { BrandsRepository, type BrandRow } from './brands.repository.js';

const ENTITY = 'brands';

/** The signed-in user who makes the change (from the session only, never from the body; AR-02). */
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

/** Audit event names (API-CONTRACT section 8.4: `MASTER.<ENTITY>.*`). There is no delete event (plan L3). */
export const BRAND_EVENTS = {
  created: 'MASTER.BRAND.CREATED',
  updated: 'MASTER.BRAND.UPDATED',
  deactivated: 'MASTER.BRAND.DEACTIVATED',
  reactivated: 'MASTER.BRAND.REACTIVATED',
} as const;

function check<T>(r: masterData.Checked<T>): T {
  if (!r.ok) throw validate.toError(r)!;
  return r.value;
}

const taken = (path: 'code' | 'name') =>
  errors.validation([{ path, code: 'VALUE', message: 'Already in use.' }]);

/**
 * BrandsService (FS-28; DATA-MODEL ENT-010; API-CONTRACT section 8.4). The reference implementation of a
 * master data service: input is checked by the shared rules (validation kernel); every change runs in one
 * transaction with its field history (ENT-010 "History F") and its audit row, so they commit or roll back
 * together; a stale `row_version` gives CONFLICT with the current record. `code` is permanent. There is no
 * delete (Leo, plan L3; FS-24 Recycle bin). Brands are organisation-wide: reads use the `all` scope.
 */
@Injectable()
export class BrandsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: BrandsRepository,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
  ) {}

  /** One page of brands; `query` is the raw query string object. */
  async list(query: unknown): Promise<{ items: BrandRow[]; page: CursorPage }> {
    const q = check(masterData.checkBrandListQuery(query));
    const rows = await this.uow.run((tx) =>
      this.repo.listPage(tx, scopes.SCOPE_ALL, {
        status: q.status,
        after: q.after,
        limit: q.pageSize + 1,
      }),
    );
    const hasMore = rows.length > q.pageSize;
    const items = hasMore ? rows.slice(0, q.pageSize) : rows;
    return {
      items,
      page: {
        mode: 'cursor',
        page: null,
        page_size: q.pageSize,
        total: null,
        has_more: hasMore,
        next_cursor: hasMore ? items[items.length - 1]!.id : null,
      },
    };
  }

  /** One brand; unknown gives NOT_FOUND. */
  async get(id: string): Promise<BrandRow> {
    return requireInScope(await this.uow.run((tx) => this.repo.findById(tx, scopes.SCOPE_ALL, id)));
  }

  async create(body: unknown, actor: Actor): Promise<BrandRow> {
    const input = check(masterData.checkBrandCreate(body));
    return this.uow.run((tx) => this.insertIn(tx, input, actor));
  }

  /** The same create inside the caller's transaction (FS-32 S3, the import commit); it opens none of its own. */
  async createIn(tx: Transaction, body: unknown, actor: Actor): Promise<BrandRow> {
    return this.insertIn(tx, check(masterData.checkBrandCreate(body)), actor);
  }

  private async insertIn(
    tx: Transaction,
    input: masterData.BrandCreateInput,
    actor: Actor,
  ): Promise<BrandRow> {
    if (await this.repo.codeTaken(tx, input.code)) throw taken('code');
    if (await this.repo.activeNameTaken(tx, input.name, null)) throw taken('name');
    const saved = await this.repo.insert(
      tx,
      { id: await this.ids.allocate('BRD', undefined, tx), ...input },
      actor.userId,
    );
    await this.writeAudit(tx, BRAND_EVENTS.created, saved.id, null, saved, actor, null);
    return saved;
  }

  /** Edits name and colour; `code` is permanent and is not a field of the body. */
  async update(id: string, body: unknown, actor: Actor): Promise<BrandRow> {
    const input = check(masterData.checkBrandUpdate(body));
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, id, input.rowVersion);
      const changes: { name?: string; colour?: string | null } = {};
      if (input.name !== undefined) changes.name = input.name;
      if ('colour' in input) changes.colour = input.colour ?? null;
      if (
        changes.name !== undefined &&
        changes.name !== old.name &&
        old.status === 'active' &&
        (await this.repo.activeNameTaken(tx, changes.name, id))
      )
        throw taken('name');
      const saved = await this.repo.update(tx, id, input.rowVersion, changes, actor.userId);
      await this.writeHistory(tx, old, saved, ['name', 'colour'], actor);
      await this.writeAudit(tx, BRAND_EVENTS.updated, id, old, saved, actor, null);
      return saved;
    });
  }

  async deactivate(id: string, body: unknown, actor: Actor): Promise<BrandRow> {
    return this.transition(id, body, actor, 'deactivate');
  }

  async reactivate(id: string, body: unknown, actor: Actor): Promise<BrandRow> {
    return this.transition(id, body, actor, 'reactivate');
  }

  /**
   * Status change with history and audit. The same status again is no change: the current record is
   * returned and nothing is written. A reactivated brand must not take a name another active brand holds.
   */
  private async transition(
    id: string,
    body: unknown,
    actor: Actor,
    action: masterData.BrandAction,
  ): Promise<BrandRow> {
    const input = check(masterData.checkBrandTransition(body));
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, id, input.rowVersion);
      const t = masterData.brandTransition(old.status, action);
      if (!t.changed) return old;
      if (action === 'reactivate' && (await this.repo.activeNameTaken(tx, old.name, id)))
        throw taken('name');
      const saved = await this.repo.update(
        tx,
        id,
        input.rowVersion,
        { status: t.next },
        actor.userId,
      );
      await this.writeHistory(tx, old, saved, ['status'], actor);
      const event = action === 'deactivate' ? BRAND_EVENTS.deactivated : BRAND_EVENTS.reactivated;
      await this.writeAudit(tx, event, id, old, saved, actor, input.reason);
      return saved;
    });
  }

  /** Locks the row; NOT_FOUND when missing, CONFLICT (with the current record) for a stale version. */
  private async lockedFor(tx: Transaction, id: string, rowVersion: number): Promise<BrandRow> {
    const row = await this.repo.getForUpdate(tx, id);
    if (!row) throw errors.notFound();
    if (row.row_version !== rowVersion) throw errors.conflict(row);
    return row;
  }

  private async writeHistory(
    tx: Transaction,
    old: BrandRow,
    now: BrandRow,
    fields: ('name' | 'colour' | 'status')[],
    actor: Actor,
  ): Promise<void> {
    const changes: FieldChange[] = [];
    for (const f of fields) {
      if (old[f] === now[f]) continue;
      changes.push({
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: ENTITY,
        recordId: now.id,
        field: f,
        oldValue: old[f],
        newValue: now[f],
        userId: actor.userId,
      });
    }
    await this.history.writeFields(tx, changes);
  }

  private async writeAudit(
    tx: Transaction,
    action: string,
    id: string,
    oldValue: BrandRow | null,
    newValue: BrandRow | null,
    actor: Actor,
    reason: string | null,
  ): Promise<void> {
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action,
      entity: ENTITY,
      recordId: id,
      oldValue,
      newValue,
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason,
    });
  }
}
