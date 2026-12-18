// Recycle bin rules (FS-24; DATA-MODEL ENT-116; D021; API-CONTRACT section 8.15). Pure: no I/O, no clock.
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
import type { FieldProblem } from './envelope.js';

export { REASON_MAX };
export const ENTITY_PATTERN = /^[a-z][a-z0-9_]{0,59}$/;
export const RECORD_ID_MAX = 64;
/** ENT-116: a snapshot is at most 50,000 characters; a larger one is refused (plan L3). */
export const SNAPSHOT_MAX = 50000;
export const BIN_ID_PATTERN = /^RCB-[0-9]{6}$/;

export interface DeleteRequest {
  entity: string;
  id: string;
  rowVersion: number;
  reason: string;
}

/** Checks the body of `admin.delete` `{entity, id, row_version, reason}`. The reason is required (D021). */
export function checkDeleteRequest(body: unknown): Checked<DeleteRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['entity', 'id', 'row_version', 'reason'], fields);
  let entity = '';
  if (b.entity === undefined) fields.push(problem('entity', 'REQUIRED'));
  else if (typeof b.entity !== 'string') fields.push(problem('entity', 'TYPE'));
  else if (!ENTITY_PATTERN.test(b.entity)) fields.push(problem('entity', 'FORMAT'));
  else entity = b.entity;
  let id = '';
  if (b.id === undefined) fields.push(problem('id', 'REQUIRED'));
  else if (typeof b.id !== 'string') fields.push(problem('id', 'TYPE'));
  else if (b.id.length < 1 || b.id.length > RECORD_ID_MAX || CONTROL.test(b.id))
    fields.push(problem('id', 'FORMAT'));
  else id = b.id;
  const rowVersion = rowVersionOf(b, fields);
  const reason = requiredText(b, 'reason', REASON_MAX, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { entity, id, rowVersion, reason } };
}

export interface RestoreRequest {
  recycleId: string;
  reason: string;
}

/** Checks the body of `admin.restore` `{recycle_id, reason}`. */
export function checkRestoreRequest(body: unknown): Checked<RestoreRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, ['recycle_id', 'reason'], fields);
  let recycleId = '';
  if (b.recycle_id === undefined) fields.push(problem('recycle_id', 'REQUIRED'));
  else if (typeof b.recycle_id !== 'string') fields.push(problem('recycle_id', 'TYPE'));
  else if (!BIN_ID_PATTERN.test(b.recycle_id)) fields.push(problem('recycle_id', 'FORMAT'));
  else recycleId = b.recycle_id;
  const reason = requiredText(b, 'reason', REASON_MAX, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { recycleId, reason } };
}

export type SnapshotResult =
  { ok: true; json: string } | { ok: false; reason: 'NOT_AN_OBJECT' | 'TOO_LARGE' };

/** Serialises the full row for the Recycle bin. A snapshot over 50,000 characters is refused (plan L3). */
export function serializeSnapshot(row: unknown): SnapshotResult {
  if (!isPlain(row)) return { ok: false, reason: 'NOT_AN_OBJECT' };
  const json = JSON.stringify(row);
  if (json.length > SNAPSHOT_MAX) return { ok: false, reason: 'TOO_LARGE' };
  return { ok: true, json };
}

export type RestoreFailure = 'DUPLICATE' | 'MISSING_PARENT' | 'OTHER';

/**
 * Classifies the database error code of a failed restore insert: 23505 unique violation, 23503 foreign key
 * violation. Anything else is not a conflict and is rethrown by the caller.
 */
export function classifyRestoreError(pgCode: unknown): RestoreFailure {
  if (pgCode === '23505') return 'DUPLICATE';
  if (pgCode === '23503') return 'MISSING_PARENT';
  return 'OTHER';
}

export interface RecycleListQuery {
  limit: number;
  after: PageCursor | null;
}

/** Checks the query of `recycle.list`: `?cursor=&limit=1..50`. An unknown key is `UNKNOWN_FIELD`. */
export function checkListQuery(query: unknown): Checked<RecycleListQuery> {
  const q = isPlain(query) ? query : {};
  const fields: FieldProblem[] = [];
  unknownKeys(q, ['cursor', 'limit'], fields);
  const { limit, after } = pageParams(q, BIN_ID_PATTERN, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { limit, after } };
}

/** Is this record id (path parameter) a Recycle bin id? */
export const isBinId = (s: unknown): s is string => typeof s === 'string' && BIN_ID_PATTERN.test(s);
export { encodeCursor, decodeCursor } from './rules-common.js';
