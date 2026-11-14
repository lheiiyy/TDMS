import type { Transaction } from '../database/transaction.js';
import type { UnitOfWork } from '../database/unit-of-work.js';
import { FixedClock } from './clock.port.js';
import { SettingRegistry } from './setting-registry.js';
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
  return new SettingsService(uow, repo, registry, new FixedClock(today));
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
