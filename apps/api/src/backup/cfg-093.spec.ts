import {
  SETTING_DEFINITIONS,
  SettingRegistry,
  TOTAL_100_GROUPS,
} from '../settings/setting-registry.js';

describe('CFG-093 registration (FS-26; Leo, G-02)', () => {
  const registry = new SettingRegistry(SETTING_DEFINITIONS, TOTAL_100_GROUPS);
  it('is a whole number of 1 or more with the G-02 seed value 14', () => {
    const def = registry.get('CFG-093')!;
    expect(def.valueType).toBe('integer');
    expect(def.group).toBe('backup');
    expect(def.defaultValue).toBe('14');
    expect(def.rule!('14')).toEqual([]);
    expect(def.rule!('1')).toEqual([]);
    expect(def.rule!('0')).toHaveLength(1);
    expect(def.rule!('2.5')).toHaveLength(1);
    expect(def.rule!('')).toHaveLength(1);
  });
});
