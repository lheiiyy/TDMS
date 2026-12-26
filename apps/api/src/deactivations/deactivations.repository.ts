import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** The user facts an approval hook needs (the decider and the requester come from the approval row as ids only). */
export interface UserFacts {
  id: string;
  hr_employee_no: string;
}

/** FS-36 reads that no other module offers. Only a repository touches the driver. */
@Injectable()
export class DeactivationsRepository {
  async userFacts(tx: Transaction, id: string): Promise<UserFacts | null> {
    assertTransaction(tx, 'DeactivationsRepository.userFacts');
    const rows = await tx.$queryRawUnsafe<UserFacts[]>(
      `select id, hr_employee_no from users where id = $1`,
      id,
    );
    return rows[0] ?? null;
  }
}
