import { Injectable } from '@nestjs/common';
import { errors, settingsRules } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { BundleRegistry } from './bundle-registry.js';
import { BundlesRepository, type BundleMemberValue, type BundleRow } from './bundles.repository.js';
import { Clock } from './clock.port.js';
import { SettingsService } from './settings.service.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface BundleVersion extends BundleRow {
  members: BundleMemberValue[];
}

export interface SaveBundleInput {
  bundleKey: string;
  /** New values for members; a member not listed keeps the version in force on `effectiveFrom`. */
  items: { key: string; value: string; supersedesId?: string | null }[];
  /** yyyy-mm-dd; today or later, and after the bundle's current version. */
  effectiveFrom: string;
  /** The id of the bundle head the writer read; null or absent for the first version. */
  supersedesId?: string | null;
  userId?: string | null;
  reason?: string | null;
}

/**
 * Bundle versions (FS-12, CD-38, DM-A0). A bundle version is insert-only and lists one member row per
 * member key, each pointing at one settings version. A result stores one bundle version id and so
 * keeps reading the values it was saved with. No version in force gives CONFIG_MISSING, never a default.
 */
@Injectable()
export class BundleService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: BundlesRepository,
    private readonly registry: BundleRegistry,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  /** The bundle version in force on `date` (default: today from the Clock port), with its members. */
  async getEffective(bundleKey: string, date?: string): Promise<BundleVersion> {
    const on = date ?? this.clock.today();
    if (!DATE.test(on) || Number.isNaN(Date.parse(`${on}T00:00:00Z`)))
      throw errors.validation([
        { path: 'date', code: 'FORMAT', message: 'Must be a date as yyyy-mm-dd.' },
      ]);
    if (!this.registry.get(bundleKey)) throw this.unknownBundle();
    return this.uow.run(async (tx) => {
      const row = await this.repo.effectiveOn(tx, bundleKey, on);
      if (!row) throw errors.configMissing(`No bundle version for ${bundleKey}.`);
      return { ...row, members: await this.repo.membersOf(tx, row.id) };
    });
  }

  /** One bundle version by id (the result stamp, DM-A0), with its members' values as saved. */
  async getVersion(id: string): Promise<BundleVersion> {
    return this.uow.run(async (tx) => {
      const row = await this.repo.byId(tx, id);
      if (!row) throw errors.notFound('Bundle version not found.');
      return { ...row, members: await this.repo.membersOf(tx, row.id) };
    });
  }

  /**
   * Makes bundle version N+1 in one transaction: new settings versions for the listed members, the
   * bundle row, one member row per member key, and the audit row SETTING_BUNDLE.CREATED. Any failure
   * rolls all of it back. The writer sends the head it read (`supersedesId`); another head, or a lost
   * race, gives CONFLICT with the current head.
   */
  async saveBundle(input: SaveBundleInput): Promise<BundleVersion> {
    const def = this.registry.get(input.bundleKey);
    if (!def) throw this.unknownBundle();
    const problems = settingsRules.checkNotBackdated(input.effectiveFrom, this.clock.today());
    const given = input.items.map((i) => i.key);
    if (new Set(given).size !== given.length || !given.every((k) => def.memberKeys.includes(k)))
      problems.push({
        path: 'items',
        code: 'BUNDLE_KEYS',
        message: 'Send at most one value for each member setting of the bundle.',
      });
    if (problems.length > 0) throw errors.validation(problems);
    const byKey = new Map(input.items.map((i) => [i.key, i]));
    return this.uow.run(async (tx) => {
      await this.repo.lockKey(tx, input.bundleKey);
      const head = await this.repo.headOf(tx, input.bundleKey);
      if ((head?.id ?? null) !== (input.supersedesId ?? null)) throw errors.conflict(head);
      const order = settingsRules.checkAfterCurrent(input.effectiveFrom, head?.effective_from);
      if (order.length > 0) throw errors.validation(order);
      for (const key of def.memberKeys) {
        const item = byKey.get(key);
        if (!item) continue;
        await this.settings.saveMemberVersion(tx, {
          key,
          value: item.value,
          effectiveFrom: input.effectiveFrom,
          supersedesId: item.supersedesId,
          userId: input.userId,
          reason: input.reason,
        });
      }
      const pinned: { key: string; id: string }[] = [];
      for (const key of def.memberKeys) {
        const version = await this.settings.effectiveInTx(tx, key, input.effectiveFrom);
        if (!version)
          throw errors.configMissing(`No version of ${key} in force on ${input.effectiveFrom}.`);
        pinned.push({ key, id: version.id });
      }
      const saved = await this.repo.insertVersion(tx, {
        id: await this.ids.allocate('SBV', undefined, tx),
        bundle_key: input.bundleKey,
        version_no: (head?.version_no ?? 0) + 1,
        effective_from: input.effectiveFrom,
        set_by: input.userId ?? null,
        reason: input.reason ?? null,
        supersedes_id: head?.id ?? null,
      });
      for (const p of pinned)
        await this.repo.insertMember(tx, {
          id: await this.ids.allocate('SBM', undefined, tx),
          bundle_version_id: saved.id,
          setting_key: p.key,
          setting_version_id: p.id,
        });
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'SETTING_BUNDLE.CREATED',
        entity: 'settings_bundles',
        recordId: saved.id,
        oldValue: head
          ? { version_no: head.version_no, effective_from: head.effective_from }
          : null,
        newValue: {
          bundle_key: saved.bundle_key,
          version_no: saved.version_no,
          effective_from: saved.effective_from,
          members: Object.fromEntries(pinned.map((p) => [p.key, p.id])),
        },
        userId: input.userId ?? null,
        reason: input.reason ?? null,
      });
      return { ...saved, members: await this.repo.membersOf(tx, saved.id) };
    });
  }

  private unknownBundle() {
    return errors.validation([
      { path: 'bundleKey', code: 'UNKNOWN', message: 'This bundle is not defined.' },
    ]);
  }
}
