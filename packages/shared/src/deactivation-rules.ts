// Deactivation request rules (FS-36; WF-008, WF-012; PERMISSIONS rule 9, D072). Pure: no I/O, no clock.
import type { FieldProblem } from './envelope.js';
import { EMPLOYEE_ID_PATTERN } from './employee-rules.js';
import {
  isPlain,
  problem,
  requiredText,
  unknownKeys,
  REASON_MAX,
  type Checked,
} from './rules-common.js';

/** The request subjects. `user` is built with WF-012 (FS-36 PR 2); until then only `employee` is accepted. */
export const SUBJECT_TYPES = ['employee', 'user'] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];
/** The `approval_requests.subject_type` value stored for each subject (table names; DATA-MODEL ENT-114). */
export const STORED_SUBJECT: Readonly<Record<SubjectType, string>> = Object.freeze({
  employee: 'employees',
  user: 'users',
});
export const USER_ID_PATTERN = /^USR-[0-9]{4}$/;

export interface DeactivationRequest {
  subjectType: SubjectType;
  subjectId: string;
  reason: string;
}

/** Checks `{subject_type, subject_id, reason}`: type from the list, id in the pattern of the type, reason 1 to 500. */
export function checkRequest(
  input: unknown,
  allowed: readonly SubjectType[] = SUBJECT_TYPES,
): Checked<DeactivationRequest> {
  const b = isPlain(input) ? input : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['subject_type', 'subject_id', 'reason'], fields);
  let subjectType: SubjectType = 'employee';
  if (b.subject_type === undefined) fields.push(problem('subject_type', 'REQUIRED'));
  else if (typeof b.subject_type !== 'string') fields.push(problem('subject_type', 'TYPE'));
  else if (!(allowed as readonly string[]).includes(b.subject_type))
    fields.push(problem('subject_type', 'VALUE'));
  else subjectType = b.subject_type as SubjectType;
  let subjectId = '';
  if (b.subject_id === undefined) fields.push(problem('subject_id', 'REQUIRED'));
  else if (typeof b.subject_id !== 'string') fields.push(problem('subject_id', 'TYPE'));
  else if (!(subjectType === 'user' ? USER_ID_PATTERN : EMPLOYEE_ID_PATTERN).test(b.subject_id))
    fields.push(problem('subject_id', 'FORMAT'));
  else subjectId = b.subject_id;
  const reason = requiredText(b, 'reason', REASON_MAX, fields);
  return fields.length > 0
    ? { ok: false, fields }
    : { ok: true, value: { subjectType, subjectId, reason } };
}

/** Why a deactivation request is refused (the service maps each to an API error). */
export type Refusal = 'SELF' | 'NOT_ACTIVE' | 'PENDING_EXISTS';

/**
 * May this subject be requested? Never the requester's own record (WF-012 "cannot deactivate self"), only an active
 * subject, and only one pending request at a time.
 */
export function eligibility(i: {
  isSelf: boolean;
  status: string;
  hasPending: boolean;
}): Refusal | null {
  if (i.isSelf) return 'SELF';
  if (i.status !== 'active') return 'NOT_ACTIVE';
  if (i.hasPending) return 'PENDING_EXISTS';
  return null;
}
