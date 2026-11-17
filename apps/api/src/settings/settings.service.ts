import { Injectable } from '@nestjs/common';
import { errors, settingsRules } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { BundleRegistry } from './bundle-registry.js';
import { Clock } from './clock.port.js';
import { SettingRegistry, type SettingDefinition } from './setting-registry.js';
import { SettingsRepository, type SettingRow } from './settings.repository.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Settings service (FS-10: read side in PR 1, write side in PR 2). A pending setting (no approved row yet) is absent and gives
 * CONFIG_MISSING; there is never a guessed default (CONFIGURATION R7, API-CONTRACT).
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: SettingsRepository,
    private readonly registry: SettingRegistry,
    private readonly clock: Clock,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
    private readonly bundles: BundleRegistry = new BundleRegistry(),
  ) {}

  /** The version of `key` in force on `date` (default: today from the Clock port). */
  async getEffective(key: string, date?: string): Promise<SettingRow> {
    const on = date ?? this.clock.today();
    if (!DATE.test(on) || Number.isNaN(Date.parse(`${on}T00:00:00Z`)))
      throw errors.validation([
        { path: 'date', code: 'FORMAT', message: 'Must be a date as yyyy-mm-dd.' },
      ]);
    if (!this.registry.get(key))
      throw errors.validation([
        { path: 'key', code: 'UNKNOWN', message: 'This setting is not defined.' },
      ]);
    return this.uow.run(async (tx) => {
      const row = await this.repo.effectiveOn(tx, key, on);
      if (!row) throw errors.configMissing(`No approved value for setting ${key}.`);
      return row;
    });
  }

  /**
   * Saves a new version of `key` (FS-10 PR 2). Insert-only: the new row supersedes the head the
   * writer read (`supersedesId`, null for a first version) and the old row is never touched. The
   * effective date cannot be earlier than today from the Clock port, nor on or before the head's date. A different current head, or a
   * lost race, gives CONFLICT carrying the current head. The audit row (SETTING.CHANGED) is written
   * in the same transaction, so both commit or neither does. A key with a registered rule (CFG-108)
   * is checked by that rule before any query, so a value that breaks it is never stored.
   */
  async save(input: SaveSettingInput): Promise<SettingRow> {
    const def = this.registry.get(input.key);
    if (!def)
      throw errors.validation([
        { path: 'key', code: 'UNKNOWN', message: 'This setting is not defined.' },
      ]);
    if (this.registry.isTotalGroup(def.group))
      throw errors.validation([
        {
          path: 'key',
          code: 'GROUP_ONLY',
          message: 'This setting belongs to a total-100 group and is saved with its whole group.',
        },
      ]);
    if (this.bundles.bundleOfMember(input.key)) throw this.bundleOnly();
    const problems = this.checkValue(input, def);
    if (problems.length > 0) throw errors.validation(problems);
    return this.uow.run((tx) => this.saveInTx(tx, input, def));
  }

  /**
   * Saves a new version of a bundle member inside the caller's transaction (FS-12). Only BundleService
   * calls it: `save` refuses a member key (BUNDLE_ONLY). Same value and version rules as `save`.
   */
  async saveMemberVersion(tx: Transaction, input: SaveSettingInput): Promise<SettingRow> {
    const def = this.registry.get(input.key);
    if (!def || !this.bundles.bundleOfMember(input.key))
      throw errors.validation([
        { path: 'key', code: 'UNKNOWN', message: 'This setting is not a bundle member.' },
      ]);
    const problems = this.checkValue(input, def);
    if (problems.length > 0) throw errors.validation(problems);
    return this.saveInTx(tx, input, def);
  }

  /** The version of `key` in force on `date`, inside the caller's transaction (no CONFIG_MISSING). */
  effectiveInTx(tx: Transaction, key: string, date: string): Promise<SettingRow | null> {
    return this.repo.effectiveOn(tx, key, date);
  }

  private bundleOnly() {
    return errors.validation([
      {
        path: 'key',
        code: 'BUNDLE_ONLY',
        message: 'This setting is a member of a bundle and changes only with a new bundle version.',
      },
    ]);
  }

  private checkValue(
    input: SaveSettingInput,
    def: SettingDefinition,
  ): settingsRules.FieldProblem[] {
    const problems = settingsRules.checkNotBackdated(input.effectiveFrom, this.clock.today());
    if (typeof input.value !== 'string' || input.value === '' || input.value.length > 50000)
      problems.push({
        path: 'value',
        code: 'FORMAT',
        message: 'Must be text of 1 to 50000 characters.',
      });
    // The registered rule of the key (FS-11 acceptance 5), on the text that would be stored.
    else if (def.rule) problems.push(...def.rule(input.value));
    return problems;
  }

  /**
   * Saves every key of a "must total 100" group in one transaction, or none (FS-10 PR 3). The group
   * must be declared total-100 in the registry, `items` must name exactly its keys, and the values are
   * checked as one whole by the pure rule. Each key follows the same version rules as `save`; any
   * failure (stale head, date, audit) rolls the whole group back.
   */
  async saveGroup(input: SaveGroupInput): Promise<SettingRow[]> {
    if (!this.registry.isTotalGroup(input.group))
      throw errors.validation([
        {
          path: 'group',
          code: 'UNKNOWN',
          message: 'This group is not defined as a total-100 group.',
        },
      ]);
    const keys = this.registry.keysOfGroup(input.group);
    if (keys.some((k) => this.bundles.bundleOfMember(k))) throw this.bundleOnly();
    const given = input.items.map((i) => i.key);
    const problems = settingsRules.checkNotBackdated(input.effectiveFrom, this.clock.today());
    if (
      given.length !== keys.length ||
      new Set(given).size !== given.length ||
      !keys.every((k) => given.includes(k))
    )
      problems.push({
        path: 'items',
        code: 'GROUP_KEYS',
        message: 'Send exactly one value for every setting of the group.',
      });
    else
      problems.push(
        ...settingsRules.checkGroupTotal(
          Object.fromEntries(input.items.map((i) => [i.key, i.value])),
        ),
        // Each key's own registered rule (FS-11 acceptance 5), reported under `items.<key>`.
        ...input.items.flatMap((i) =>
          (this.registry.get(i.key)?.rule?.(i.value) ?? []).map((p) => ({
            ...p,
            path:
              p.path === 'value'
                ? `items.${i.key}`
                : `items.${i.key}.${p.path.replace(/^value\./, '')}`,
          })),
        ),
      );
    if (problems.length > 0) throw errors.validation(problems);
    const byKey = new Map(input.items.map((i) => [i.key, i]));
    return this.uow.run(async (tx) => {
      const saved: SettingRow[] = [];
      for (const key of keys) {
        const item = byKey.get(key)!;
        saved.push(
          await this.saveInTx(
            tx,
            {
              key,
              value: item.value,
              effectiveFrom: input.effectiveFrom,
              supersedesId: item.supersedesId,
              userId: input.userId,
              reason: input.reason,
            },
            this.registry.get(key)!,
          ),
        );
      }
      return saved;
    });
  }

  private async saveInTx(
    tx: Transaction,
    input: SaveSettingInput,
    def: SettingDefinition,
  ): Promise<SettingRow> {
    await this.repo.lockKey(tx, input.key);
    const head = await this.repo.headOf(tx, input.key);
    if ((head?.id ?? null) !== (input.supersedesId ?? null)) throw errors.conflict(head);
    const order = settingsRules.checkAfterCurrent(input.effectiveFrom, head?.effective_from);
    if (order.length > 0) throw errors.validation(order);
    const saved = await this.repo.insertVersion(tx, {
      id: await this.ids.allocate('SET', undefined, tx),
      setting_key: input.key,
      value: input.value,
      value_type: def.valueType,
      group: def.group,
      effective_from: input.effectiveFrom,
      set_by: input.userId ?? null,
      reason: input.reason ?? null,
      supersedes_id: head?.id ?? null,
    });
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action: 'SETTING.CHANGED',
      entity: 'settings',
      recordId: saved.id,
      oldValue: head ? { value: head.value, effective_from: head.effective_from } : null,
      newValue: { value: saved.value, effective_from: saved.effective_from },
      userId: input.userId ?? null,
      reason: input.reason ?? null,
    });
    return saved;
  }
}

export interface SaveSettingInput {
  key: string;
  value: string;
  /** yyyy-mm-dd; today or later. */
  effectiveFrom: string;
  /** The id of the head the writer read; null or absent for a first version. */
  supersedesId?: string | null;
  userId?: string | null;
  reason?: string | null;
}

export interface SaveGroupInput {
  /** A group declared "must total 100" in the registry. */
  group: string;
  /** Exactly one entry per key of the group; `supersedesId` is the head the writer read. */
  items: { key: string; value: string; supersedesId?: string | null }[];
  /** yyyy-mm-dd; today or later, and after every key's current version. */
  effectiveFrom: string;
  userId?: string | null;
  reason?: string | null;
}
