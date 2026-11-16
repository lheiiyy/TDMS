import { settingsRules } from '@tdms/shared';
import type { Transaction } from '../database/transaction.js';
import type { UnitOfWork } from '../database/unit-of-work.js';
import type { AuditEntry, AuditWriter } from '../database/audit.writer.js';
import type { IdService } from '../database/id.service.js';
import { FixedClock } from './clock.port.js';
import { SETTING_DEFINITIONS, SettingRegistry } from './setting-registry.js';
import type { SettingRow, SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';

const row = (from: string, value: string): SettingRow => ({
  id: 'SET-000001',
  setting_key: 'test.key',
  value,
  value_type: 'integer',
  group: 'test',
  effective_from: from,
  set_by: null,
  reason: null,
  supersedes_id: null,
});

function build(rows: SettingRow[], today = '2026-11-14'): SettingsService {
  const uow = { run: (fn: (tx: Transaction) => unknown) => fn({} as Transaction) } as UnitOfWork;
  const repo = {
    effectiveOn: (_tx: Transaction, key: string, date: string) =>
      Promise.resolve(
        rows
          .filter((r) => r.setting_key === key && r.effective_from <= date)
          .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] ?? null,
      ),
  } as unknown as SettingsRepository;
  const registry = new SettingRegistry([{ key: 'test.key', valueType: 'integer', group: 'test' }]);
  return new SettingsService(
    uow,
    repo,
    registry,
    new FixedClock(today),
    {} as AuditWriter,
    {} as IdService,
  );
}

describe('SettingsService read side (FS-10 acceptance 5)', () => {
  it('returns CONFIG_MISSING when no approved row exists, never a default', async () => {
    await expect(build([]).getEffective('test.key')).rejects.toMatchObject({
      code: 'CONFIG_MISSING',
    });
  });

  it('returns CONFIG_MISSING when the only version starts after the date asked', async () => {
    await expect(build([row('2026-12-01', '5')]).getEffective('test.key')).rejects.toMatchObject({
      code: 'CONFIG_MISSING',
    });
  });

  it('returns the latest version on or before the date', async () => {
    const svc = build([row('2026-01-01', '1'), row('2026-06-01', '2'), row('2027-01-01', '3')]);
    expect((await svc.getEffective('test.key', '2026-06-01')).value).toBe('2');
    expect((await svc.getEffective('test.key', '2026-05-31')).value).toBe('1');
    expect((await svc.getEffective('test.key')).value).toBe('2');
  });

  it('refuses a key that is not in the registry', async () => {
    await expect(build([]).getEffective('other.key')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('refuses a malformed date', async () => {
    await expect(build([]).getEffective('test.key', '14/11/2026')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });
});

/** A tiny in-memory stand-in for the write side: rows, audit entries and an id counter. */
function buildWrite(
  rows: SettingRow[],
  today = '2026-11-14',
  failAudit = false,
  registry: SettingRegistry = defaultWriteRegistry(),
) {
  const audits: AuditEntry[] = [];
  const snapshot = [...rows];
  /** Counts every transaction opened and every repository call, to prove "refused before any query". */
  const calls = { transactions: 0, queries: 0 };
  let n = 100;
  const uow = {
    run: async (fn: (tx: Transaction) => Promise<unknown>) => {
      calls.transactions += 1;
      try {
        return await fn({} as Transaction);
      } catch (e) {
        rows.splice(0, rows.length, ...snapshot); // roll back
        audits.length = 0;
        throw e;
      }
    },
  } as UnitOfWork;
  const repo = {
    lockKey: () => {
      calls.queries += 1;
      return Promise.resolve();
    },
    headOf: (_tx: Transaction, key: string) => {
      calls.queries += 1;
      return Promise.resolve(
        rows
          .filter((r) => r.setting_key === key)
          .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] ?? null,
      );
    },
    insertVersion: (_tx: Transaction, r: SettingRow) => {
      calls.queries += 1;
      rows.push(r);
      return Promise.resolve(r);
    },
  } as unknown as SettingsRepository;
  const audit = {
    write: (_tx: Transaction, e: AuditEntry) => {
      if (failAudit) return Promise.reject(new Error('audit failed'));
      audits.push(e);
      return Promise.resolve();
    },
  } as unknown as AuditWriter;
  const ids = {
    allocate: (p: string) => Promise.resolve(`${p}-${String(++n).padStart(6, '0')}`),
  } as unknown as IdService;
  return {
    svc: new SettingsService(uow, repo, registry, new FixedClock(today), audit, ids),
    rows,
    audits,
    calls,
  };
}

function defaultWriteRegistry(): SettingRegistry {
  return new SettingRegistry(
    [
      { key: 'test.key', valueType: 'integer', group: 'test' },
      { key: 'w.a', valueType: 'integer', group: 'weights' },
      { key: 'w.b', valueType: 'integer', group: 'weights' },
      { key: 'w.c', valueType: 'integer', group: 'weights' },
    ],
    ['weights'],
  );
}

describe('SettingsService write side (FS-10 PR 2)', () => {
  const first = { key: 'test.key', value: '1', effectiveFrom: '2026-11-14' };

  it('saves a first version and writes one audit row (acceptance 6)', async () => {
    const { svc, rows, audits } = buildWrite([]);
    const saved = await svc.save(first);
    expect(rows).toHaveLength(1);
    expect(saved.supersedes_id).toBeNull();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'SETTING.CHANGED', recordId: saved.id });
  });

  it('a new version supersedes the head and leaves the old row unchanged (acceptance 1)', async () => {
    const { svc, rows } = buildWrite([]);
    const v1 = await svc.save(first);
    const before = { ...rows[0] };
    const v2 = await svc.save({
      ...first,
      value: '2',
      effectiveFrom: '2026-12-01',
      supersedesId: v1.id,
    });
    expect(v2.supersedes_id).toBe(v1.id);
    expect(rows[0]).toEqual(before);
    expect(rows).toHaveLength(2);
  });

  it('refuses a date before today and accepts today (acceptance 2)', async () => {
    const { svc, rows } = buildWrite([]);
    await expect(svc.save({ ...first, effectiveFrom: '2026-11-13' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(rows).toHaveLength(0);
    await expect(svc.save(first)).resolves.toBeDefined();
  });

  it.each(['2026-11-20', '2026-12-01'])(
    'refuses %s on or before the head and writes nothing (NOT_AFTER_CURRENT)',
    async (d) => {
      // The in-memory rollback restores the starting rows, so the head is seeded, not saved.
      const head = { ...row('2026-12-01', '1'), setting_key: 'test.key' };
      const { svc, rows, audits } = buildWrite([head]);
      await expect(
        svc.save({ ...first, value: '2', effectiveFrom: d, supersedesId: head.id }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(rows).toHaveLength(1);
      expect(audits).toHaveLength(0);
      await expect(
        svc.save({ ...first, value: '2', effectiveFrom: '2026-12-02', supersedesId: head.id }),
      ).resolves.toBeDefined();
    },
  );

  it('gives CONFLICT with the current head when the writer read a stale head (acceptance 4)', async () => {
    const { svc } = buildWrite([]);
    const v1 = await svc.save(first);
    await expect(svc.save({ ...first, effectiveFrom: '2026-12-01' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { current: expect.objectContaining({ id: v1.id }) },
    });
  });

  it('refuses an unregistered key and an empty value', async () => {
    const { svc } = buildWrite([]);
    await expect(svc.save({ ...first, key: 'other.key' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(svc.save({ ...first, value: '' })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('a failing audit write rolls the version back (acceptance 6)', async () => {
    const { svc, rows } = buildWrite([], '2026-11-14', true);
    await expect(svc.save(first)).rejects.toThrow('audit failed');
    expect(rows).toHaveLength(0);
  });
});

describe('SettingsService.saveGroup (FS-10 PR 3, acceptance 3)', () => {
  const group = (a: string, b: string, c: string) => ({
    group: 'weights',
    effectiveFrom: '2026-11-14',
    items: [
      { key: 'w.a', value: a },
      { key: 'w.b', value: b },
      { key: 'w.c', value: c },
    ],
  });

  it('saves every key of a group totalling 100, one audit row each', async () => {
    const { svc, rows, audits } = buildWrite([]);
    const saved = await svc.saveGroup(group('50', '30', '20'));
    expect(saved).toHaveLength(3);
    expect(rows.map((r) => r.setting_key).sort()).toEqual(['w.a', 'w.b', 'w.c']);
    expect(audits).toHaveLength(3);
  });

  it.each([group('50', '30', '19'), group('50', '30', '21'), group('50', '30', '20.5')])(
    'refuses a group that does not total 100 as a whole and writes nothing',
    async (g) => {
      const { svc, rows, audits } = buildWrite([]);
      await expect(svc.saveGroup(g)).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(rows).toHaveLength(0);
      expect(audits).toHaveLength(0);
    },
  );

  it('refuses a missing, extra, duplicate or foreign key', async () => {
    const { svc, rows } = buildWrite([]);
    const base = group('50', '30', '20');
    for (const items of [
      base.items.slice(0, 2),
      [...base.items, { key: 'test.key', value: '0' }],
      [base.items[0]!, base.items[0]!, base.items[1]!],
    ])
      await expect(svc.saveGroup({ ...base, items })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(rows).toHaveLength(0);
  });

  it('refuses a group that is not declared total-100, and a backdated date', async () => {
    const { svc } = buildWrite([]);
    await expect(
      svc.saveGroup({ ...group('50', '30', '20'), group: 'test' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      svc.saveGroup({ ...group('50', '30', '20'), effectiveFrom: '2026-11-13' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('refuses save() on a key of a total-100 group, writes nothing, and still saves other keys', async () => {
    const { svc, rows, audits } = buildWrite([]);
    await expect(
      svc.save({ key: 'w.a', value: '100', effectiveFrom: '2026-11-14' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [expect.objectContaining({ path: 'key', code: 'GROUP_ONLY' })] },
    });
    expect(rows).toHaveLength(0);
    expect(audits).toHaveLength(0);
    await svc.save({ key: 'test.key', value: '1', effectiveFrom: '2026-11-14' });
    expect(rows).toHaveLength(1);
  });

  it('is atomic: a stale head on one key rolls back the others', async () => {
    const head: SettingRow = { ...row('2026-11-01', '10'), id: 'SET-000009', setting_key: 'w.c' };
    const { svc, rows, audits } = buildWrite([head]);
    // w.c has a head, but the writer sent no supersedesId for it (w.a and w.b are inserted first).
    await expect(svc.saveGroup(group('50', '30', '20'))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(rows).toEqual([head]);
    expect(audits).toHaveLength(0);
  });
});

describe('SettingsService enforces the registered rule on write (FS-11 acceptance 5, CFG-108)', () => {
  const cfg108 = () =>
    buildWrite([], '2026-11-14', false, new SettingRegistry(SETTING_DEFINITIONS));
  const save = (value: string) => ({ key: 'CFG-108', value, effectiveFrom: '2026-11-14' });

  it.each(['[8]', 'abc', '[]', '[1,1]', '[0]', '[1,2,3,4,5,6,7,1]', '"1,2,3,4,5"'])(
    'refuses CFG-108 %s with VALIDATION before any query, and writes nothing',
    async (value) => {
      const { svc, rows, audits, calls } = cfg108();
      await expect(svc.save(save(value))).rejects.toMatchObject({
        code: 'VALIDATION',
        details: { fields: [expect.objectContaining({ path: expect.stringMatching(/^value/) })] },
      });
      expect(rows).toHaveLength(0);
      expect(audits).toHaveLength(0);
      expect(calls).toEqual({ transactions: 0, queries: 0 });
    },
  );

  it('saves CFG-108 [1,2,3,4,5] with one audit row', async () => {
    const { svc, rows, audits } = cfg108();
    const saved = await svc.save(save(settingsRules.WORKING_WEEKDAYS_DEFAULT));
    expect(saved).toMatchObject({
      setting_key: 'CFG-108',
      value: '[1,2,3,4,5]',
      value_type: 'json',
    });
    expect(rows).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it('reports the rule problems together with a backdated date', async () => {
    const { svc, calls } = cfg108();
    await expect(svc.save({ ...save('[8]'), effectiveFrom: '2026-11-13' })).rejects.toMatchObject({
      code: 'VALIDATION',
      details: {
        fields: expect.arrayContaining([
          expect.objectContaining({ path: 'effective_from', code: 'BACKDATED' }),
          expect.objectContaining({ path: 'value.0', code: 'RANGE' }),
        ]),
      },
    });
    expect(calls.queries).toBe(0);
  });

  it('a key without a rule is saved as before', async () => {
    const { svc, rows } = buildWrite([]);
    await svc.save({ key: 'test.key', value: 'abc', effectiveFrom: '2026-11-14' });
    expect(rows).toHaveLength(1);
  });

  describe('saveGroup', () => {
    /** A total-100 group whose key g.a carries a rule that refuses any value above 50. */
    const ruled = () =>
      buildWrite(
        [],
        '2026-11-14',
        false,
        new SettingRegistry(
          [
            {
              key: 'g.a',
              valueType: 'integer',
              group: 'g',
              rule: (v) =>
                Number(v) > 50
                  ? [{ path: 'value', code: 'RANGE', message: 'Must be 50 or less.' }]
                  : [],
            },
            { key: 'g.b', valueType: 'integer', group: 'g' },
          ],
          ['g'],
        ),
      );
    const items = (a: string, b: string) => ({
      group: 'g',
      effectiveFrom: '2026-11-14',
      items: [
        { key: 'g.a', value: a },
        { key: 'g.b', value: b },
      ],
    });

    it('refuses a group that totals 100 when one value breaks its own rule, before any query', async () => {
      const { svc, rows, audits, calls } = ruled();
      await expect(svc.saveGroup(items('60', '40'))).rejects.toMatchObject({
        code: 'VALIDATION',
        details: { fields: [expect.objectContaining({ path: 'items.g.a', code: 'RANGE' })] },
      });
      expect(rows).toHaveLength(0);
      expect(audits).toHaveLength(0);
      expect(calls).toEqual({ transactions: 0, queries: 0 });
    });

    it('saves the group when every value passes its rule', async () => {
      const { svc, rows, audits } = ruled();
      await svc.saveGroup(items('50', '50'));
      expect(rows).toHaveLength(2);
      expect(audits).toHaveLength(2);
    });
  });
});
