import 'reflect-metadata';
import {
  BASE_ROW,
  FakeMasterRepo,
  serviceFakes,
  type ServiceFakes,
} from '../../test-support/master-record-fakes.js';
import { RegionNotReferencedCheck } from './region-reference-check.port.js';
import type { RegionRow, RegionsRepository } from './regions.repository.js';
import { REGION_EVENTS, RegionsService } from './regions.service.js';

// FS-29 T2: RegionsService logic with a fake repository (no database). Regions are the first entity on the
// shared master record service, so this spec also covers its common behaviour.
const ACTOR = { userId: 'USR-0001', hrEmployeeNo: '900001' };

describe('RegionsService (unit, fake repository)', () => {
  let repo: FakeMasterRepo<RegionRow>;
  let f: ServiceFakes;
  let svc: RegionsService;
  const row = (over: Partial<RegionRow> = {}) =>
    repo.row({ id: 'REG-0001', name: 'North', ...over });

  beforeEach(() => {
    repo = new FakeMasterRepo<RegionRow>(BASE_ROW);
    f = serviceFakes();
    svc = new RegionsService(
      f.uow,
      repo as unknown as RegionsRepository,
      f.audit,
      f.history,
      f.ids,
    );
  });

  it('create trims the name, allocates a REG id and writes one audit row with the new value', async () => {
    const saved = await svc.create({ name: '  North  ' }, ACTOR);
    expect(saved).toMatchObject({ id: 'REG-0001', name: 'North', status: 'active' });
    expect(f.audits).toHaveLength(1);
    expect(f.audits[0]).toMatchObject({
      action: REGION_EVENTS.created,
      entity: 'regions',
      recordId: 'REG-0001',
      oldValue: null,
      userId: 'USR-0001',
      hrEmployeeNo: '900001',
    });
  });

  it('create refuses a bad body, an unknown field and a taken active name (any case); writes nothing', async () => {
    await expect(svc.create({ name: '' }, ACTOR)).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'name', code: 'LENGTH' }] },
    });
    await expect(svc.create({ name: 'N', code: 'N1' }, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'code', code: 'UNKNOWN_FIELD' }] },
    });
    repo.rows.set('REG-0009', row({ id: 'REG-0009', name: 'North' }));
    await expect(svc.create({ name: ' NORTH ' }, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
    expect(f.audits).toEqual([]);
  });

  it('update: stale row_version gives CONFLICT with the current record; unknown id NOT_FOUND; nothing written', async () => {
    repo.rows.set('REG-0001', row({ row_version: 3 }));
    await expect(
      svc.update('REG-0001', { row_version: 2, name: 'X' }, ACTOR),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { current: { row_version: 3, updated_by_name: 'Test' } },
    });
    await expect(
      svc.update('REG-0404', { row_version: 1, name: 'X' }, ACTOR),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.update('REG-0001', { name: 'X' }, ACTOR)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(repo.updates).toEqual([]);
    expect(f.audits).toEqual([]);
  });

  it('update writes field history and one audit row with old and new', async () => {
    repo.rows.set('REG-0001', row());
    const saved = await svc.update('REG-0001', { row_version: 1, name: ' South ' }, ACTOR);
    expect(saved).toMatchObject({ name: 'South', row_version: 2 });
    expect(f.changes.map((h) => [h.entity, h.field, h.oldValue, h.newValue])).toEqual([
      ['regions', 'name', 'North', 'South'],
    ]);
    expect(f.audits[0]).toMatchObject({
      action: REGION_EVENTS.updated,
      oldValue: { name: 'North' },
      newValue: { name: 'South' },
    });
  });

  it('update to a name another active region holds (any case) gives VALIDATION; a change of case of its own name is fine', async () => {
    repo.rows.set('REG-0001', row());
    repo.rows.set('REG-0002', row({ id: 'REG-0002', name: 'South' }));
    await expect(
      svc.update('REG-0001', { row_version: 1, name: 'SOUTH' }, ACTOR),
    ).rejects.toMatchObject({ details: { fields: [{ path: 'name', code: 'VALUE' }] } });
    const own = await svc.update('REG-0001', { row_version: 1, name: 'NORTH' }, ACTOR);
    expect(own.name).toBe('NORTH');
  });

  it('deactivate writes status history and an audit row with the reason; again is no change', async () => {
    repo.rows.set('REG-0001', row());
    const off = await svc.deactivate('REG-0001', { row_version: 1, reason: 'Merged' }, ACTOR);
    expect(off).toMatchObject({ status: 'inactive', row_version: 2 });
    expect(f.changes.map((h) => [h.field, h.oldValue, h.newValue])).toEqual([
      ['status', 'active', 'inactive'],
    ]);
    expect(f.audits[0]).toMatchObject({ action: REGION_EVENTS.deactivated, reason: 'Merged' });
    const again = await svc.deactivate('REG-0001', { row_version: 2 }, ACTOR);
    expect(again).toEqual(off);
    expect(f.audits).toHaveLength(1);
  });

  it('reactivate an inactive region; refused when its name is now held by another active region', async () => {
    repo.rows.set('REG-0001', row({ status: 'inactive' }));
    const on = await svc.reactivate('REG-0001', { row_version: 1 }, ACTOR);
    expect(on.status).toBe('active');
    expect(f.audits[0]).toMatchObject({ action: REGION_EVENTS.reactivated, reason: null });
    repo.rows.set('REG-0003', row({ id: 'REG-0003', name: 'north', status: 'inactive' }));
    await expect(svc.reactivate('REG-0003', { row_version: 1 }, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
  });

  it('list pages by cursor (REG ids only): has_more and next_cursor; the last page has no cursor', async () => {
    for (const i of [1, 2, 3])
      repo.rows.set(`REG-000${i}`, row({ id: `REG-000${i}`, name: `N${i}` }));
    const p1 = await svc.list({ page_size: '2' });
    expect(p1.items.map((b) => b.id)).toEqual(['REG-0001', 'REG-0002']);
    expect(p1.page).toEqual({
      mode: 'cursor',
      page: null,
      page_size: 2,
      total: null,
      has_more: true,
      next_cursor: 'REG-0002',
    });
    const p2 = await svc.list({ page_size: '2', cursor: 'REG-0002' });
    expect(p2.items.map((b) => b.id)).toEqual(['REG-0003']);
    expect(p2.page).toMatchObject({ has_more: false, next_cursor: null });
    await expect(svc.list({ cursor: 'BRD-0001' })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('get of an unknown id gives NOT_FOUND; there is no delete; nothing is referenced yet', async () => {
    await expect(svc.get('REG-0404')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((svc as unknown as Record<string, unknown>).delete).toBeUndefined();
    expect(await new RegionNotReferencedCheck().isReferenced()).toBe(false);
  });
});
