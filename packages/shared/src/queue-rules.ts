// Reassignment queue rules (FS-24; DATA-MODEL ENT-115; D042; WORKFLOWS WF-013). Pure: no I/O, no clock.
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

export const QUEUE_STATUSES = ['Queued', 'Reassigned', 'Closed'] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];
export const QUEUE_ID_PATTERN = /^RAQ-[0-9]{6}$/;
export const SOURCE_TYPE_PATTERN = /^[a-z][a-z0-9_]{0,59}$/;
export const ID_MAX = 64;
export const REMARK_MAX = 500;

/** Queued moves to Reassigned or Closed; both are final. */
export function canTransition(from: QueueStatus, to: QueueStatus): boolean {
  return from === 'Queued' && (to === 'Reassigned' || to === 'Closed');
}

const plainId = (s: string): boolean => s.length >= 1 && s.length <= ID_MAX && !CONTROL.test(s);

export interface OpenItem {
  sourceType: string;
  sourceId: string;
  previousOwner: string;
  reason: string;
}

/** Checks one open item handed to the queue by a deactivation hook. */
export function checkOpenItem(item: unknown): Checked<OpenItem> {
  const b = isPlain(item) ? item : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['source_type', 'source_id', 'previous_owner', 'reason'], fields);
  const id = (key: string): string => {
    const v = b[key];
    if (v === undefined) fields.push(problem(key, 'REQUIRED'));
    else if (typeof v !== 'string') fields.push(problem(key, 'TYPE'));
    else if (!plainId(v)) fields.push(problem(key, 'FORMAT'));
    else return v;
    return '';
  };
  let sourceType = '';
  if (b.source_type === undefined) fields.push(problem('source_type', 'REQUIRED'));
  else if (typeof b.source_type !== 'string') fields.push(problem('source_type', 'TYPE'));
  else if (!SOURCE_TYPE_PATTERN.test(b.source_type)) fields.push(problem('source_type', 'FORMAT'));
  else sourceType = b.source_type;
  const sourceId = id('source_id');
  const previousOwner = id('previous_owner');
  const reason = requiredText(b, 'reason', REASON_MAX, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { sourceType, sourceId, previousOwner, reason } };
}

export interface ReassignRequest {
  rowVersion: number;
  newAssignee: string;
  remark: string | null;
}

/** Checks the body of `queue.reassign` `{row_version, new_assignee, remark?}`. */
export function checkReassignRequest(body: unknown): Checked<ReassignRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['row_version', 'new_assignee', 'remark'], fields);
  const rowVersion = rowVersionOf(b, fields);
  let newAssignee = '';
  if (b.new_assignee === undefined || b.new_assignee === null)
    fields.push(problem('new_assignee', 'REQUIRED'));
  else if (typeof b.new_assignee !== 'string') fields.push(problem('new_assignee', 'TYPE'));
  else if (!plainId(b.new_assignee)) fields.push(problem('new_assignee', 'FORMAT'));
  else newAssignee = b.new_assignee;
  let remark: string | null = null;
  if (b.remark !== undefined && b.remark !== null) {
    if (typeof b.remark !== 'string') fields.push(problem('remark', 'TYPE'));
    else {
      const t = b.remark.trim();
      if (t.length > REMARK_MAX) fields.push(problem('remark', 'LENGTH'));
      else if (CONTROL.test(t)) fields.push(problem('remark', 'FORMAT'));
      else if (t !== '') remark = t;
    }
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { rowVersion, newAssignee, remark } };
}

export interface CloseRequest {
  rowVersion: number;
  reason: string;
}

/** Checks the body of `queue.close` `{row_version, reason}`. Closing needs a reason. */
export function checkCloseRequest(body: unknown): Checked<CloseRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['row_version', 'reason'], fields);
  const rowVersion = rowVersionOf(b, fields);
  const reason = requiredText(b, 'reason', REASON_MAX, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { rowVersion, reason } };
}

export interface QueueListQuery {
  limit: number;
  after: PageCursor | null;
  status: QueueStatus | null;
}

/** Checks the query of `queue.list`: `?cursor=&limit=1..50&status=`. */
export function checkListQuery(query: unknown): Checked<QueueListQuery> {
  const q = isPlain(query) ? query : {};
  const fields: FieldProblem[] = [];
  unknownKeys(q, ['cursor', 'limit', 'status'], fields);
  const { limit, after } = pageParams(q, QUEUE_ID_PATTERN, fields);
  let status: QueueStatus | null = null;
  if (q.status !== undefined) {
    if (typeof q.status !== 'string') fields.push(problem('status', 'TYPE'));
    else if (!(QUEUE_STATUSES as readonly string[]).includes(q.status))
      fields.push(problem('status', 'VALUE'));
    else status = q.status as QueueStatus;
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { limit, after, status } };
}

/** The `status_history` remark and `resolution` text of a resolved item. */
export const resolutionOf = (to: 'Reassigned' | 'Closed'): string =>
  to === 'Reassigned' ? 'reassigned' : 'closed';

export const isQueueId = (s: unknown): s is string =>
  typeof s === 'string' && QUEUE_ID_PATTERN.test(s);
export { encodeCursor, decodeCursor } from './rules-common.js';
