import 'reflect-metadata';
import {
  BASE_ROW,
  FakeMasterRepo,
  serviceFakes,
  type ServiceFakes,
} from '../../test-support/master-record-fakes.js';
import { PositionNotReferencedCheck } from './position-reference-check.port.js';
import type { PositionRow, PositionsRepository } from './positions.repository.js';
import { POSITION_EVENTS, PositionsService } from './positions.service.js';

// FS-29 T3: PositionsService with a fake repository (no database). The common behaviour of the shared
// service is covered by the regions spec; this spec covers the position fields.
const ACTOR = { userId: 'USR-0001', hrEmployeeNo: '900001' };

describe('PositionsService (unit, fake repository)', () => {
  let repo: FakeMasterRepo<PositionRow>;
  let f: ServiceFakes;
  let svc: PositionsService;

  beforeEach(() => {
    repo = new FakeMasterRepo<PositionRow>({
      ...BASE_ROW,
      level: 'staff',
      requires_ho_techval: false,
    });
    f = serviceFakes();
    svc = new PositionsService(
      f.uow,
      repo as unknown as PositionsRepository,
      f.audit,
      f.history,
      f.ids,
    );
  });

  it('create needs name, level and requires_ho_techval; allocates a POS id; audits MASTER.POSITION.CREATED', async () => {
    await expect(svc.create({ name: 'Cook' }, ACTOR)).rejects.toMatchObject({
      code: 'VALIDATION',
      details: {
        fields: [
          { path: 'level', code: 'REQUIRED' },
          { path: 'requires_ho_techval', code: 'REQUIRED' },
        ],
      },
    });
    const saved = await svc.create(
      { name: ' Store Manager ', level: 'manager', requires_ho_techval: true },
      ACTOR,
    );
    expect(saved).toMatchObject({
      id: 'POS-0001',
      name: 'Store Manager',
      level: 'manager',
      requires_ho_techval: true,
    });
    expect(f.audits.map((a) => [a.action, a.entity])).toEqual([
      [POSITION_EVENTS.created, 'positions'],
    ]);
  });

  it('update of level and requires_ho_techval writes one history row per changed field', async () => {
    repo.rows.set('POS-0001', repo.row({ id: 'POS-0001', name: 'Cook' }));
    const saved = await svc.update(
      'POS-0001',
      { row_version: 1, level: 'manager', requires_ho_techval: true, name: 'Cook' },
      ACTOR,
    );
    expect(saved).toMatchObject({ level: 'manager', requires_ho_techval: true, row_version: 2 });
    expect(f.changes.map((h) => [h.field, h.oldValue, h.newValue])).toEqual([
      ['level', 'staff', 'manager'],
      ['requires_ho_techval', false, true],
    ]);
    expect(f.audits[0]).toMatchObject({ action: POSITION_EVENTS.updated });
  });

  it('refuses a bad level, a non-boolean flag and a brand scope field (not built, plan S3)', async () => {
    repo.rows.set('POS-0001', repo.row({ id: 'POS-0001', name: 'Cook' }));
    await expect(
      svc.update('POS-0001', { row_version: 1, level: 'chef' }, ACTOR),
    ).rejects.toMatchObject({ details: { fields: [{ path: 'level', code: 'ENUM' }] } });
    await expect(
      svc.update('POS-0001', { row_version: 1, requires_ho_techval: 'yes' }, ACTOR),
    ).rejects.toMatchObject({
      details: { fields: [{ path: 'requires_ho_techval', code: 'TYPE' }] },
    });
    await expect(
      svc.create(
        { name: 'X', level: 'staff', requires_ho_techval: false, brand_ids: ['BRD-0001'] },
        ACTOR,
      ),
    ).rejects.toMatchObject({
      details: { fields: [{ path: 'brand_ids', code: 'UNKNOWN_FIELD' }] },
    });
    expect(repo.updates).toEqual([]);
    expect(await new PositionNotReferencedCheck().isReferenced()).toBe(false);
  });
});
