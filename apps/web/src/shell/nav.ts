// Mock navigation for the FS-15 shell. Pure data and lookups: no I/O, no roles, no permissions.
// Groups follow docs/MODULE-MAP.md and the prototype groups (PROTOTYPE-INVENTORY section 2).
// Permission-driven navigation comes with FS-18 and FS-27.

export interface NavItem {
  readonly id: string;
  readonly label: string;
  readonly mod: string;
  readonly path: string;
}

export interface NavGroup {
  readonly id: string;
  readonly label: string;
  readonly items: readonly NavItem[];
}

function item(id: string, label: string, mod: string): NavItem {
  return { id, label, mod, path: `#/${id}` };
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
      item('master-data', 'Master data', 'MOD-001'),
      item('people', 'People', 'MOD-002'),
      item('users', 'Users', 'MOD-003'),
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
