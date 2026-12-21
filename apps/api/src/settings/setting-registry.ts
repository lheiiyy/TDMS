import { settingsRules } from '@tdms/shared';

/**
 * Setting definitions (FS-10 plan decision 2). Real keys come from CONFIGURATION in the slices that
 * own them, so nothing is invented here. A key that is not registered is refused. FS-11 registered
 * CFG-108; FS-14 registers CFG-001 to CFG-003 (sign-in throttle and idle sign-out).
 */
export interface SettingDefinition {
  key: string;
  valueType: 'number' | 'integer' | 'text' | 'boolean' | 'json';
  group: string;
  /**
   * The default documented in CONFIGURATION, as stored text. It is data for seeding and go-live
   * only: `getEffective` never falls back to it (no row gives CONFIG_MISSING, FS-11 decision 5).
   */
  defaultValue?: string;
  /** The pure rule of the value (from `packages/shared`); returns the problems found. */
  rule?: (value: unknown) => settingsRules.FieldProblem[];
}

export class SettingRegistry {
  private readonly byKey = new Map<string, SettingDefinition>();

  private readonly totalGroups: ReadonlySet<string>;

  /** `totalGroups`: names of groups declared "must total 100"; none is registered in this build. */
  constructor(definitions: readonly SettingDefinition[] = [], totalGroups: readonly string[] = []) {
    this.totalGroups = new Set(totalGroups);
    for (const d of definitions) {
      if (this.byKey.has(d.key)) throw new Error(`Duplicate setting key ${d.key}.`);
      this.byKey.set(d.key, d);
    }
  }

  /** True when the group is declared "must total 100" (validated and saved as one group). */
  isTotalGroup(group: string): boolean {
    return this.totalGroups.has(group);
  }

  /** The keys of a group, sorted (a stable lock order for saveGroup). */
  keysOfGroup(group: string): string[] {
    return [...this.byKey.values()]
      .filter((d) => d.group === group)
      .map((d) => d.key)
      .sort();
  }

  get(key: string): SettingDefinition | undefined {
    return this.byKey.get(key);
  }

  /** Every registered definition, sorted by key (FS-27a read route). */
  all(): SettingDefinition[] {
    return [...this.byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  }
}

/**
 * The real registry of this build. Only CFG-108 (working weekdays, CONFIGURATION §1.2 "Master data
 * and lists") is registered, with its documented default and its rule (FS-11 acceptance 5). The
 * weights groups (CFG-035/044/045/080) and the stage targets (CFG-060) stay unregistered.
 */
export const SETTING_DEFINITIONS: readonly SettingDefinition[] = [
  {
    key: 'CFG-108',
    valueType: 'json',
    group: 'master-data',
    defaultValue: settingsRules.WORKING_WEEKDAYS_DEFAULT,
    rule: settingsRules.workingWeekdaysRule,
  },
  // FS-14: sign-in security (CONFIGURATION CFG-001 to CFG-003). Documented defaults 30, 5 and 15 are
  // seed data only; a missing row gives CONFIG_MISSING and sign-in fails closed.
  {
    key: 'CFG-001',
    valueType: 'integer',
    group: 'security',
    defaultValue: '30',
    rule: settingsRules.positiveIntegerRule,
  },
  {
    key: 'CFG-002',
    valueType: 'integer',
    group: 'security',
    defaultValue: '5',
    rule: settingsRules.positiveIntegerRule,
  },
  {
    key: 'CFG-003',
    valueType: 'integer',
    group: 'security',
    defaultValue: '15',
    rule: settingsRules.positiveIntegerRule,
  },
  // FS-25: file limits (CONFIGURATION CFG-062; Leo's decision CD-17, 2026-12-18: 5 photos per finding, 10 MB per
  // file). The defaults are seed data only; a missing row gives CONFIG_MISSING and uploads fail closed.
  {
    key: 'CFG-062.photos_per_finding',
    valueType: 'integer',
    group: 'files',
    defaultValue: '5',
    rule: settingsRules.positiveIntegerRule,
  },
  {
    key: 'CFG-062.max_file_size_mb',
    valueType: 'integer',
    group: 'files',
    defaultValue: '10',
    rule: settingsRules.positiveIntegerRule,
  },
  // FS-20: the longest delegation in calendar days (CONFIGURATION CFG-105; Leo's decision CD-24, 2026-12-21: 30).
  // The default is seed data only; a missing row gives CONFIG_MISSING and a delegation request fails closed.
  {
    key: 'CFG-105',
    valueType: 'integer',
    group: 'delegations',
    defaultValue: '30',
    rule: settingsRules.positiveIntegerRule,
  },
  // FS-26: how many backups are kept (CONFIGURATION CFG-093; Leo's decision G-02: 14). The default is seed data
  // only; a missing row gives CONFIG_MISSING, so a backup fails closed and nothing is pruned.
  {
    key: 'CFG-093',
    valueType: 'integer',
    group: 'backup',
    defaultValue: '14',
    rule: settingsRules.positiveIntegerRule,
  },
];

/** The groups declared "must total 100": empty until Leo approves the list (FS-10 decision 1). */
export const TOTAL_100_GROUPS: readonly string[] = [];
