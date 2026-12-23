import { describe, expect, it } from 'vitest';
import { allItems, canOpen, findItem, isAllowed, NAV_GROUPS, PRIMARY_ITEMS } from './nav';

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
      const extra = [
        ...(item.perm === undefined ? [] : ['perm']),
        ...(item.allScope === true ? ['allScope'] : []),
      ];
      expect(keys).toEqual([...allowed, ...extra].sort());
    }
    for (const group of NAV_GROUPS)
      expect(Object.keys(group).sort()).toEqual(['id', 'items', 'label']);
  });
});

describe('canOpen (scope narrower than all)', () => {
  const audit = findItem('#/audit');
  const lookups = findItem('#/lookups');

  it('opens an all-scope screen only with the all scope', () => {
    expect(canOpen(audit, [{ perm: 'PERM-113', scope: 'all' }])).toBe(true);
    expect(canOpen(audit, [{ perm: 'PERM-113', scope: 'stores' }])).toBe(false);
    expect(canOpen(audit, [{ perm: 'PERM-113', scope: 'own' }])).toBe(false);
  });
  it('still lists the item for the narrower scope (the API decides), and denies a missing list', () => {
    expect(isAllowed(audit, [{ perm: 'PERM-113', scope: 'brand' }])).toBe(true);
    expect(canOpen(audit, undefined)).toBe(false);
    expect(canOpen(audit, [])).toBe(false);
  });
  it('does not need the all scope for Lookups and Holidays', () => {
    expect(canOpen(lookups, [{ perm: 'PERM-061', scope: 'brand' }])).toBe(true);
  });
});
