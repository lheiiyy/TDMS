import 'reflect-metadata';
import type { LookupService } from '../../lookups/lookup.service.js';
import {
  BASE_ROW,
  FakeMasterRepo,
  serviceFakes,
  type ServiceFakes,
} from '../../test-support/master-record-fakes.js';
import { ProgramNotReferencedCheck } from './program-reference-check.port.js';
import type { ProgramRow, ProgramsRepository } from './programs.repository.js';
import { PROGRAM_EVENTS, ProgramsService } from './programs.service.js';

// FS-29 T5: ProgramsService with a fake repository and a fake lookup service (no database): training_type
// must be an active lookup of the category training_type (plan S1); duration in days (plan S2).
const ACTOR = { userId: 'USR-0001', hrEmployeeNo: '900001' };
const GOOD = {
  name: 'Barista',
  training_type: 'onboarding',
  duration_days: 5,
  has_post_test: true,
};

describe('ProgramsService (unit, fake repository and lookups)', () => {
  let repo: FakeMasterRepo<ProgramRow>;
  let f: ServiceFakes;
  let svc: ProgramsService;
  let asked: [string, boolean][];

  beforeEach(() => {
    repo = new FakeMasterRepo<ProgramRow>({
      ...BASE_ROW,
      training_type: 'onboarding',
      duration_days: 5,
      has_post_test: false,
    });
    f = serviceFakes();
    asked = [];
    const lookups = {
      list: async (category: string, activeOnly: boolean) => {
        asked.push([category, activeOnly]);
        return [{ value: 'onboarding' }, { value: 'refresher' }];
      },
    } as unknown as LookupService;
    svc = new ProgramsService(
      f.uow,
      repo as unknown as ProgramsRepository,
      f.audit,
      f.history,
      f.ids,
      lookups,
    );
  });

  it('create checks training_type against the active training_type lookups and audits PROGRAM.CREATED', async () => {
    const saved = await svc.create(GOOD, ACTOR);
    expect(saved).toMatchObject({ id: 'PRG-0001', ...GOOD });
    expect(asked).toEqual([['training_type', true]]);
    expect(f.audits.map((a) => [a.action, a.entity])).toEqual([
      [PROGRAM_EVENTS.created, 'training_programs'],
    ]);
    expect(PROGRAM_EVENTS).toEqual({
      created: 'PROGRAM.CREATED',
      updated: 'PROGRAM.UPDATED',
      deactivated: 'PROGRAM.DEACTIVATED',
      reactivated: 'PROGRAM.REACTIVATED',
    });
  });

  it('an unknown or inactive training_type gives VALIDATION on that field and writes nothing', async () => {
    await expect(svc.create({ ...GOOD, training_type: 'retired' }, ACTOR)).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'training_type', code: 'VALUE' }] },
    });
    repo.rows.set('PRG-0001', repo.row({ id: 'PRG-0001', name: 'Barista' }));
    await expect(
      svc.update('PRG-0001', { row_version: 1, training_type: 'Onboarding' }, ACTOR),
    ).rejects.toMatchObject({ details: { fields: [{ path: 'training_type', code: 'VALUE' }] } });
    expect(repo.updates).toEqual([]);
    expect(f.audits).toEqual([]);
  });

  it('update without training_type does not read the lookups; changed fields get history', async () => {
    repo.rows.set('PRG-0001', repo.row({ id: 'PRG-0001', name: 'Barista' }));
    const saved = await svc.update(
      'PRG-0001',
      { row_version: 1, duration_days: 10, has_post_test: true },
      ACTOR,
    );
    expect(saved).toMatchObject({ duration_days: 10, has_post_test: true, row_version: 2 });
    expect(asked).toEqual([]);
    expect(f.changes.map((h) => [h.field, h.oldValue, h.newValue])).toEqual([
      ['duration_days', 5, 10],
      ['has_post_test', false, true],
    ]);
    const moved = await svc.update(
      'PRG-0001',
      { row_version: 2, training_type: 'refresher' },
      ACTOR,
    );
    expect(moved.training_type).toBe('refresher');
    expect(await new ProgramNotReferencedCheck().isReferenced()).toBe(false);
  });

  it('duration_days is 1 to 3650 whole days; has_post_test is required on create', async () => {
    for (const d of [0, 3651, 1.5])
      await expect(svc.create({ ...GOOD, duration_days: d }, ACTOR)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    const { has_post_test: _omit, ...noFlag } = GOOD;
    void _omit;
    await expect(svc.create(noFlag, ACTOR)).rejects.toMatchObject({
      details: { fields: [{ path: 'has_post_test', code: 'REQUIRED' }] },
    });
  });
});
