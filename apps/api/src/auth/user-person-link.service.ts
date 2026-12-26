import { Injectable } from '@nestjs/common';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UsersRepository } from './users.repository.js';

/** What a person merge would do with the sign-in account of the merged-away person. */
export type UserLinkPlan = 'none' | 'move' | 'refuse';

/**
 * The person link of a user account (ENT-024 `person_id`) during a person merge (FS-35, PLAN section 15 item 19(g)).
 * The caller owns the transaction. The link moves to the survivor only when the survivor has no account; nothing is
 * deleted. History keeps the old and new person id; the audit row holds ids only.
 */
@Injectable()
export class UserPersonLinkService {
  constructor(
    private readonly users: UsersRepository,
    private readonly ids: IdService,
    private readonly history: HistoryWriter,
    private readonly audit: AuditWriter,
  ) {}

  async plan(tx: Transaction, fromPersonId: string, intoPersonId: string): Promise<UserLinkPlan> {
    const from = await this.users.userOfPerson(tx, fromPersonId);
    if (from === null) return 'none';
    return (await this.users.userOfPerson(tx, intoPersonId)) === null ? 'move' : 'refuse';
  }

  /** Moves the link in the caller's transaction; returns false when there was nothing to move. */
  async move(
    tx: Transaction,
    fromPersonId: string,
    intoPersonId: string,
    actor: { userId: string; hrEmployeeNo: string },
    reason: string | null,
  ): Promise<boolean> {
    const userId = await this.users.userOfPerson(tx, fromPersonId);
    if (userId === null) return false;
    await this.users.setPersonId(tx, userId, intoPersonId, actor.userId);
    await this.history.writeFields(tx, [
      {
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: 'users',
        recordId: userId,
        field: 'person_id',
        oldValue: fromPersonId,
        newValue: intoPersonId,
        userId: actor.userId,
      },
    ]);
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action: 'USER.PERSON_LINK_MOVED',
      entity: 'users',
      recordId: userId,
      oldValue: null,
      newValue: { fields: ['person_id'] },
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason,
    });
    return true;
  }
}
