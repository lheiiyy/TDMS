import { Injectable } from '@nestjs/common';
import type { usersReadRules } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** One user as the Admin users screen may see it (FS-27a): the allow-list of `usersReadRules.USER_VIEW_FIELDS`. */
export interface UserRow {
  id: string;
  hr_employee_no: string;
  short_name: string;
  role_code: string;
  status: string;
  execom_officer: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
  row_version: number;
}

const TS = (c: string): string =>
  `to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
/** The column list is the allow-list: `password_hash`, `email`, the throttle counters and `person_id` are never selected. */
const COLUMNS = `id, hr_employee_no, short_name, role_code, status, execom_officer, must_change_password,
  ${TS('last_login_at')} as last_login_at, ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at, row_version`;

/** The only SQL of the Admin users reads (FS-27a). Read only: there is no write method. */
@Injectable()
export class UsersReadRepository {
  async page(tx: Transaction, q: usersReadRules.UsersListQuery): Promise<UserRow[]> {
    assertTransaction(tx, 'UsersReadRepository.page');
    const params: unknown[] = [];
    let where = '';
    if (q.after) {
      params.push(q.after.at, q.after.id);
      where = `where (created_at, id) < ($1::timestamptz, $2)`;
    }
    params.push(q.limit + 1);
    return tx.$queryRawUnsafe<UserRow[]>(
      `select ${COLUMNS} from users ${where} order by created_at desc, id desc limit $${params.length}`,
      ...params,
    );
  }

  async get(tx: Transaction, id: string): Promise<UserRow | null> {
    assertTransaction(tx, 'UsersReadRepository.get');
    const r = await tx.$queryRawUnsafe<UserRow[]>(`select ${COLUMNS} from users where id = $1`, id);
    return r[0] ?? null;
  }
}
