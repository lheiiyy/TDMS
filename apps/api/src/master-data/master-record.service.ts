import { errors, masterData, scope as scopes, validate } from '@tdms/shared';
import type { AuditWriter } from '../database/audit.writer.js';
import type { FieldChange, HistoryWriter } from '../database/history.writer.js';
import type { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import type { UnitOfWork } from '../database/unit-of-work.js';
import { requireInScope } from '../authz/scope.js';
import type { MasterRecordRepository, MasterRecordRow } from './master-record.repository.js';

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

/** Audit event names of one entity (API-CONTRACT section 8.4; plan S5). There is no delete event. */
export interface MasterEvents {
  readonly created: string;
  readonly updated: string;
  readonly deactivated: string;
  readonly reactivated: string;
}

/** What makes one entity: its audit and history entity, id prefix, events and shared input rules. */
export interface MasterRecordSpec<C, U> {
  /** The table name; the `entity` of audit and history rows. */
  readonly entity: string;
  /** The FS-07 id prefix (`REG`, `POS`, `STN`, `PRG`). */
  readonly prefix: string;
  /** The entity in error texts (`region`). */
  readonly label: string;
  readonly events: MasterEvents;
  /** The cursor of the list is an id of this entity. */
  readonly idPattern: RegExp;
  readonly checkCreate: (body: unknown) => masterData.Checked<C>;
  readonly checkUpdate: (body: unknown) => masterData.Checked<U>;
  /** The editable fields that get a field history row when they change (ENT "History F"). */
  readonly historyFields: readonly string[];
}

export function check<T>(r: masterData.Checked<T>): T {
  if (!r.ok) throw validate.toError(r)!;
  return r.value;
}

const taken = () =>
  errors.validation([{ path: 'name', code: 'VALUE', message: 'Already in use.' }]);

/**
 * Shared service of the FS-29 master data entities: the FS-28 brands service in one place
 * (docs/patterns/master-data-api.md). Input is checked by the shared rules (validation kernel); every
 * change runs in one transaction with its field history and its audit row, so they commit or roll back
 * together; a stale `row_version` gives CONFLICT with the current record. There is no delete (FS-24).
 * Two hooks let an entity add its own rules: `checkInput` (before the transaction, for checks against
 * another module such as lookups) and `checkMerged` (inside it, on the record as it will be saved).
 */
export abstract class MasterRecordService<
  Row extends MasterRecordRow,
  C extends { name: string },
  U extends { rowVersion: number; name?: string },
> {
  protected constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: MasterRecordRepository<Row>,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
    private readonly spec: MasterRecordSpec<C, U>,
  ) {}

  /** Checks of the input against other modules, before the write transaction opens. None by default. */
  protected async checkInput(input: Partial<C>): Promise<void> {
    void input;
  }

  /** Checks of the record as it will be saved (old record with the changes), inside the transaction. */
  protected checkMerged(merged: Row): void {
    void merged;
  }

  /** One page; `query` is the raw query string object. */
  async list(query: unknown): Promise<{ items: Row[]; page: CursorPage }> {
    const q = check(masterData.checkListQuery(query, this.spec.idPattern));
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

  /** One record; unknown gives NOT_FOUND. */
  async get(id: string): Promise<Row> {
    return requireInScope(await this.uow.run((tx) => this.repo.findById(tx, scopes.SCOPE_ALL, id)));
  }

  async create(body: unknown, actor: Actor): Promise<Row> {
    const input = check(this.spec.checkCreate(body));
    await this.checkInput(input);
    return this.uow.run(async (tx) => {
      if (await this.repo.activeNameTaken(tx, input.name, null)) throw taken();
      const saved = await this.repo.insert(
        tx,
        { ...input, id: await this.ids.allocate(this.spec.prefix, undefined, tx) },
        actor.userId,
      );
      await this.writeAudit(tx, this.spec.events.created, saved.id, null, saved, actor, null);
      return saved;
    });
  }

  /** Edits the fields sent; `row_version` is required and at least one field. */
  async update(id: string, body: unknown, actor: Actor): Promise<Row> {
    const { rowVersion, ...rest } = check(this.spec.checkUpdate(body));
    const changes = rest as unknown as Partial<C> & Record<string, unknown>;
    await this.checkInput(changes);
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, id, rowVersion);
      this.checkMerged({ ...old, ...changes });
      if (
        changes.name !== undefined &&
        changes.name !== old.name &&
        old.status === 'active' &&
        (await this.repo.activeNameTaken(tx, changes.name, id))
      )
        throw taken();
      const saved = await this.repo.update(tx, id, rowVersion, changes, actor.userId);
      await this.writeHistory(tx, old, saved, this.spec.historyFields, actor);
      await this.writeAudit(tx, this.spec.events.updated, id, old, saved, actor, null);
      return saved;
    });
  }

  async deactivate(id: string, body: unknown, actor: Actor): Promise<Row> {
    return this.transition(id, body, actor, 'deactivate');
  }

  async reactivate(id: string, body: unknown, actor: Actor): Promise<Row> {
    return this.transition(id, body, actor, 'reactivate');
  }

  /**
   * Status change with history and audit. The same status again is no change: the current record is
   * returned and nothing is written. A reactivated record must not take a name another active one holds.
   */
  private async transition(
    id: string,
    body: unknown,
    actor: Actor,
    action: masterData.MasterAction,
  ): Promise<Row> {
    const input = check(masterData.checkTransition(body));
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, id, input.rowVersion);
      const t = masterData.masterTransition(old.status, action, this.spec.label);
      if (!t.changed) return old;
      if (action === 'reactivate' && (await this.repo.activeNameTaken(tx, old.name, id)))
        throw taken();
      const saved = await this.repo.update(
        tx,
        id,
        input.rowVersion,
        { status: t.next },
        actor.userId,
      );
      await this.writeHistory(tx, old, saved, ['status'], actor);
      const event =
        action === 'deactivate' ? this.spec.events.deactivated : this.spec.events.reactivated;
      await this.writeAudit(tx, event, id, old, saved, actor, input.reason);
      return saved;
    });
  }

  /** Locks the row; NOT_FOUND when missing, CONFLICT (with the current record) for a stale version. */
  private async lockedFor(tx: Transaction, id: string, rowVersion: number): Promise<Row> {
    const row = await this.repo.getForUpdate(tx, id);
    if (!row) throw errors.notFound();
    if (row.row_version !== rowVersion) throw errors.conflict(row);
    return row;
  }

  private async writeHistory(
    tx: Transaction,
    old: Row,
    now: Row,
    fields: readonly string[],
    actor: Actor,
  ): Promise<void> {
    const before = old as unknown as Record<string, unknown>;
    const after = now as unknown as Record<string, unknown>;
    const changes: FieldChange[] = [];
    for (const f of fields) {
      if (before[f] === after[f]) continue;
      changes.push({
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: this.spec.entity,
        recordId: now.id,
        field: f,
        oldValue: before[f],
        newValue: after[f],
        userId: actor.userId,
      });
    }
    await this.history.writeFields(tx, changes);
  }

  private async writeAudit(
    tx: Transaction,
    action: string,
    id: string,
    oldValue: Row | null,
    newValue: Row | null,
    actor: Actor,
    reason: string | null,
  ): Promise<void> {
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action,
      entity: this.spec.entity,
      recordId: id,
      oldValue,
      newValue,
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason,
    });
  }
}
