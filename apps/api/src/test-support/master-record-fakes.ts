import type { AuditEntry, AuditWriter } from '../database/audit.writer.js';
import type { FieldChange, HistoryWriter } from '../database/history.writer.js';
import type { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import type { UnitOfWork } from '../database/unit-of-work.js';
import type { MasterRecordRow } from '../master-data/master-record.repository.js';

/**
 * FS-29: fakes for the unit specs of the master data services (no database). The fake repository keeps
 * rows in a map and compares active names without regard to case, as the real one does (plan S9).
 */
export class FakeMasterRepo<Row extends MasterRecordRow> {
  rows = new Map<string, Row>();
  updates: { id: string; v: number; changes: Record<string, unknown> }[] = [];
  constructor(private readonly defaults: Omit<Row, 'id' | 'name'>) {}

  row(over: Partial<Row> & { id: string; name: string }): Row {
    return { ...this.defaults, ...over } as Row;
  }
  async listPage(
    _tx: unknown,
    _s: unknown,
    o: { status: string; after: string | null; limit: number },
  ) {
    return [...this.rows.values()]
      .filter((r) => o.status === 'all' || r.status === o.status)
      .filter((r) => o.after === null || r.id > o.after)
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, o.limit);
  }
  async findById(_tx: unknown, _s: unknown, id: string) {
    return this.rows.get(id) ?? null;
  }
  async getForUpdate(_tx: unknown, id: string) {
    return this.rows.get(id) ?? null;
  }
  /** The column inside which the active name is unique (locations: `brand_id`); none means the whole table. */
  groupField: string | null = null;
  async activeNameTaken(_tx: unknown, name: string, exceptId: string | null, group?: unknown) {
    return [...this.rows.values()].some(
      (r) =>
        r.name.toLowerCase() === name.toLowerCase() &&
        r.status === 'active' &&
        r.id !== exceptId &&
        (this.groupField === null || (r as Record<string, unknown>)[this.groupField] === group),
    );
  }
  async insert(_tx: unknown, r: { id: string; name: string } & Record<string, unknown>) {
    const saved = this.row(r as Partial<Row> & { id: string; name: string });
    this.rows.set(r.id, saved);
    return saved;
  }
  async update(_tx: unknown, id: string, v: number, changes: Record<string, unknown>) {
    this.updates.push({ id, v, changes });
    const old = this.rows.get(id)!;
    const saved = { ...old, ...changes, row_version: old.row_version + 1 } as Row;
    this.rows.set(id, saved);
    return saved;
  }
}

export interface ServiceFakes {
  uow: UnitOfWork;
  audit: AuditWriter;
  history: HistoryWriter;
  ids: IdService;
  audits: AuditEntry[];
  changes: FieldChange[];
}

/** A unit of work that runs the callback at once, and writers that record what they were given. */
export function serviceFakes(): ServiceFakes {
  const TX = {} as Transaction;
  const audits: AuditEntry[] = [];
  const changes: FieldChange[] = [];
  let n = 0;
  return {
    uow: { run: <T>(fn: (tx: Transaction) => Promise<T>) => fn(TX) } as unknown as UnitOfWork,
    audit: {
      write: async (_tx: unknown, e: AuditEntry) => void audits.push(e),
    } as unknown as AuditWriter,
    history: {
      writeFields: async (_tx: unknown, c: FieldChange[]) => void changes.push(...c),
    } as unknown as HistoryWriter,
    ids: {
      allocate: async (p: string) => `${p}-${String(++n).padStart(4, '0')}`,
    } as unknown as IdService,
    audits,
    changes,
  };
}

/** The base columns of a fake row. */
export const BASE_ROW = {
  status: 'active' as const,
  row_version: 1,
  created_at: '2026-12-12T00:00:00.000Z',
  updated_at: '2026-12-12T00:00:00.000Z',
  updated_by_name: 'Test',
};
