import { describe, expect, it } from 'vitest';
import type { Capability } from '../auth/client';
import { canSee, PERM } from './capabilities';
import { allItems, isAllowed, visibleGroups } from './nav';

const cap = (perm: string): Capability => ({ perm, scope: 'all' });
// Capability lists as the API returns them (allowed ids only), by what each role holds.
const ADMIN = [PERM.users, PERM.settings, PERM.audit, PERM.matrix, PERM.masterData].map(cap);
const MANAGER = [cap(PERM.masterData)];
const SENIOR = [PERM.audit, PERM.masterData].map(cap);
const SUPERVISOR: Capability[] = [];
const OFFICER: Capability[] = [];

function ids(list: readonly Capability[] | undefined): string[] {
  return visibleGroups(list).flatMap((group) => group.items.map((entry) => entry.id));
}

describe('canSee', () => {
  it('is true only for a PERM id in the list', () => {
    expect(canSee(ADMIN, PERM.audit)).toBe(true);
    expect(canSee(MANAGER, PERM.audit)).toBe(false);
  });
  it('is false for an empty or missing list and for an unknown id', () => {
    expect(canSee([], PERM.users)).toBe(false);
    expect(canSee(undefined, PERM.users)).toBe(false);
    expect(canSee(ADMIN, 'PERM-999')).toBe(false);
  });
});

describe('navigation filtering', () => {
  const adminIds = ['users', 'lookups', 'holidays', 'settings', 'audit', 'permission-matrix'];

  it('shows every Admin screen for the Admin capability list', () => {
    for (const id of adminIds) expect(ids(ADMIN)).toContain(id);
  });

  it('shows only Lookups and Holidays for a Manager list; Settings, Users, Audit and Matrix are hidden', () => {
    const shown = ids(MANAGER);
    expect(shown).toContain('lookups');
    expect(shown).toContain('holidays');
    for (const id of ['users', 'settings', 'audit', 'permission-matrix']) {
      expect(shown).not.toContain(id);
    }
  });

  it('shows Audit log, Lookups and Holidays for a Senior list; Users, Settings and Matrix are hidden', () => {
    const shown = ids(SENIOR);
    for (const id of ['audit', 'lookups', 'holidays']) expect(shown).toContain(id);
    for (const id of ['users', 'settings', 'permission-matrix']) expect(shown).not.toContain(id);
  });

  it('shows no permission item for a Supervisor or an Officer list', () => {
    for (const list of [SUPERVISOR, OFFICER]) {
      const shown = ids(list);
      for (const id of adminIds) expect(shown).not.toContain(id);
    }
  });

  it('hides every permission item for an empty or missing list but keeps the placeholders', () => {
    for (const list of [[], undefined]) {
      const shown = ids(list);
      for (const id of adminIds) expect(shown).not.toContain(id);
      expect(shown).toContain('dashboard');
      expect(shown).toContain('admin');
    }
  });

  it('reads no role name: every item with a perm uses a PERM id, none a role', () => {
    for (const entry of allItems()) {
      if (entry.perm !== undefined) expect(entry.perm).toMatch(/^PERM-\d{3}$/);
    }
  });

  it('isAllowed follows the PERM id of the item', () => {
    const settings = allItems().find((entry) => entry.id === 'settings')!;
    expect(isAllowed(settings, ADMIN)).toBe(true);
    expect(isAllowed(settings, MANAGER)).toBe(false);
  });
});

describe('FS-39 People item', () => {
  it('needs PERM-061: Manager, Senior and Admin see it; Officer and Supervisor do not', () => {
    const has = (list: readonly Capability[]) => ids(list).includes('people');
    expect(has(MANAGER)).toBe(true);
    expect(has(SENIOR)).toBe(true);
    expect(has(ADMIN)).toBe(true);
    expect(has(OFFICER)).toBe(false);
    expect(has(SUPERVISOR)).toBe(false);
  });
});
