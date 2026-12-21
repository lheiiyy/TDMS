import { describe, expect, it } from 'vitest';
import { allItems, findItem, NAV_GROUPS, PRIMARY_ITEMS } from './nav';

// MOD-001..MOD-016 from docs/MODULE-MAP.md (ids defined in PROTOTYPE-INVENTORY section 1).
const MODULE_MAP_IDS = Array.from(
  { length: 16 },
  (_, i) => `MOD-${String(i + 1).padStart(3, '0')}`,
);

describe('navigation model', () => {
  it('lists every MODULE-MAP module at least once', () => {
    const mods = new Set(allItems().map((item) => item.mod));
    for (const id of MODULE_MAP_IDS) expect(mods.has(id)).toBe(true);
  });

  it('uses unique item ids and unique hash paths', () => {
    const items = allItems();
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    expect(new Set(items.map((item) => item.path)).size).toBe(items.length);
  });

  it('builds every path as #/<id>', () => {
    for (const item of allItems()) expect(item.path).toBe(`#/${item.id}`);
  });

  it('groups items under five labelled groups', () => {
    expect(NAV_GROUPS.map((group) => group.label)).toEqual([
      'Overview',
      'Field work',
      'Programs',
      'Insights',
      'Administration',
    ]);
    for (const group of NAV_GROUPS) expect(group.items.length).toBeGreaterThan(0);
  });

  it('has four primary items: Dashboard, Calendar, Store visits, CAPAR', () => {
    expect(PRIMARY_ITEMS).toHaveLength(4);
    expect(PRIMARY_ITEMS.map((item) => item.label)).toEqual([
      'Dashboard',
      'Calendar',
      'Store visits',
      'CAPAR',
    ]);
    const ids = new Set(allItems().map((item) => item.id));
    for (const item of PRIMARY_ITEMS) expect(ids.has(item.id)).toBe(true);
  });

  it('finds an item by its hash path', () => {
    expect(findItem('#/capar').label).toBe('CAPAR');
    expect(findItem('#/store-visits').mod).toBe('MOD-004');
  });

  it('gives the Dashboard for an unknown or empty path', () => {
    expect(findItem('#/nope').id).toBe('dashboard');
    expect(findItem('').id).toBe('dashboard');
    expect(findItem('#/').id).toBe('dashboard');
  });

  it('carries no role field; only the Admin items carry a PERM id (FS-27b)', () => {
    const allowed = ['id', 'label', 'mod', 'path'];
    for (const item of allItems()) {
      const keys = Object.keys(item).sort();
      expect(keys).toEqual(item.perm === undefined ? allowed : [...allowed, 'perm'].sort());
    }
    for (const group of NAV_GROUPS)
      expect(Object.keys(group).sort()).toEqual(['id', 'items', 'label']);
  });
});
