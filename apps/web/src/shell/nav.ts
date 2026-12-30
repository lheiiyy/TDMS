// Navigation for the shell. Pure data and lookups: no I/O and no role names.
// Groups follow docs/MODULE-MAP.md and the prototype groups (PROTOTYPE-INVENTORY section 2).
// FS-27b: an item with a `perm` is shown only when the capability list from `/auth/me` holds that
// PERM id; items without one are still mock-only placeholders (no capability exists for them yet).
import type { Capability } from '../auth/client';
import { canSee, PERM } from './capabilities';

export interface NavItem {
  readonly id: string;
  readonly label: string;
  readonly mod: string;
  readonly path: string;
  /** The PERM id the item needs; absent for a placeholder that has no capability yet. */
  readonly perm?: string;
  /** True when the API route needs the organisation-wide (`all`) scope, so a narrower one is denied. */
  readonly allScope?: boolean;
}

export interface NavGroup {
  readonly id: string;
  readonly label: string;
  readonly items: readonly NavItem[];
}

function item(id: string, label: string, mod: string, perm?: string, allScope = false): NavItem {
  return {
    id,
    label,
    mod,
    path: `#/${id}`,
    ...(perm === undefined ? {} : { perm }),
    ...(allScope ? { allScope } : {}),
  };
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [item('dashboard', 'Dashboard', 'MOD-013'), item('calendar', 'Calendar', 'MOD-004')],
  },
  {
    id: 'field-work',
    label: 'Field work',
    items: [
      item('store-visits', 'Store visits', 'MOD-004'),
      item('store-health', 'Store Health', 'MOD-005'),
      item('capar', 'CAPAR', 'MOD-006'),
      item('boards', 'Boards', 'MOD-016'),
    ],
  },
  {
    id: 'programs',
    label: 'Programs',
    items: [
      item('trainees', 'Trainees', 'MOD-007'),
      item('team-leaders', 'Team Leaders', 'MOD-008'),
      item('proficiency', 'Proficiency', 'MOD-009'),
      item('training-sessions', 'Training sessions', 'MOD-010'),
      item('library', 'Library', 'MOD-011'),
    ],
  },
  {
    id: 'insights',
    label: 'Insights',
    items: [
      item('kpi-kra', 'KPI and KRA', 'MOD-012'),
      item('reports', 'Reports', 'MOD-013'),
      item('approvals', 'Approvals', 'MOD-014'),
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    items: [
      item('brands', 'Brands', 'MOD-001', PERM.masterData, true),
      item('regions', 'Regions', 'MOD-001', PERM.masterData, true),
      item('locations', 'Locations', 'MOD-001', PERM.masterData, true),
      item('positions', 'Positions', 'MOD-001', PERM.masterData, true),
      item('stations', 'Stations', 'MOD-001', PERM.masterData, true),
      item('programs', 'Programs', 'MOD-001', PERM.masterData, true),
      item('people', 'People', 'MOD-002', PERM.masterData, true),
      item('users', 'Users', 'MOD-003', PERM.users, true),
      item('imports', 'Imports', 'MOD-015', PERM.imports, true),
      item('lookups', 'Lookups', 'MOD-001', PERM.masterData),
      item('holidays', 'Holidays', 'MOD-001', PERM.masterData),
      item('settings', 'Settings', 'MOD-015', PERM.settings, true),
      item('audit', 'Audit log', 'MOD-015', PERM.audit, true),
      item('backups', 'Backups', 'MOD-015', PERM.backups, true),
      item('permission-matrix', 'Permission matrix', 'MOD-015', PERM.matrix, true),
      item('admin', 'Admin', 'MOD-015'),
    ],
  },
];

export function allItems(): NavItem[] {
  return NAV_GROUPS.flatMap((group) => group.items);
}

const PRIMARY_IDS = ['dashboard', 'calendar', 'store-visits', 'capar'];

/** The four items on the phone bottom bar; the rest are under "More". */
export const PRIMARY_ITEMS: readonly NavItem[] = PRIMARY_IDS.map((id) =>
  allItems().find((entry) => entry.id === id)!,
);

export const DEFAULT_ITEM: NavItem = PRIMARY_ITEMS[0];

/** The item for a hash path such as "#/capar"; the Dashboard for an unknown or empty path. */
export function findItem(path: string): NavItem {
  return allItems().find((entry) => entry.path === path) ?? DEFAULT_ITEM;
}

/** True when the person may open the item: no PERM id needed, or the capability list holds it. */
export function isAllowed(
  entry: NavItem,
  capabilities: readonly Capability[] | undefined,
): boolean {
  return entry.perm === undefined || canSee(capabilities, entry.perm);
}

/**
 * True when the screen may open: the capability is held and, for a screen whose API route needs the
 * `all` scope (PERM-110, 112, 113, 118), the scope is `all`. A narrower scope shows permission-denied
 * (the API refuses it too). Navigation still lists the item by `isAllowed`.
 */
export function canOpen(entry: NavItem, capabilities: readonly Capability[] | undefined): boolean {
  if (!isAllowed(entry, capabilities)) return false;
  if (entry.perm === undefined || entry.allScope !== true) return true;
  return capabilities?.some((c) => c.perm === entry.perm && c.scope === 'all') ?? false;
}

/** The groups with the items the capability list allows; a group left empty is dropped. */
export function visibleGroups(capabilities: readonly Capability[] | undefined): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((entry) => isAllowed(entry, capabilities)),
  })).filter((group) => group.items.length > 0);
}
