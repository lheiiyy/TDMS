import { Injectable } from '@nestjs/common';
import { errors, personRules, scope as scopes, validate } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter, type FieldChange } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { requireInScope } from '../authz/scope.js';
import { UserPersonLinkService } from '../auth/user-person-link.service.js';
import { EmployeesService } from '../employees/employees.service.js';
import { PersonsRepository, type AliasRow, type PersonRow } from './persons.repository.js';

const ENTITY = 'persons';
const ALIAS_ENTITY = 'person_aliases';
const HISTORY_FIELDS = [
  'first_name',
  'middle_name',
  'last_name',
  'suffix',
  'mobile',
  'birth_date',
  'is_active',
  'merged_into_id',
] as const;

/** The signed-in user who makes the change (from the session only, never from the body; AR-02). */
export interface Actor {
  userId: string;
  hrEmployeeNo: string;
}

/** meta.page of a cursor list (API-CONTRACT section 6.1). */
export interface CursorPage {
  mode: 'cursor';
  page: null;
  page_size: number;
  total: null;
  has_more: boolean;
  next_cursor: string | null;
}

/**
 * Audit event names (WORKFLOWS identity events). Audit rows hold ids and changed field names only, never a
 * value (plan L4): the history table keeps the values, as the data model requires.
 */
export const PERSON_EVENTS = {
  created: 'PERSON.CREATED',
  updated: 'PERSON.UPDATED',
  deactivated: 'PERSON.DEACTIVATED',
  reactivated: 'PERSON.REACTIVATED',
  merged: 'PERSON.MERGED',
  aliasAdded: 'PERSON.ALIAS_ADDED',
  aliasEnded: 'PERSON.ALIAS_ENDED',
} as const;

/** What the API shows of a possible match: enough to recognise the person, no mobile and no birth date. */
export interface MatchSummary {
  id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  suffix: string | null;
  is_active: boolean;
  row_version: number;
}

/** The answer of `persons.merge`: a preview (`merged: false`) or the done merge. Never a mobile or a birth date. */
export interface MergeResult {
  merged: boolean;
  confirm_required: boolean;
  from: MatchSummary;
  into: MatchSummary;
  /** What the merge moves to the survivor (FS-35 L4): ids only, never a value. */
  moves: { employee: boolean; user: boolean };
}

export type PersonWithAliases = PersonRow & { aliases: AliasRow[] };

function check<T>(r: personRules.Checked<T>): T {
  if (!r.ok) throw validate.toError(r)!;
  return r.value;
}

const summary = (p: PersonRow): MatchSummary => ({
  id: p.id,
  first_name: p.first_name,
  middle_name: p.middle_name,
  last_name: p.last_name,
  suffix: p.suffix,
  is_active: p.is_active,
  row_version: p.row_version,
});

/** Fixed text: a message never carries a name, a number or a date. */
const LINK_REFUSED_MESSAGE =
  'Both persons already have an employee record or a user account; resolve this first.';
const DUPLICATE_MESSAGE = 'A possible duplicate person exists.';

/**
 * PersonsService (FS-34; DATA-MODEL ENT-020 and ENT-021; D006). Input is checked by the shared person rules; every
 * change runs in one transaction with its field history and its audit row, so they commit or roll back together; a
 * stale `row_version` gives CONFLICT with the current record. A person is never deleted, only deactivated. Create
 * runs the duplicate check D006 and does not create silently. No automatic merge.
 */
@Injectable()
export class PersonsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: PersonsRepository,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
    private readonly employees: EmployeesService,
    private readonly userLinks: UserPersonLinkService,
  ) {}

  async list(query: unknown): Promise<{ items: PersonRow[]; page: CursorPage }> {
    const q = check(personRules.checkPersonListQuery(query));
    const rows = await this.uow.run((tx) =>
      this.repo.listPage(tx, scopes.SCOPE_ALL, {
        includeInactive: q.includeInactive,
        after: q.after,
        limit: q.pageSize + 1,
      }),
    );
    const hasMore = rows.length > q.pageSize;
    const items = hasMore ? rows.slice(0, q.pageSize) : rows;
    return {
      items,
      page: {
        mode: 'cursor',
        page: null,
        page_size: q.pageSize,
        total: null,
        has_more: hasMore,
        next_cursor: hasMore ? items[items.length - 1]!.id : null,
      },
    };
  }

  /** One person with its aliases; unknown gives NOT_FOUND. */
  async get(id: string): Promise<PersonWithAliases> {
    return this.uow.run(async (tx) => {
      const person = requireInScope(await this.repo.findById(tx, scopes.SCOPE_ALL, id));
      return { ...person, aliases: await this.repo.aliasesOf(tx, id) };
    });
  }

  /** Read only: the possible matches of a name, mobile and optional birth date (D006). Writes nothing. */
  async duplicateCheck(body: unknown): Promise<{ possible_matches: MatchSummary[] }> {
    const key = check(personRules.checkDuplicateQuery(body));
    const matches = await this.uow.run((tx) => this.matchesIn(tx, key));
    return { possible_matches: matches.map(summary) };
  }

  private async matchesIn(tx: Transaction, key: personRules.PersonKey): Promise<PersonRow[]> {
    const candidates = await this.repo.candidatesFor(tx, key);
    return candidates.filter((c) => personRules.isPossibleDuplicate(key, c));
  }

  async create(body: unknown, actor: Actor): Promise<PersonRow> {
    return this.uow.run((tx) => this.createIn(tx, body, actor));
  }

  /**
   * Read only (FS-37): the ids of the active persons that are possible duplicates of the key (D006), for the import
   * review report. The caller owns the transaction. Ids only, never a name, mobile or birth date.
   */
  async possibleDuplicateIds(tx: Transaction, key: personRules.PersonKey): Promise<string[]> {
    return (await this.matchesIn(tx, key)).map((m) => m.id);
  }

  /**
   * Creates the person inside the caller's transaction (FS-37: the import commit; `create` calls it). The same
   * duplicate check, audit row and rules as `create`; a possible duplicate without `confirm_not_duplicate` is a
   * CONFLICT and nothing is written. The caller's transaction decides commit or rollback.
   */
  async createIn(tx: Transaction, body: unknown, actor: Actor): Promise<PersonRow> {
    const input = check(personRules.checkPersonCreate(body));
    await this.repo.lockPersonKey(tx, input);
    const matches = await this.matchesIn(tx, input);
    if (matches.length > 0 && !input.confirmNotDuplicate)
      // The failure envelope keeps only row_version, updated_by_name and updated_at of `current` (envelope.ts, a global
      // mapping this slice does not change), so the matches are read with `duplicateCheck`; nothing is written.
      throw errors.conflict({}, DUPLICATE_MESSAGE);
    const saved = await this.repo.insert(
      tx,
      { id: await this.ids.allocate('PER', undefined, tx), ...input },
      actor.userId,
    );
    const override = matches.length > 0;
    await this.writeAudit(
      tx,
      PERSON_EVENTS.created,
      saved.id,
      override ? { duplicate_override: true, matched_ids: matches.map((m) => m.id) } : null,
      actor,
      override ? input.reason : null,
    );
    return saved;
  }

  async update(id: string, body: unknown, actor: Actor): Promise<PersonRow> {
    const input = check(personRules.checkPersonUpdate(body));
    const { rowVersion, ...changes } = input;
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, id, rowVersion);
      // A request that changes no value is no change: the current row is returned, row_version stays, nothing is written.
      const changed = Object.entries(changes).some(
        ([k, v]) => old[k as keyof PersonRow] !== (v as unknown),
      );
      if (!changed) return old;
      const saved = await this.repo.update(tx, id, rowVersion, changes, actor.userId);
      const fields = await this.writeHistory(tx, old, saved, actor);
      if (fields.length > 0)
        await this.writeAudit(tx, PERSON_EVENTS.updated, id, { fields }, actor, null);
      return saved;
    });
  }

  deactivate(id: string, body: unknown, actor: Actor): Promise<PersonRow> {
    return this.transition(id, body, actor, false);
  }

  reactivate(id: string, body: unknown, actor: Actor): Promise<PersonRow> {
    return this.transition(id, body, actor, true);
  }

  /** The same status again is no change: the current record is returned and nothing is written. */
  private async transition(
    id: string,
    body: unknown,
    actor: Actor,
    active: boolean,
  ): Promise<PersonRow> {
    const input = check(personRules.checkPersonTransition(body));
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, id, input.rowVersion);
      if (old.is_active === active) return old;
      if (active && old.merged_into_id !== null)
        throw errors.validation([{ path: 'id', code: 'VALUE', message: 'Merged away.' }]);
      const saved = await this.repo.update(
        tx,
        id,
        input.rowVersion,
        { is_active: active },
        actor.userId,
      );
      const fields = await this.writeHistory(tx, old, saved, actor);
      await this.writeAudit(
        tx,
        active ? PERSON_EVENTS.reactivated : PERSON_EVENTS.deactivated,
        id,
        { fields },
        actor,
        input.reason,
      );
      return saved;
    });
  }

  /**
   * Merge by confirmation (D006; plan item 5). Without `confirm: true` it is a preview (both persons as match
   * summaries with their `row_version`, nothing written). With it, a written reason and both `row_version` values,
   * the merged-away person is deactivated and linked to the survivor in one transaction with history and audit rows.
   * Nothing is deleted; aliases stay on the person that holds them.
   */
  async merge(id: string, body: unknown, actor: Actor): Promise<MergeResult> {
    const input = check(personRules.checkPersonMerge(body));
    return this.uow.run(async (tx) => {
      const { first: from, second: into } = await this.repo.getPairForUpdate(tx, id, input.intoId);
      if (!from || !into) throw errors.notFound();
      const refusal = personRules.mergeRefusal(from, into);
      if (refusal === 'SAME')
        throw errors.validation([{ path: 'into_id', code: 'VALUE', message: 'Same person.' }]);
      // Stale versions answer CONFLICT before the status check: a person deactivated or merged after the preview is
      // a change the caller has not seen, not bad input.
      if (input.confirm) {
        if (from.row_version !== input.rowVersion) throw errors.conflict(from);
        if (into.row_version !== input.intoRowVersion) throw errors.conflict(into);
      }
      if (refusal === 'INACTIVE')
        throw errors.validation([{ path: 'id', code: 'VALUE', message: 'Cannot merge.' }]);
      // L4: the employee and the user account follow the merge to the survivor; if both persons already have one, a
      // human resolves it first, so the merge is refused and nothing is written.
      const employeePlan = await this.employees.planPersonLink(tx, id, into.id);
      const userPlan = await this.userLinks.plan(tx, id, into.id);
      if (employeePlan === 'refuse' || userPlan === 'refuse')
        throw errors.validation([
          { path: 'into_id', code: 'VALUE', message: LINK_REFUSED_MESSAGE },
        ]);
      const moves = { employee: employeePlan === 'move', user: userPlan === 'move' };
      if (!input.confirm)
        return {
          merged: false,
          confirm_required: true,
          from: summary(from),
          into: summary(into),
          moves,
        };
      const saved = await this.repo.update(
        tx,
        id,
        from.row_version,
        { is_active: false, merged_into_id: into.id },
        actor.userId,
      );
      await this.writeHistory(tx, from, saved, actor);
      await this.writeAudit(
        tx,
        PERSON_EVENTS.merged,
        id,
        { into_id: into.id },
        actor,
        input.reason,
      );
      if (moves.employee) await this.employees.movePersonLink(tx, id, into.id, actor, input.reason);
      if (moves.user) await this.userLinks.move(tx, id, into.id, actor, input.reason);
      return {
        merged: true,
        confirm_required: false,
        from: summary(saved),
        into: summary(into),
        moves,
      };
    });
  }

  async addAlias(personId: string, body: unknown, actor: Actor): Promise<AliasRow> {
    const input = check(personRules.checkAliasCreate(body));
    return this.uow.run(async (tx) => {
      const person = await this.repo.getForUpdate(tx, personId);
      if (!person) throw errors.notFound();
      const same = await this.repo.aliasesWithValue(tx, input.alias_type, input.value);
      if (same.some((a) => personRules.windowsOverlap(a, input)))
        throw errors.validation([
          { path: 'valid_from', code: 'VALUE', message: 'Overlaps another alias.' },
        ]);
      const saved = await this.repo.insertAlias(
        tx,
        { id: await this.ids.allocate('PAL', undefined, tx), person_id: personId, ...input },
        actor.userId,
      );
      await this.writeAudit(
        tx,
        PERSON_EVENTS.aliasAdded,
        saved.id,
        { person_id: personId, alias_type: saved.alias_type },
        actor,
        null,
      );
      return saved;
    });
  }

  async endDateAlias(
    personId: string,
    aliasId: string,
    body: unknown,
    actor: Actor,
  ): Promise<AliasRow> {
    const input = check(personRules.checkAliasEnd(body));
    return this.uow.run(async (tx) => {
      const person = await this.repo.getForUpdate(tx, personId);
      if (!person) throw errors.notFound();
      const alias = await this.repo.aliasForUpdate(tx, personId, aliasId);
      if (!alias) throw errors.notFound();
      if (!personRules.canEndDate(alias, input.valid_to))
        throw errors.validation([
          { path: 'valid_to', code: 'VALUE', message: 'Cannot end this alias.' },
        ]);
      const saved = await this.repo.endDateAlias(tx, aliasId, input.valid_to);
      await this.writeAudit(
        tx,
        PERSON_EVENTS.aliasEnded,
        aliasId,
        { person_id: personId, alias_type: saved.alias_type },
        actor,
        null,
      );
      return saved;
    });
  }

  /** Locks the row; NOT_FOUND when missing, CONFLICT (with the current record) for a stale version. */
  private async lockedFor(tx: Transaction, id: string, rowVersion: number): Promise<PersonRow> {
    const row = await this.repo.getForUpdate(tx, id);
    if (!row) throw errors.notFound();
    if (row.row_version !== rowVersion) throw errors.conflict(row);
    return row;
  }

  /** One record_history row per changed field (ENT-020 History F). Returns the changed field names. */
  private async writeHistory(
    tx: Transaction,
    old: PersonRow,
    now: PersonRow,
    actor: Actor,
  ): Promise<string[]> {
    const changes: FieldChange[] = [];
    for (const f of HISTORY_FIELDS) {
      if (old[f] === now[f]) continue;
      changes.push({
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: ENTITY,
        recordId: now.id,
        field: f,
        oldValue: old[f],
        newValue: now[f],
        userId: actor.userId,
      });
    }
    await this.history.writeFields(tx, changes);
    return changes.map((c) => c.field);
  }

  /** Audit rows carry ids and field names only (plan L4); the person's values never go in. */
  private async writeAudit(
    tx: Transaction,
    action: string,
    personId: string,
    detail: Record<string, unknown> | null,
    actor: Actor,
    reason: string | null,
  ): Promise<void> {
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action,
      entity: action.startsWith('PERSON.ALIAS') ? ALIAS_ENTITY : ENTITY,
      recordId: personId,
      oldValue: null,
      newValue: detail,
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason,
    });
  }
}
