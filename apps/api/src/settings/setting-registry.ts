/**
 * Setting definitions (FS-10 plan decision 2). The registry ships empty: real keys come from
 * CONFIGURATION in the slices that own them, so nothing is invented here. A key that is not
 * registered is refused.
 */
export interface SettingDefinition {
  key: string;
  valueType: 'number' | 'integer' | 'text' | 'boolean' | 'json';
  group: string;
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
}

/** The real registry of this build: empty until the owning slices add their keys. */
export const SETTING_DEFINITIONS: readonly SettingDefinition[] = [];

/** The groups declared "must total 100": empty until Leo approves the list (FS-10 decision 1). */
export const TOTAL_100_GROUPS: readonly string[] = [];
