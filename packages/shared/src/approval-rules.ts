// Approval request rules (FS-19; DATA-MODEL ENT-114; PERMISSIONS AR-09, AR-15, DL-02; D072). Pure: no I/O, no clock.
import type { FieldProblem } from './envelope.js';
import {
  CONTROL,
  REASON_MAX,
  isPlain,
  pageParams,
  problem,
  requiredText,
  rowVersionOf,
  unknownKeys,
  type Checked,
  type PageCursor,
} from './rules-common.js';

/** The three kinds only; a further kind needs a later decision (ENT-114). */
export const KINDS = ['DELEGATION', 'EMPLOYEE_DEACTIVATION', 'CAPAR_CLOSURE'] as const;
export type Kind = (typeof KINDS)[number];
/** ISS-P2-09 (Leo, 2026-12-18): a pending request whose delegation is cancelled becomes `withdrawn`. */
export const STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;
export type Status = (typeof STATUSES)[number];
export type Decision = 'approved' | 'rejected';
export const APPROVAL_ID_PATTERN = /^APR-[0-9]{6}$/;
export const SUBJECT_TYPE_PATTERN = /^[a-z][a-z0-9_]{0,59}$/;
export const ID_MAX = 64;
export const REMARK_MAX = 500;

/** Role codes as stored in `roles` (FS-14). The Store Head and Area Manager roles have no approval right. */
export type RoleCode = 'officer' | 'supervisor' | 'manager' | 'senior' | 'admin';
const ROLE_ORDER: readonly RoleCode[] = ['officer', 'supervisor', 'manager', 'senior', 'admin'];

/**
 * The PERM id each kind needs from the decider, checked server side from the matrix. DELEGATION has none here: the
 * PERM-102 cells for M, Sr and A are qualified ("Y (S requests)" and so on) and the matrix keeps them denied until
 * FS-20 refines them, so the DL-02 approver rule in `mayDecide` is the check for that kind. The matrix is not changed.
 */
export const KIND_PERM: Readonly<Record<Kind, string | null>> = Object.freeze({
  DELEGATION: null,
  EMPLOYEE_DEACTIVATION: 'PERM-115',
  CAPAR_CLOSURE: 'PERM-024',
});

/** pending moves to approved, rejected or withdrawn; the other three statuses are final. */
export function canTransition(from: Status, to: Status): boolean {
  return from === 'pending' && (to === 'approved' || to === 'rejected' || to === 'withdrawn');
}

export const isKind = (v: unknown): v is Kind =>
  typeof v === 'string' && (KINDS as readonly string[]).includes(v);
export const isApprovalId = (s: unknown): s is string =>
  typeof s === 'string' && APPROVAL_ID_PATTERN.test(s);
const isRole = (v: unknown): v is RoleCode =>
  typeof v === 'string' && (ROLE_ORDER as readonly string[]).includes(v);

/**
 * DL-02 and PERM-102 (Leo, issue #185, 2026-12-20): a Supervisor's delegation is decided by a Manager or a Senior
 * Training Manager, a Manager's by Sr, Sr's by A. Any other requester role has no approver.
 */
export function delegationApproverRoles(requesterRole: string): readonly RoleCode[] {
  if (requesterRole === 'supervisor') return ['manager', 'senior'];
  if (requesterRole === 'manager') return ['senior'];
  if (requesterRole === 'senior') return ['admin'];
  return [];
}

/** A role the approver holds. `delegated` is true for a role held only through a delegation (DL-02 dagger, FS-20). */
export interface HeldRole {
  readonly code: string;
  readonly delegated: boolean;
}

export interface ApproverInput {
  readonly kind: Kind;
  readonly requestedBy: string;
  /** The role of the person who raised the request (needed by DELEGATION only). */
  readonly requesterRole: string | null;
  readonly approverId: string;
  /** The approver's role set. FS-19 passes the one session role with `delegated: false`; FS-20 passes effective roles. */
  readonly approverRoles: readonly HeldRole[];
  /** CAPAR_CLOSURE only: who moved the case to Endorsed (from the CaseEndorsementPort); null when unknown. */
  readonly endorser: { readonly userId: string; readonly roleCode: string } | null;
}

export type ApproverVerdict =
  | { allowed: true }
  | {
      allowed: false;
      reason:
        | 'SELF_APPROVAL'
        | 'ROLE_NOT_ALLOWED'
        | 'DELEGATED_ROLE'
        | 'REQUESTER_ROLE'
        | 'ENDORSER_UNKNOWN';
    };

const SUPERVISOR_UP: readonly RoleCode[] = ['supervisor', 'manager', 'senior', 'admin'];
const heldOwn = (roles: readonly HeldRole[], allowed: readonly string[]): boolean =>
  roles.some((r) => !r.delegated && allowed.includes(r.code));
const heldOnlyByDelegation = (roles: readonly HeldRole[], allowed: readonly string[]): boolean =>
  roles.some((r) => r.delegated && allowed.includes(r.code)) && !heldOwn(roles, allowed);

/**
 * May this person decide this request? Self-approval is refused for every kind (AR-09) except the CAPAR closure
 * exception (AR-15, D072): an S, M, Sr or A who moved the case to Endorsed may also close it. If an Officer
 * endorsed it, an S or higher closes it. A role held only by delegation never approves (DL-02).
 */
export function mayDecide(i: ApproverInput): ApproverVerdict {
  const self = i.approverId === i.requestedBy;
  const deny = (
    reason: Exclude<ApproverVerdict, { allowed: true }>['reason'],
  ): ApproverVerdict => ({
    allowed: false,
    reason,
  });
  switch (i.kind) {
    case 'DELEGATION': {
      const needed = delegationApproverRoles(i.requesterRole ?? '');
      if (needed.length === 0) return deny('REQUESTER_ROLE');
      if (self) return deny('SELF_APPROVAL');
      if (heldOwn(i.approverRoles, needed)) return { allowed: true };
      return deny(
        heldOnlyByDelegation(i.approverRoles, needed) ? 'DELEGATED_ROLE' : 'ROLE_NOT_ALLOWED',
      );
    }
    case 'EMPLOYEE_DEACTIVATION': {
      if (self) return deny('SELF_APPROVAL');
      if (heldOwn(i.approverRoles, ['admin'])) return { allowed: true };
      return deny(
        heldOnlyByDelegation(i.approverRoles, ['admin']) ? 'DELEGATED_ROLE' : 'ROLE_NOT_ALLOWED',
      );
    }
    case 'CAPAR_CLOSURE': {
      if (!heldOwn(i.approverRoles, SUPERVISOR_UP))
        return deny(
          heldOnlyByDelegation(i.approverRoles, SUPERVISOR_UP)
            ? 'DELEGATED_ROLE'
            : 'ROLE_NOT_ALLOWED',
        );
      if (i.endorser === null) return deny('ENDORSER_UNKNOWN');
      if (self) {
        // The exception: the requester may close it only as the S+ who moved the case to Endorsed.
        const endorsedByApprover =
          i.endorser.userId === i.approverId &&
          SUPERVISOR_UP.includes(i.endorser.roleCode as RoleCode);
        return endorsedByApprover ? { allowed: true } : deny('SELF_APPROVAL');
      }
      return { allowed: true };
    }
  }
}

/**
 * Which requests an approver of this role may see in the inbox (PERM-100: only what that role may decide):
 * the kinds with no requester dependency, and for DELEGATION the requester roles it approves.
 * A role with no approval right gets nothing. A role held by delegation is not passed (FS-20 later).
 */
export function inboxFilter(roleCode: string): {
  kinds: Kind[];
  delegationRequesterRoles: string[];
} {
  if (!isRole(roleCode) || !SUPERVISOR_UP.includes(roleCode))
    return { kinds: [], delegationRequesterRoles: [] };
  const kinds: Kind[] = ['CAPAR_CLOSURE'];
  if (roleCode === 'admin') kinds.push('EMPLOYEE_DEACTIVATION');
  const requesters = (['supervisor', 'manager', 'senior'] as const).filter((q) =>
    delegationApproverRoles(q).includes(roleCode),
  );
  return { kinds, delegationRequesterRoles: requesters };
}

/** A reason is required to reject, and to approve a deactivation (AR-11). */
export const remarkRequired = (kind: Kind, decision: Decision): boolean =>
  decision === 'rejected' || (kind === 'EMPLOYEE_DEACTIVATION' && decision === 'approved');

const plainId = (s: string): boolean => s.length >= 1 && s.length <= ID_MAX && !CONTROL.test(s);

export interface CreateRequest {
  kind: Kind;
  subjectType: string;
  subjectId: string;
  remark: string | null;
}

/** Checks the input of `ApprovalService.create` (a service method; there is no route for it, plan L1). */
export function checkCreate(input: unknown): Checked<CreateRequest> {
  const b = isPlain(input) ? input : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['kind', 'subject_type', 'subject_id', 'remark'], fields);
  let kind: Kind = 'DELEGATION';
  if (b.kind === undefined) fields.push(problem('kind', 'REQUIRED'));
  else if (typeof b.kind !== 'string') fields.push(problem('kind', 'TYPE'));
  else if (!isKind(b.kind)) fields.push(problem('kind', 'VALUE'));
  else kind = b.kind;
  let subjectType = '';
  if (b.subject_type === undefined) fields.push(problem('subject_type', 'REQUIRED'));
  else if (typeof b.subject_type !== 'string') fields.push(problem('subject_type', 'TYPE'));
  else if (!SUBJECT_TYPE_PATTERN.test(b.subject_type))
    fields.push(problem('subject_type', 'FORMAT'));
  else subjectType = b.subject_type;
  let subjectId = '';
  if (b.subject_id === undefined) fields.push(problem('subject_id', 'REQUIRED'));
  else if (typeof b.subject_id !== 'string') fields.push(problem('subject_id', 'TYPE'));
  else if (!plainId(b.subject_id)) fields.push(problem('subject_id', 'FORMAT'));
  else subjectId = b.subject_id;
  const remark = optionalRemark(b, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { kind, subjectType, subjectId, remark } };
}

function optionalRemark(b: Record<string, unknown>, fields: FieldProblem[]): string | null {
  if (b.remark === undefined || b.remark === null) return null;
  if (typeof b.remark !== 'string') fields.push(problem('remark', 'TYPE'));
  else {
    const t = b.remark.trim();
    if (t.length > REMARK_MAX) fields.push(problem('remark', 'LENGTH'));
    else if (CONTROL.test(t)) fields.push(problem('remark', 'FORMAT'));
    else if (t !== '') return t;
  }
  return null;
}

export interface DecisionRequest {
  rowVersion: number;
  decision: Decision;
  remark: string | null;
}

/** Checks the body of `approvals.decide` `{row_version, decision, remark?}`. The kind is known only at decision time. */
export function checkDecisionBody(body: unknown): Checked<DecisionRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['row_version', 'decision', 'remark'], fields);
  const rowVersion = rowVersionOf(b, fields);
  let decision: Decision = 'approved';
  if (b.decision === undefined) fields.push(problem('decision', 'REQUIRED'));
  else if (typeof b.decision !== 'string') fields.push(problem('decision', 'TYPE'));
  else if (b.decision !== 'approved' && b.decision !== 'rejected')
    fields.push(problem('decision', 'VALUE'));
  else decision = b.decision;
  const remark = optionalRemark(b, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { rowVersion, decision, remark } };
}

/** Checks the reason of `ApprovalService.withdraw` (a service method). A withdrawal always carries its reason. */
export function checkWithdrawReason(input: unknown): Checked<{ reason: string }> {
  const fields: FieldProblem[] = [];
  const reason = requiredText({ reason: input }, 'reason', REASON_MAX, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { reason } };
}

export interface ApprovalListQuery {
  limit: number;
  after: PageCursor | null;
  status: Status | null;
}

/** Checks the query of `approvals.list`: `?cursor=&limit=1..50&status=`. */
export function checkListQuery(query: unknown): Checked<ApprovalListQuery> {
  const q = isPlain(query) ? query : {};
  const fields: FieldProblem[] = [];
  unknownKeys(q, ['cursor', 'limit', 'status'], fields);
  const { limit, after } = pageParams(q, APPROVAL_ID_PATTERN, fields);
  let status: Status | null = null;
  if (q.status !== undefined) {
    if (typeof q.status !== 'string') fields.push(problem('status', 'TYPE'));
    else if (!(STATUSES as readonly string[]).includes(q.status))
      fields.push(problem('status', 'VALUE'));
    else status = q.status as Status;
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { limit, after, status } };
}

export { encodeCursor, decodeCursor } from './rules-common.js';
