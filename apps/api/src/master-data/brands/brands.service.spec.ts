import 'reflect-metadata';
import type { AuditEntry, AuditWriter } from '../../database/audit.writer.js';
import type { FieldChange, HistoryWriter } from '../../database/history.writer.js';
import type { IdService } from '../../database/id.service.js';
import type { Transaction } from '../../database/transaction.js';
import type { UnitOfWork } from '../../database/unit-of-work.js';
import { NotReferencedCheck } from './brand-reference-check.port.js';
import type { BrandRow, BrandsRepository } from './brands.repository.js';
import { BRAND_EVENTS, BrandsService } from './brands.service.js';

// FS-28 T4: BrandsService logic with a fake repository (no database).
const TX = {} as Transaction;
const ACTOR = { userId: 'USR-0001', hrEmployeeNo: '900001' };

function row(over: Partial<BrandRow> = {}): BrandRow {
  return {
    id: 'BRD-0001',
    code: 'FIG',
    name: 'Figaro',
    colour: null,
    status: 'active',
    row_version: 1,
    created_at: '2026-12-12T00:00:00.000Z',
    updated_at: '2026-12-12T00:00:00.000Z',
    updated_by_name: 'Test',
    ...over,
  };
}

class FakeRepo {
  rows = new Map<string, BrandRow>();
  takenNames = new Set<string>();
  updates: unknown[] = [];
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
  async codeTaken(_tx: unknown, code: string) {
    return [...this.rows.values()].some((r) => r.code.toLowerCase() === code.toLowerCase());
  }
  async activeNameTaken(_tx: unknown, name: string, exceptId: string | null) {
    return (
      this.takenNames.has(name) ||
      [...this.rows.values()].some(
        (r) => r.name === name && r.status === 'active' && r.id !== exceptId,
      )
    );
  }
  async insert(_tx: unknown, r: { id: string; code: string; name: string; colour: string | null }) {
    const saved = row(r);
    this.rows.set(r.id, saved);
    return saved;
  }
  async update(_tx: unknown, id: string, v: number, changes: Partial<BrandRow>) {
    this.updates.push({ id, v, changes });
    const old = this.rows.get(id)!;
    const saved = { ...old, ...changes, row_version: old.row_version + 1 };
    this.rows.set(id, saved);
    return saved;
  }
}

describe('BrandsService (unit, fake repository)', () => {
  let repo: FakeRepo;
  let audits: AuditEntry[];
  let history: FieldChange[];
  let svc: BrandsService;
  let n: number;

  beforeEach(() => {
    repo = new FakeRepo();
    audits = [];
    history = [];
    n = 0;
    const uow = {
      run: <T>(fn: (tx: Transaction) => Promise<T>) => fn(TX),
    } as unknown as UnitOfWork;
    const audit = {
      write: async (_tx: unknown, e: AuditEntry) => void audits.push(e),
    } as unknown as AuditWriter;
    const hist = {
      writeFields: async (_tx: unknown, c: FieldChange[]) => void history.push(...c),
    } as unknown as HistoryWriter;
    const ids = {
      allocate: async (p: string) => `${p}-${String(++n).padStart(4, '0')}`,
    } as unknown as IdService;
    svc = new BrandsService(uow, repo as unknown as BrandsRepository, audit, hist, ids);
  });

  it('create checks the body, allocates a BRD id and writes one audit row with the new value', async () => {
    const saved = await svc.create({ code: 'FIG', name: 'Figaro', colour: '' }, ACTOR);
    expect(saved).toMatchObject({ id: 'BRD-0001', code: 'FIG', colour: null });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: BRAND_EVENTS.created,
      entity: 'brands',
      recordId: 'BRD-0001',
      oldValue: null,
      userId: 'USR-0001',
      hrEmployeeNo: '900001',
    });
  });

  it('create stores the trimmed name and checks the trimmed name for duplicates (FS-29 S9)', async () => {
    const saved = await svc.create({ code: 'FIG', name: '  Figaro  ' }, ACTOR);
    expect(saved.name).toBe('Figaro');
    await expect(svc.create({ code: 'NEW', name: ' Figaro' }, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
  });

  it('create refuses a bad body, a taken code and a taken active name with VALIDATION and writes nothing', async () => {
    await expect(svc.create({ code: 'x', name: '' }, ACTOR)).rejects.toMatchObject({
      code: 'VALIDATION',
      details: {
        fields: [
          { path: 'code', code: 'FORMAT' },
          { path: 'name', code: 'LENGTH' },
        ],
      },
    });
    repo.rows.set('BRD-0009', row({ id: 'BRD-0009', code: 'FIG', name: 'Old' }));
    await expect(svc.create({ code: 'FIG', name: 'New' }, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'code', code: 'VALUE' }] },
    });
    await expect(svc.create({ code: 'NEW', name: 'Old' }, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
    expect(audits).toEqual([]);
  });

  it('update with a stale row_version gives CONFLICT carrying the current record, and writes nothing', async () => {
    repo.rows.set('BRD-0001', row({ row_version: 3 }));
    await expect(
      svc.update('BRD-0001', { row_version: 2, name: 'X' }, ACTOR),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { current: { row_version: 3, updated_by_name: 'Test' } },
    });
    expect(repo.updates).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('update of an unknown brand gives NOT_FOUND; a missing row_version gives VALIDATION', async () => {
    await expect(
      svc.update('BRD-0404', { row_version: 1, name: 'X' }, ACTOR),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(svc.update('BRD-0001', { name: 'X' }, ACTOR)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('update writes field history for changed fields only and one audit row with old and new', async () => {
    repo.rows.set('BRD-0001', row());
    const saved = await svc.update(
      'BRD-0001',
      { row_version: 1, name: 'Figaro 2', colour: '#ABCDEF' },
      ACTOR,
    );
    expect(saved).toMatchObject({ name: 'Figaro 2', colour: '#ABCDEF', row_version: 2 });
    expect(history.map((h) => [h.field, h.oldValue, h.newValue])).toEqual([
      ['name', 'Figaro', 'Figaro 2'],
      ['colour', null, '#ABCDEF'],
    ]);
    expect(audits[0]).toMatchObject({
      action: BRAND_EVENTS.updated,
      oldValue: { name: 'Figaro' },
      newValue: { name: 'Figaro 2' },
    });
  });

  it('update to a name another active brand holds gives VALIDATION', async () => {
    repo.rows.set('BRD-0001', row());
    repo.rows.set('BRD-0002', row({ id: 'BRD-0002', code: 'ANG', name: 'Angel' }));
    await expect(
      svc.update('BRD-0001', { row_version: 1, name: 'Angel' }, ACTOR),
    ).rejects.toMatchObject({
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
  });

  it('deactivate writes status history and an audit row with the reason; again is no change', async () => {
    repo.rows.set('BRD-0001', row());
    const off = await svc.deactivate('BRD-0001', { row_version: 1, reason: 'Closed' }, ACTOR);
    expect(off).toMatchObject({ status: 'inactive', row_version: 2 });
    expect(history.map((h) => [h.field, h.oldValue, h.newValue])).toEqual([
      ['status', 'active', 'inactive'],
    ]);
    expect(audits[0]).toMatchObject({ action: BRAND_EVENTS.deactivated, reason: 'Closed' });
    const again = await svc.deactivate('BRD-0001', { row_version: 2 }, ACTOR);
    expect(again).toEqual(off);
    expect(audits).toHaveLength(1);
  });

  it('reactivate an inactive brand; refused when its name is now held by another active brand', async () => {
    repo.rows.set('BRD-0001', row({ status: 'inactive' }));
    const on = await svc.reactivate('BRD-0001', { row_version: 1 }, ACTOR);
    expect(on.status).toBe('active');
    expect(audits[0]).toMatchObject({ action: BRAND_EVENTS.reactivated, reason: null });
    repo.rows.set(
      'BRD-0003',
      row({ id: 'BRD-0003', code: 'X3', name: 'Same', status: 'inactive' }),
    );
    repo.takenNames.add('Same');
    await expect(svc.reactivate('BRD-0003', { row_version: 1 }, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
  });

  it('list pages by cursor: has_more and next_cursor; the last page has no cursor', async () => {
    for (const i of [1, 2, 3])
      repo.rows.set(`BRD-000${i}`, row({ id: `BRD-000${i}`, code: `B${i}`, name: `N${i}` }));
    const p1 = await svc.list({ page_size: '2' });
    expect(p1.items.map((b) => b.id)).toEqual(['BRD-0001', 'BRD-0002']);
    expect(p1.page).toEqual({
      mode: 'cursor',
      page: null,
      page_size: 2,
      total: null,
      has_more: true,
      next_cursor: 'BRD-0002',
    });
    const p2 = await svc.list({ page_size: '2', cursor: 'BRD-0002' });
    expect(p2.items.map((b) => b.id)).toEqual(['BRD-0003']);
    expect(p2.page).toMatchObject({ has_more: false, next_cursor: null });
    await expect(svc.list({ page_size: '99' })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('get of an unknown id gives NOT_FOUND', async () => {
    await expect(svc.get('BRD-0404')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('has no delete method (plan L3)', () => {
    expect((svc as unknown as Record<string, unknown>).delete).toBeUndefined();
  });

  it('the temporary reference check says nothing is referenced (plan L4)', async () => {
    expect(await new NotReferencedCheck().isReferenced()).toBe(false);
  });
});
