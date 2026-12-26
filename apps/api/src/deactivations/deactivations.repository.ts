import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** The user facts an approval hook needs (the decider and the requester come from the approval row as ids only). */
export interface UserFacts {
  id: string;
  hr_employee_no: string;
  person_id: string | null;
  status: string;
}

/** FS-36 reads that no other module offers. Only a repository touches the driver. */
@Injectable()
export class DeactivationsRepository {
  async userFacts(tx: Transaction, id: string): Promise<UserFacts | null> {
    assertTransaction(tx, 'DeactivationsRepository.userFacts');
    const rows = await tx.$queryRawUnsafe<UserFacts[]>(
      `select id, hr_employee_no, person_id, status from users where id = $1`,
      id,
    );
    return rows[0] ?? null;
  }

  /** The user linked to a person (any status), or null: the linked-user rule L6 of WF-008. Read only. */
  async userOfPerson(tx: Transaction, personId: string): Promise<UserFacts | null> {
    assertTransaction(tx, 'DeactivationsRepository.userOfPerson');
    const rows = await tx.$queryRawUnsafe<UserFacts[]>(
      `select id, hr_employee_no, person_id, status from users where person_id = $1`,
      personId,
    );
    return rows[0] ?? null;
  }
}
