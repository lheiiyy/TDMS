/**
 * Bundle definitions (FS-12 plan decision 3). A bundle is a named set of member setting keys that
 * change together (CONFIGURATION R7, CD-38). Real bundles (CONFIGURATION §2.1) are registered by the
 * slice that registers their settings, so the real list is empty in this build and nothing is invented.
 */
export interface BundleDefinition {
  bundleKey: string;
  /** The setting keys that are members of every version of the bundle. */
  memberKeys: readonly string[];
}

export class BundleRegistry {
  private readonly byKey = new Map<string, BundleDefinition>();
  private readonly byMember = new Map<string, string>();

  constructor(definitions: readonly BundleDefinition[] = []) {
    for (const d of definitions) {
      if (this.byKey.has(d.bundleKey)) throw new Error(`Duplicate bundle key ${d.bundleKey}.`);
      if (d.memberKeys.length === 0) throw new Error(`Bundle ${d.bundleKey} has no members.`);
      for (const m of d.memberKeys) {
        if (this.byMember.has(m)) throw new Error(`Setting ${m} is a member of two bundles.`);
        this.byMember.set(m, d.bundleKey);
      }
      this.byKey.set(d.bundleKey, { bundleKey: d.bundleKey, memberKeys: [...d.memberKeys].sort() });
    }
  }

  get(bundleKey: string): BundleDefinition | undefined {
    return this.byKey.get(bundleKey);
  }

  /** The bundle that a setting key belongs to, if any. */
  bundleOfMember(settingKey: string): string | undefined {
    return this.byMember.get(settingKey);
  }
}

/** The real registry of this build: empty until each module registers its bundle with its settings. */
export const BUNDLE_DEFINITIONS: readonly BundleDefinition[] = [];
