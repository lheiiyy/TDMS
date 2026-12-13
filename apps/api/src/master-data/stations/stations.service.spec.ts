import 'reflect-metadata';
import {
  BASE_ROW,
  FakeMasterRepo,
  serviceFakes,
  type ServiceFakes,
} from '../../test-support/master-record-fakes.js';
import { StationNotReferencedCheck } from './station-reference-check.port.js';
import type { StationRow, StationsRepository } from './stations.repository.js';
import { STATION_EVENTS, StationsService } from './stations.service.js';

// FS-29 T4: StationsService with a fake repository (no database): the validity_months rule (plan S1) on
// create and on the record as it will be saved after an update.
const ACTOR = { userId: 'USR-0001', hrEmployeeNo: '900001' };

describe('StationsService (unit, fake repository)', () => {
  let repo: FakeMasterRepo<StationRow>;
  let f: ServiceFakes;
  let svc: StationsService;

  beforeEach(() => {
    repo = new FakeMasterRepo<StationRow>({
      ...BASE_ROW,
      certification_required: false,
      validity_months: null,
    });
    f = serviceFakes();
    svc = new StationsService(
      f.uow,
      repo as unknown as StationsRepository,
      f.audit,
      f.history,
      f.ids,
    );
    repo.rows.set('STN-0001', repo.row({ id: 'STN-0001', name: 'Bar' }));
  });

  it('create: validity_months is required with a certificate and empty without one', async () => {
    await expect(
      svc.create({ name: 'Grill', certification_required: true }, ACTOR),
    ).rejects.toMatchObject({
      details: { fields: [{ path: 'validity_months', code: 'REQUIRED' }] },
    });
    await expect(
      svc.create({ name: 'Grill', certification_required: false, validity_months: 6 }, ACTOR),
    ).rejects.toMatchObject({ details: { fields: [{ path: 'validity_months', code: 'VALUE' }] } });
    const saved = await svc.create(
      { name: 'Grill', certification_required: true, validity_months: 12 },
      ACTOR,
    );
    expect(saved).toMatchObject({
      id: 'STN-0001',
      name: 'Grill',
      certification_required: true,
      validity_months: 12,
    });
    expect(f.audits[0]).toMatchObject({ action: STATION_EVENTS.created, entity: 'stations' });
  });

  it('update: the rule applies to the merged record; turning a certificate on needs a validity in the same request', async () => {
    await expect(
      svc.update('STN-0001', { row_version: 1, certification_required: true }, ACTOR),
    ).rejects.toMatchObject({
      details: { fields: [{ path: 'validity_months', code: 'REQUIRED' }] },
    });
    await expect(
      svc.update('STN-0001', { row_version: 1, validity_months: 24 }, ACTOR),
    ).rejects.toMatchObject({ details: { fields: [{ path: 'validity_months', code: 'VALUE' }] } });
    expect(repo.updates).toEqual([]);
    const on = await svc.update(
      'STN-0001',
      { row_version: 1, certification_required: true, validity_months: 24 },
      ACTOR,
    );
    expect(on).toMatchObject({ certification_required: true, validity_months: 24, row_version: 2 });
    expect(f.changes.map((h) => [h.field, h.oldValue, h.newValue])).toEqual([
      ['certification_required', false, true],
      ['validity_months', null, 24],
    ]);
    const months = await svc.update('STN-0001', { row_version: 2, validity_months: 36 }, ACTOR);
    expect(months.validity_months).toBe(36);
    await expect(
      svc.update('STN-0001', { row_version: 3, validity_months: null }, ACTOR),
    ).rejects.toMatchObject({
      details: { fields: [{ path: 'validity_months', code: 'REQUIRED' }] },
    });
    const off = await svc.update(
      'STN-0001',
      { row_version: 3, certification_required: false, validity_months: null },
      ACTOR,
    );
    expect(off).toMatchObject({ certification_required: false, validity_months: null });
    expect(await new StationNotReferencedCheck().isReferenced()).toBe(false);
  });
});
