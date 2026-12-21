// Delegation rules (FS-20; DATA-MODEL ENT-029; PERMISSIONS DL-01 to DL-08, AMB-14; WF-007; CONFIGURATION CFG-105).
// Pure: no I/O, no clock. The caller passes `today` (the Manila calendar date from the Clock port).
import { addDays, daysBetween, isValidDate } from './dates.js';
import type { FieldProblem } from './envelope.js';
import {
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

export const DELEGATION_ID_PATTERN = /^DLG-[0-9]{4}$/;
export const USER_ID_PATTERN = /^USR-[0-9]{4}$/;
/** The setting that limits a delegation in calendar days (CFG-105, CD-24: 30, Leo 2026-12-21). */
export const MAX_DAYS_KEY = 'CFG-105';

/** Role codes in order of access. Store Head and Area Manager have no place in the order. */
export type RoleCode = 'officer' | 'supervisor' | 'manager' | 'senior' | 'admin';
const ROLE_ORDER: readonly RoleCode[] = ['officer', 'supervisor', 'manager', 'senior', 'admin'];
/** Only these roles may delegate (PERM-101; DL-01). FLAG-001 is not a role and is never in this list (AMB-14). */
export const DELEGABLE_ROLES: readonly RoleCode[] = ['supervisor', 'manager', 'senior'];
/** The two stored values of `delegations.status` (plan L2); the rest is derived. */
export const STORED_STATUSES = ['requested', 'cancelled'] as const;
export type StoredStatus = (typeof STORED_STATUSES)[number];
/** The decision recorded in `approval_requests` (read, never copied here). */
export type Decision = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export type DerivedState =
  | 'pending'
  | 'rejected'
  | 'withdrawn'
  | 'cancelled'
  | 'scheduled'
  | 'active'
  | 'ended';

export const isDelegationId = (s: unknown): s is string =>
  typeof s === 'string' && DELEGATION_ID_PATTERN.test(s);
const rank = (code: string): number => ROLE_ORDER.indexOf(code as RoleCode);
const isDate = (v: unknown): v is string => typeof v === 'string' && isValidDate(v);

// ---------------------------------------------------------------- request body

export interface RequestBody {
  toUserId: string;
  /** Null when the body did not name a role: the requester's own role is used. */
  roleCode: string | null;
  startDate: string;
  endDate: string;
  reason: string;
}

/** Checks the body of `delegations.request` `{to_user_id, role_code?, start_date, end_date, reason}`. */
export function checkRequestBody(body: unknown): Checked<RequestBody> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['to_user_id', 'role_code', 'start_date', 'end_date', 'reason'], fields);
  let toUserId = '';
  if (b.to_user_id === undefined) fields.push(problem('to_user_id', 'REQUIRED'));
  else if (typeof b.to_user_id !== 'string') fields.push(problem('to_user_id', 'TYPE'));
  else if (!USER_ID_PATTERN.test(b.to_user_id)) fields.push(problem('to_user_id', 'FORMAT'));
  else toUserId = b.to_user_id;
  let roleCode: string | null = null;
  if (b.role_code !== undefined && b.role_code !== null) {
    if (typeof b.role_code !== 'string') fields.push(problem('role_code', 'TYPE'));
    else if (!(DELEGABLE_ROLES as readonly string[]).includes(b.role_code))
      fields.push(problem('role_code', 'VALUE'));
    else roleCode = b.role_code;
  }
  const dateOf = (key: 'start_date' | 'end_date'): string => {
    const v = b[key];
    if (v === undefined || v === null) fields.push(problem(key, 'REQUIRED'));
    else if (typeof v !== 'string') fields.push(problem(key, 'TYPE'));
    else if (!isDate(v)) fields.push(problem(key, 'FORMAT'));
    else return v;
    return '';
  };
  const startDate = dateOf('start_date');
  const endDate = dateOf('end_date');
  const reason = requiredText(b, 'reason', REASON_MAX, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { toUserId, roleCode, startDate, endDate, reason } };
}

// ---------------------------------------------------------------- dates (DL-01, CD-24)

/**
 * Dates of a request: the start is not before today, the end is required and not before the start, and the length
 * in calendar days, both ends counted (1 Jan to 30 Jan is 30 days), is not over CFG-105 (plan L3).
 */
export function checkDates(i: {
  today: string;
  startDate: string;
  endDate: string;
  maxDays: number;
}): FieldProblem[] {
  const out: FieldProblem[] = [];
  if (i.startDate < i.today) out.push(problem('start_date', 'RANGE'));
  if (i.endDate < i.startDate) out.push(problem('end_date', 'RANGE'));
  else if (daysBetween(i.startDate, i.endDate) + 1 > i.maxDays)
    out.push(problem('end_date', 'RANGE'));
  return out;
}

/** Length in calendar days, both ends counted. */
export const lengthInDays = (startDate: string, endDate: string): number =>
  daysBetween(startDate, endDate) + 1;

/** The last end date a request starting on `startDate` may have under CFG-105. */
export const latestEnd = (startDate: string, maxDays: number): string =>
  addDays(startDate, maxDays - 1);

// ---------------------------------------------------------------- request checks (DL-01, DL-07)

/** One role the requester holds. `delegated` is true when it comes only from a delegation. */
export interface HeldRole {
  readonly code: string;
  readonly delegated: boolean;
}

export interface OtherDelegation {
  readonly startDate: string;
  readonly endDate: string;
  readonly storedStatus: StoredStatus;
  readonly decision: Decision;
}

export type RefusalReason =
  | 'REQUESTER_ROLE'
  | 'RE_DELEGATION'
  | 'ROLE_NOT_OWN'
  | 'DELEGATE_IS_SELF'
  | 'DELEGATE_NOT_LOWER'
  | 'DELEGATE_INACTIVE'
  | 'OVERLAP';

export type RequestVerdict =
  | { allowed: true; roleCode: string }
  | { allowed: false; reason: RefusalReason };

/** A delegation counts for the overlap rule while it is not cancelled and its request is pending or approved. */
export function countsForOverlap(d: OtherDelegation): boolean {
  return d.storedStatus !== 'cancelled' && (d.decision === 'pending' || d.decision === 'approved');
}

/**
 * May this person request this delegation? (DL-01, DL-07, AMB-14.) Only S, M or Sr by their own role; the role
 * delegated is the requester's own role, never one held by delegation (no re-delegation) and never FLAG-001
 * (not a role); the delegate is someone else, active, whose own role is lower; no overlap with the requester's other
 * pending or approved delegations (adjacent dates are allowed).
 */
export function checkRequest(i: {
  requesterId: string;
  requesterOwnRole: string;
  /** Every role the requester holds now (own role plus active delegated roles). */
  requesterRoles: readonly HeldRole[];
  requestedRole: string | null;
  delegateId: string;
  delegateRole: string;
  delegateActive: boolean;
  startDate: string;
  endDate: string;
  existing: readonly OtherDelegation[];
}): RequestVerdict {
  const deny = (reason: RefusalReason): RequestVerdict => ({ allowed: false, reason });
  const own = i.requesterRoles.find((r) => !r.delegated && r.code === i.requesterOwnRole);
  if (!own || !(DELEGABLE_ROLES as readonly string[]).includes(i.requesterOwnRole)) {
    // An Officer who holds a delegated role must not pass it on (DL-07).
    if (
      i.requestedRole !== null &&
      i.requesterRoles.some((r) => r.delegated && r.code === i.requestedRole)
    )
      return deny('RE_DELEGATION');
    return deny('REQUESTER_ROLE');
  }
  const role = i.requestedRole ?? i.requesterOwnRole;
  if (role !== i.requesterOwnRole) {
    return i.requesterRoles.some((r) => r.delegated && r.code === role)
      ? deny('RE_DELEGATION')
      : deny('ROLE_NOT_OWN');
  }
  if (i.delegateId === i.requesterId) return deny('DELEGATE_IS_SELF');
  if (!i.delegateActive) return deny('DELEGATE_INACTIVE');
  if (rank(i.delegateRole) < 0 || rank(i.delegateRole) >= rank(role))
    return deny('DELEGATE_NOT_LOWER');
  const overlaps = i.existing.some(
    (d) => countsForOverlap(d) && d.startDate <= i.endDate && i.startDate <= d.endDate,
  );
  if (overlaps) return deny('OVERLAP');
  return { allowed: true, roleCode: role };
}

// ---------------------------------------------------------------- effective roles (DL-03, DL-04, DL-08)

/** What the effective-role read knows about one delegation of a delegate. */
export interface DelegationFacts {
  readonly roleCode: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly storedStatus: StoredStatus;
  readonly decision: Decision;
  /** The delegator's role now, and whether both users are active (DL-08 at read time). */
  readonly fromRoleNow: string;
  readonly fromActive: boolean;
  readonly toActive: boolean;
}

/** scheduled, active or ended by the dates, once the request is approved and the delegation is not cancelled. */
export function derivedState(
  d: Pick<DelegationFacts, 'startDate' | 'endDate' | 'storedStatus' | 'decision'>,
  today: string,
): DerivedState {
  if (d.storedStatus === 'cancelled') return 'cancelled';
  if (d.decision === 'rejected') return 'rejected';
  if (d.decision === 'withdrawn') return 'withdrawn';
  if (d.decision === 'pending') return 'pending';
  if (today < d.startDate) return 'scheduled';
  if (today > d.endDate) return 'ended';
  return 'active';
}

/**
 * The roles a person holds only through delegations on `today`. A delegation gives its role only while it is
 * active: approved, not cancelled, from the start date to the end date inclusive, both users active, and the
 * delegator still holding that role (fail closed). Cancelled, rejected, withdrawn, pending, scheduled and ended give
 * nothing. Only S, M and Sr are ever given: FLAG-001 and any other code are never added (DL-07).
 */
export function delegatedRoles(rows: readonly DelegationFacts[], today: string): string[] {
  const out: string[] = [];
  for (const d of rows) {
    if (derivedState(d, today) !== 'active') continue;
    if (!d.fromActive || !d.toActive) continue;
    if (!(DELEGABLE_ROLES as readonly string[]).includes(d.roleCode)) continue;
    if (d.fromRoleNow !== d.roleCode) continue;
    if (!out.includes(d.roleCode)) out.push(d.roleCode);
  }
  return out;
}

/** Own role first (never marked delegated), then each delegated role that is not already held as own role. */
export function effectiveRoles(ownRole: string, delegated: readonly string[]): HeldRole[] {
  const out: HeldRole[] = [{ code: ownRole, delegated: false }];
  for (const code of delegated)
    if (!out.some((r) => r.code === code)) out.push({ code, delegated: true });
  return out;
}

// ---------------------------------------------------------------- cancel, end, list

/** Checks `{row_version, reason}` of cancel and end (a reason is always required, WF-007 rows 4 and 5). */
export function checkReasonBody(body: unknown): Checked<{ rowVersion: number; reason: string }> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['row_version', 'reason'], fields);
  const rowVersion = rowVersionOf(b, fields);
  const reason = requiredText(b, 'reason', REASON_MAX, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { rowVersion, reason } };
}

/** Who may cancel: the requester only, while the delegation is not cancelled (a cancelled one is final). */
export function mayCancel(i: {
  actorId: string;
  fromUserId: string;
  storedStatus: StoredStatus;
}): boolean {
  return i.actorId === i.fromUserId && i.storedStatus !== 'cancelled';
}

/** Who may end early: only an Admin (PERM-103), and only a delegation that is not yet cancelled (plan L1). */
export function mayEnd(i: { actorRole: string; storedStatus: StoredStatus }): boolean {
  return i.actorRole === 'admin' && i.storedStatus !== 'cancelled';
}

export interface DelegationListQuery {
  limit: number;
  after: PageCursor | null;
}

/** Checks the query of `delegations.list`: `?cursor=&limit=1..50`. */
export function checkListQuery(query: unknown): Checked<DelegationListQuery> {
  const q = isPlain(query) ? query : {};
  const fields: FieldProblem[] = [];
  unknownKeys(q, ['cursor', 'limit'], fields);
  const { limit, after } = pageParams(q, DELEGATION_ID_PATTERN, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { limit, after } };
}

export { encodeCursor, decodeCursor } from './rules-common.js';
