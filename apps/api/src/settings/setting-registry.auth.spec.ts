import { SETTING_DEFINITIONS, SettingRegistry, TOTAL_100_GROUPS } from './setting-registry.js';

// FS-14: CFG-001 (idle minutes), CFG-002 (wrong passwords before pause), CFG-003 (pause minutes).
describe('CFG-001 to CFG-003 registration (FS-14)', () => {
  const registry = new SettingRegistry(SETTING_DEFINITIONS, TOTAL_100_GROUPS);
  it.each([
    ['CFG-001', '30'],
    ['CFG-002', '5'],
    ['CFG-003', '15'],
  ])('%s has the documented default %s and the whole-number rule', (key, dflt) => {
    const def = registry.get(key)!;
    expect(def.valueType).toBe('integer');
    expect(def.defaultValue).toBe(dflt);
    expect(def.rule!('1')).toEqual([]);
    expect(def.rule!('0')).toHaveLength(1);
    expect(def.rule!('2.5')).toHaveLength(1);
  });

  it.each([
    ['CFG-062.photos_per_finding', '5'],
    ['CFG-062.max_file_size_mb', '10'],
  ])('%s has the CD-17 value %s (Leo, 2026-12-18) and the whole-number rule', (key, dflt) => {
    const def = registry.get(key)!;
    expect(def.valueType).toBe('integer');
    expect(def.group).toBe('files');
    expect(def.defaultValue).toBe(dflt);
    expect(def.rule!('1')).toEqual([]);
    expect(def.rule!('0')).toHaveLength(1);
    expect(def.rule!('2.5')).toHaveLength(1);
  });

  it('CFG-105 has the CD-24 value 30 (Leo, 2026-12-21) and the whole-number rule', () => {
    const def = registry.get('CFG-105')!;
    expect(def.valueType).toBe('integer');
    expect(def.group).toBe('delegations');
    expect(def.defaultValue).toBe('30');
    expect(def.rule!('1')).toEqual([]);
    expect(def.rule!('0')).toHaveLength(1);
    expect(def.rule!('2.5')).toHaveLength(1);
  });

  it('CFG-093 has the G-02 value 14 (Leo) and the whole-number rule', () => {
    const def = registry.get('CFG-093')!;
    expect(def.valueType).toBe('integer');
    expect(def.group).toBe('backup');
    expect(def.defaultValue).toBe('14');
    expect(def.rule!('14')).toEqual([]);
    expect(def.rule!('0')).toHaveLength(1);
    expect(def.rule!('2.5')).toHaveLength(1);
  });
});
