// Admin users read rules (FS-27a; API-CONTRACT section 8.2). Pure: no I/O, no clock.
import {
  isPlain,
  pageParams,
  problem,
  unknownKeys,
  type Checked,
  type PageCursor,
} from './rules-common.js';

export const USER_ID_PATTERN = /^USR-[0-9]{4,}$/;
export const isUserId = (s: unknown): s is string =>
  typeof s === 'string' && USER_ID_PATTERN.test(s);

/**
 * The only fields the Admin users screen may see. No password hash, e-mail address, throttle counter, session or
 * reset token is ever in this list (FS-27a plan, item 2).
 */
export const USER_VIEW_FIELDS = [
  'id',
  'hr_employee_no',
  'short_name',
  'role_code',
  'status',
  'execom_officer',
  'must_change_password',
  'last_login_at',
  'created_at',
  'updated_at',
  'row_version',
] as const;

export interface UsersListQuery {
  limit: number;
  after: PageCursor | null;
}

/** Checks the query of `admin.users.list`: `?cursor=&limit=1..50`. */
export function checkListQuery(query: unknown): Checked<UsersListQuery> {
  const q = isPlain(query) ? query : {};
  const fields: ReturnType<typeof problem>[] = [];
  unknownKeys(q, ['cursor', 'limit'], fields);
  const { limit, after } = pageParams(q, USER_ID_PATTERN, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { limit, after } };
}

export { encodeCursor } from './rules-common.js';
