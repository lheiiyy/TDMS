// User administration rules (FS-21; PERM-110, PERM-115, WF-012; PERMISSIONS: no self-role-change, last-Admin guard).
// Pure: no I/O, no clock. Field codes and fixed messages follow the validation kernel; a message never echoes
// the submitted value.
import type { FieldProblem } from './envelope.js';
import { CONTROL } from './rules-common.js';

export type Checked<T> = { ok: true; value: T } | { ok: false; fields: FieldProblem[] };

/** D082 / PERMISSIONS: only the five T&D roles can be created (Store Head and Area Manager are v2). */
export const CREATABLE_ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
export type CreatableRole = (typeof CREATABLE_ROLES)[number];
export const USER_STATUSES = ['active', 'deactivated'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** The business rule id carried by `BLOCKED_BY_RULE` for the self and last-Admin guards (RULE-006, AR-09). */
export const RULE_ADMIN_LOCKOUT = 'RULE-006';
export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const SHORT_NAME_MAX = 60;
export const EMPLOYEE_NO_MAX = 32;

const MESSAGES = {
  REQUIRED: 'Required.',
  TYPE: 'Wrong type.',
  UNKNOWN_FIELD: 'Unknown field.',
  LENGTH: 'Wrong length.',
  RANGE: 'Out of range.',
  VALUE: 'Not an allowed value.',
  FORMAT: 'Wrong format.',
} as const;
type Code = keyof typeof MESSAGES;
const problem = (path: string, code: Code): FieldProblem => ({
  path,
  code,
  message: MESSAGES[code],
});
const isPlain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const shown = (k: string): string => (k.length > 40 ? k.slice(0, 40) : k);

function unknownFields(b: Record<string, unknown>, allowed: readonly string[], f: FieldProblem[]) {
  for (const k of Object.keys(b))
    if (!allowed.includes(k)) f.push(problem(shown(k), 'UNKNOWN_FIELD'));
}

function reasonOf(b: Record<string, unknown>, f: FieldProblem[], optional: boolean): string {
  if (b.reason === undefined || b.reason === null) {
    if (!optional) f.push(problem('reason', 'REQUIRED'));
    return '';
  }
  if (typeof b.reason !== 'string') f.push(problem('reason', 'TYPE'));
  else {
    const t = b.reason.trim();
    if (t === '') {
      if (!optional) f.push(problem('reason', 'REQUIRED'));
    } else if (t.length < REASON_MIN || t.length > REASON_MAX) f.push(problem('reason', 'LENGTH'));
    else if (CONTROL.test(t)) f.push(problem('reason', 'FORMAT'));
    else return t;
  }
  return '';
}

function rowVersionOf(b: Record<string, unknown>, f: FieldProblem[]): number {
  if (b.row_version === undefined) f.push(problem('row_version', 'REQUIRED'));
  else if (typeof b.row_version !== 'number' || !Number.isInteger(b.row_version))
    f.push(problem('row_version', 'TYPE'));
  else if (b.row_version < 1) f.push(problem('row_version', 'RANGE'));
  else return b.row_version;
  return 0;
}

function roleOf(b: Record<string, unknown>, f: FieldProblem[]): CreatableRole {
  if (b.role_code === undefined) f.push(problem('role_code', 'REQUIRED'));
  else if (typeof b.role_code !== 'string') f.push(problem('role_code', 'TYPE'));
  else if (!(CREATABLE_ROLES as readonly string[]).includes(b.role_code))
    f.push(problem('role_code', 'VALUE'));
  else return b.role_code as CreatableRole;
  return 'officer';
}

export interface CreateRequest {
  hrEmployeeNo: string;
  shortName: string;
  roleCode: CreatableRole;
  reason: string;
}

/** `{hr_employee_no, short_name, role_code, reason?}`. No password field exists: the server generates it. */
export function checkCreateBody(body: unknown): Checked<CreateRequest> {
  const b = isPlain(body) ? body : {};
  const f: FieldProblem[] = [];
  unknownFields(b, ['hr_employee_no', 'short_name', 'role_code', 'reason'], f);
  let hrEmployeeNo = '';
  if (b.hr_employee_no === undefined) f.push(problem('hr_employee_no', 'REQUIRED'));
  else if (typeof b.hr_employee_no !== 'string') f.push(problem('hr_employee_no', 'TYPE'));
  else if (!/^[0-9]+$/.test(b.hr_employee_no) || b.hr_employee_no.length > EMPLOYEE_NO_MAX)
    f.push(problem('hr_employee_no', 'FORMAT'));
  else hrEmployeeNo = b.hr_employee_no;
  let shortName = '';
  if (b.short_name === undefined) f.push(problem('short_name', 'REQUIRED'));
  else if (typeof b.short_name !== 'string') f.push(problem('short_name', 'TYPE'));
  else {
    const t = b.short_name.trim();
    if (t === '') f.push(problem('short_name', 'REQUIRED'));
    else if (t.length > SHORT_NAME_MAX) f.push(problem('short_name', 'LENGTH'));
    else if (CONTROL.test(t)) f.push(problem('short_name', 'FORMAT'));
    else shortName = t;
  }
  const roleCode = roleOf(b, f);
  const reason = reasonOf(b, f, true);
  if (f.length > 0) return { ok: false, fields: f };
  return { ok: true, value: { hrEmployeeNo, shortName, roleCode, reason } };
}

export interface RoleRequest {
  roleCode: CreatableRole;
  reason: string;
  rowVersion: number;
}

/** `{role_code, reason, row_version}`; the reason is required (who, what, when and why). */
export function checkRoleBody(body: unknown): Checked<RoleRequest> {
  const b = isPlain(body) ? body : {};
  const f: FieldProblem[] = [];
  unknownFields(b, ['role_code', 'reason', 'row_version'], f);
  const roleCode = roleOf(b, f);
  const reason = reasonOf(b, f, false);
  const rowVersion = rowVersionOf(b, f);
  if (f.length > 0) return { ok: false, fields: f };
  return { ok: true, value: { roleCode, reason, rowVersion } };
}

export interface StatusRequest {
  status: UserStatus;
  reason: string;
  rowVersion: number;
}

/** `{status, reason, row_version}`. */
export function checkStatusBody(body: unknown): Checked<StatusRequest> {
  const b = isPlain(body) ? body : {};
  const f: FieldProblem[] = [];
  unknownFields(b, ['status', 'reason', 'row_version'], f);
  let status: UserStatus = 'active';
  if (b.status === undefined) f.push(problem('status', 'REQUIRED'));
  else if (typeof b.status !== 'string') f.push(problem('status', 'TYPE'));
  else if (!(USER_STATUSES as readonly string[]).includes(b.status))
    f.push(problem('status', 'VALUE'));
  else status = b.status as UserStatus;
  const reason = reasonOf(b, f, false);
  const rowVersion = rowVersionOf(b, f);
  if (f.length > 0) return { ok: false, fields: f };
  return { ok: true, value: { status, reason, rowVersion } };
}

/** Last-Admin guard: false only when the target is the only active Admin. */
export function canLoseAdmin(activeAdminIds: readonly string[], targetId: string): boolean {
  if (!activeAdminIds.includes(targetId)) return true;
  return activeAdminIds.length > 1;
}

/** PERM-110: a user cannot change their own role (and, here, cannot deactivate themselves). */
export function isSelf(actorId: string, targetId: string): boolean {
  return actorId === targetId;
}
