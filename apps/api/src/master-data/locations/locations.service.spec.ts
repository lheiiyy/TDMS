import 'reflect-metadata';
import { errors } from '@tdms/shared';
import type { LookupService } from '../../lookups/lookup.service.js';
import {
  BASE_ROW,
  FakeMasterRepo,
  serviceFakes,
  type ServiceFakes,
} from '../../test-support/master-record-fakes.js';
import { FixedClock } from '../../settings/clock.port.js';
import type { BrandsService } from '../brands/brands.service.js';
import type { RegionsService } from '../regions/regions.service.js';
import type { LocationRow, LocationsRepository } from './locations.repository.js';
import { LOCATION_EVENTS, LocationsService } from './locations.service.js';

// FS-29 T9: LocationsService with fakes (no database): lookups, brand and region checks, the dates rule,
// the name unique inside one brand, and WF-011 (reason required, status_history row).
const ACTOR = { userId: 'USR-0001', hrEmployeeNo: '900001' };
const GOOD = { location_type: 'Store', name: 'Store One', brand_id: 'BRD-0001' };

describe('LocationsService (unit, fake repository and lookups)', () => {
  let repo: FakeMasterRepo<LocationRow>;
  let f: ServiceFakes;
  let svc: LocationsService;
  let asked: string[];
  let statuses: Record<string, unknown>[];

  beforeEach(() => {
    repo = new FakeMasterRepo<LocationRow>({
      ...BASE_ROW,
      location_type: 'Store',
      brand_id: 'BRD-0001',
      region_id: null,
      date_opened: null,
      date_closed: null,
      visit_frequency: null,
      ownership_type: null,
      address: null,
    });
    // The fake compares names across every brand; the real repository compares inside one brand.
    repo.activeNameTaken = async (_t, name, exceptId, group) =>
      [...repo.rows.values()].some(
        (r) =>
          r.brand_id === group &&
          r.name.toLowerCase() === name.toLowerCase() &&
          r.status === 'active' &&
          r.id !== exceptId,
      );
    f = serviceFakes();
    statuses = [];
    (f.history as unknown as { writeStatus: unknown }).writeStatus = async (
      _tx: unknown,
      c: Record<string, unknown>,
    ) => void statuses.push(c);
    asked = [];
    const lookups = {
      list: async (category: string) => {
        asked.push(category);
        return category === 'location_type'
          ? [{ value: 'Store' }, { value: 'Office' }]
          : [{ value: 'Monthly' }];
      },
    } as unknown as LookupService;
    const brands = {
      get: async (id: string) => {
        if (id === 'BRD-0001') return { status: 'active' };
        if (id === 'BRD-0002') return { status: 'inactive' };
        throw errors.notFound();
      },
    } as unknown as BrandsService;
    const regions = {
      get: async (id: string) => {
        if (id === 'REG-0001') return { status: 'active' };
        throw errors.notFound();
      },
    } as unknown as RegionsService;
    svc = new LocationsService(
      f.uow,
      repo as unknown as LocationsRepository,
      f.audit,
      f.history,
      f.ids,
      lookups,
      brands,
      regions,
      new FixedClock('2026-12-20'),
    );
  });

  const fieldsOf = (e: unknown) => (e as { details: { fields: unknown[] } }).details.fields;

  it('create checks the lookups, the brand and the region, then audits LOCATION.CREATED', async () => {
    const saved = await svc.create(
      { ...GOOD, region_id: 'REG-0001', visit_frequency: 'Monthly', date_opened: '2026-01-05' },
      ACTOR,
    );
    expect(saved).toMatchObject({ id: 'LOC-0001', brand_id: 'BRD-0001', region_id: 'REG-0001' });
    expect(asked).toEqual(['location_type', 'visit_frequency']);
    expect(f.audits.map((a) => [a.action, a.entity])).toEqual([
      [LOCATION_EVENTS.created, 'locations'],
    ]);
    expect(LOCATION_EVENTS.deactivated).toBe('LOCATION.DEACTIVATED');
  });

  it('an unknown location type, visit frequency, brand, inactive brand or unknown region is VALIDATION', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ location_type: 'Warehouse' }, 'location_type'],
      [{ visit_frequency: 'Daily' }, 'visit_frequency'],
      [{ brand_id: 'BRD-0009' }, 'brand_id'],
      [{ brand_id: 'BRD-0002' }, 'brand_id'],
      [{ region_id: 'REG-0009' }, 'region_id'],
    ];
    for (const [over, path] of cases) {
      const e = await svc.create({ ...GOOD, ...over }, ACTOR).catch((x: unknown) => x);
      expect({ path, fields: fieldsOf(e) }).toEqual({
        path,
        fields: [{ path, code: 'VALUE', message: 'Not an allowed value.' }],
      });
    }
    expect(f.audits).toEqual([]);
    expect(repo.rows.size).toBe(0);
  });

  it('the active name is unique inside one brand, without regard to case', async () => {
    await svc.create(GOOD, ACTOR);
    await expect(svc.create({ ...GOOD, name: 'STORE one' }, ACTOR)).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'name' }] },
    });
  });

  it('update: the closing date must not be before the saved opening date; nothing is written', async () => {
    repo.rows.set('LOC-0001', repo.row({ id: 'LOC-0001', name: 'A', date_opened: '2026-05-01' }));
    await expect(
      svc.update('LOC-0001', { row_version: 1, date_closed: '2026-04-30' }, ACTOR),
    ).rejects.toMatchObject({ details: { fields: [{ path: 'date_closed', code: 'RANGE' }] } });
    expect(repo.updates).toEqual([]);
    const ok = await svc.update('LOC-0001', { row_version: 1, date_closed: '2026-06-01' }, ACTOR);
    expect(ok.date_closed).toBe('2026-06-01');
    expect(f.changes.map((c) => c.field)).toEqual(['date_closed']);
  });

  it('WF-011: deactivate needs a reason, defaults the date to today and writes one status record', async () => {
    repo.rows.set('LOC-0001', repo.row({ id: 'LOC-0001', name: 'A' }));
    await expect(svc.deactivate('LOC-0001', { row_version: 1 }, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'reason', code: 'REQUIRED' }] },
    });
    expect(statuses).toEqual([]);
    const off = await svc.deactivate('LOC-0001', { row_version: 1, reason: 'Closed' }, ACTOR);
    expect(off.status).toBe('inactive');
    expect(statuses).toEqual([
      {
        id: 'HIS-0002',
        entity: 'locations',
        recordId: 'LOC-0001',
        fromStatus: 'active',
        toStatus: 'inactive',
        effectiveDate: '2026-12-20',
        remark: 'Closed',
        userId: 'USR-0001',
      },
    ]);
    expect(f.audits.at(-1)).toMatchObject({ action: 'LOCATION.DEACTIVATED', reason: 'Closed' });
    // The same status again is no change: nothing more is written.
    const again = await svc.deactivate('LOC-0001', { row_version: 2, reason: 'Closed' }, ACTOR);
    expect(again.row_version).toBe(2);
    expect(statuses).toHaveLength(1);
  });

  it('WF-011: an explicit effective date is recorded; reactivation writes the way back', async () => {
    repo.rows.set('LOC-0001', repo.row({ id: 'LOC-0001', name: 'A' }));
    await svc.deactivate(
      'LOC-0001',
      { row_version: 1, reason: 'Lease ended', effective_date: '2026-12-31' },
      ACTOR,
    );
    expect(statuses[0]).toMatchObject({ effectiveDate: '2026-12-31' });
    await svc.reactivate('LOC-0001', { row_version: 2 }, ACTOR);
    expect(statuses[1]).toMatchObject({
      fromStatus: 'inactive',
      toStatus: 'active',
      effectiveDate: '2026-12-20',
      remark: null,
    });
    expect(f.audits.at(-1)).toMatchObject({ action: 'LOCATION.REACTIVATED' });
  });
});
