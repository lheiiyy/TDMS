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

  constructor(definitions: readonly SettingDefinition[] = []) {
    for (const d of definitions) {
      if (this.byKey.has(d.key)) throw new Error(`Duplicate setting key ${d.key}.`);
      this.byKey.set(d.key, d);
    }
  }

  get(key: string): SettingDefinition | undefined {
    return this.byKey.get(key);
  }
}

/** The real registry of this build: empty until the owning slices add their keys. */
export const SETTING_DEFINITIONS: readonly SettingDefinition[] = [];
