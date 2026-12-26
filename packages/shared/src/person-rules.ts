// Person rules (FS-34 T2; DATA-MODEL ENT-020 persons and ENT-021 person_aliases; D006; plan L2). Pure: no I/O, no clock.
// Input schemas run on the validation kernel (validate.ts), so field problems carry the API-CONTRACT field codes and
// fixed messages that never echo a submitted value (no personal data in error text).
import type { FieldProblem } from './envelope.js';
import { run, type ObjectSchema } from './validate.js';

export const PERSON_ID_PATTERN = /^PER-[0-9]{6}$/;
export const ALIAS_ID_PATTERN = /^PAL-[0-9]{6}$/;
export const PERSON_NAME_MAX = 80;
export const PERSON_SUFFIX_MAX = 20;
export const ALIAS_VALUE_MAX = 40;
export const PERSON_LIST_MAX_PAGE_SIZE = 50;
export const ALIAS_TYPES = ['TEMP', 'HR_NO'] as const;
export type AliasType = (typeof ALIAS_TYPES)[number];
export const REASON_MAX = 500;

/** Not blank and no control characters (one line of text). */
const LINE = /^(?=.*\S)[^\u0000-\u001f\u007f]+$/;
const NAME = { type: 'text', min: 1, max: PERSON_NAME_MAX, pattern: LINE };
const OPT_NAME = { ...NAME, nullable: true };
const SUFFIX = { type: 'text', nullable: true, min: 1, max: PERSON_SUFFIX_MAX, pattern: LINE };
const MOBILE = { type: 'text', min: 1, max: 40, pattern: LINE };
const ROW_VERSION = { type: 'int', required: true, min: 1 };
const REASON = { type: 'text', min: 1, max: REASON_MAX, pattern: LINE };

export type Checked<T> = { ok: true; value: T } | { ok: false; fields: FieldProblem[] };

const problem = (path: string, code: string, message: string): FieldProblem => ({
  path,
  code,
  message,
});
const FORMAT = (path: string): FieldProblem => problem(path, 'FORMAT', 'Invalid format.');
const REQUIRED = (path: string): FieldProblem => problem(path, 'REQUIRED', 'Required.');

// ---------- normalisation (L2, option A) ----------

/** Trim, collapse inner white space and case-fold. No accent stripping. */
export function normaliseName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * The stored mobile (L2): digits only. A Philippine number written with the `+63` or `63` prefix on a 12-digit
 * value is rewritten to the `09` form. Returns null when the result is not 7 to 15 digits.
 */
export function normaliseMobile(value: string): string | null {
  let digits = value.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (!/^[0-9]+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith('63')) digits = `0${digits.slice(2)}`;
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

// ---------- duplicate check D006 ----------

export interface PersonKey {
  first_name: string;
  last_name: string;
  mobile: string;
  birth_date: string | null;
}

/**
 * D006 (plan L2, option A): a possible duplicate has the same first and last name (after `normaliseName`; middle
 * name and suffix are ignored) and the same normalised mobile; when both sides have a birth date they must also be
 * equal. The same mobile alone, or the same name alone, is not a hit. `mobile` of both sides is the stored form.
 */
export function isPossibleDuplicate(a: PersonKey, b: PersonKey): boolean {
  if (normaliseName(a.first_name) !== normaliseName(b.first_name)) return false;
  if (normaliseName(a.last_name) !== normaliseName(b.last_name)) return false;
  if (a.mobile !== b.mobile) return false;
  if (a.birth_date !== null && b.birth_date !== null && a.birth_date !== b.birth_date) return false;
  return true;
}

// ---------- alias windows ----------

export interface AliasWindow {
  valid_from: string;
  valid_to: string | null;
}

/** Two windows (yyyy-mm-dd, an open end is null) overlap when each starts on or before the other ends. */
export function windowsOverlap(a: AliasWindow, b: AliasWindow): boolean {
  const aStartsBeforeBEnds = b.valid_to === null || a.valid_from <= b.valid_to;
  const bStartsBeforeAEnds = a.valid_to === null || b.valid_from <= a.valid_to;
  return aStartsBeforeBEnds && bStartsBeforeAEnds;
}

/** An alias can be end-dated once: only while it is open, and not before it starts. */
export function canEndDate(alias: AliasWindow, validTo: string): boolean {
  return alias.valid_to === null && validTo >= alias.valid_from;
}

/** The alias value as compared and stored: trimmed, and capitals for the comparison (TEMP and HR ids are codes). */
export function aliasKey(value: string): string {
  return value.trim().toUpperCase();
}

// ---------- merge eligibility (FS-34 T5) ----------

export interface MergeSide {
  id: string;
  is_active: boolean;
  merged_into_id: string | null;
}

/** A merge needs two different persons, both active and neither already merged away. Returns the reason or null. */
export function mergeRefusal(from: MergeSide, into: MergeSide): 'SAME' | 'INACTIVE' | null {
  if (from.id === into.id) return 'SAME';
  if (!from.is_active || !into.is_active || from.merged_into_id || into.merged_into_id)
    return 'INACTIVE';
  return null;
}

// ---------- input checks ----------

export interface PersonFields {
  first_name: string;
  middle_name: string | null;
  last_name: string;
  suffix: string | null;
  mobile: string;
  birth_date: string | null;
}
export interface PersonCreateInput extends PersonFields {
  confirmNotDuplicate: boolean;
  reason: string | null;
}
export interface PersonUpdateInput extends Partial<PersonFields> {
  rowVersion: number;
}
export interface PersonTransitionInput {
  rowVersion: number;
  reason: string;
}
export interface AliasCreateInput {
  alias_type: AliasType;
  value: string;
  valid_from: string;
  valid_to: string | null;
}
export interface PersonMergeInput {
  intoId: string;
  confirm: boolean;
  reason: string | null;
  rowVersion: number | null;
  intoRowVersion: number | null;
}
export interface PersonListQuery {
  includeInactive: boolean;
  pageSize: number;
  after: string | null;
}

const PERSON_FIELDS = {
  first_name: NAME,
  middle_name: OPT_NAME,
  last_name: NAME,
  suffix: SUFFIX,
  mobile: MOBILE,
  birth_date: { type: 'date', nullable: true },
};

export const PERSON_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    ...PERSON_FIELDS,
    first_name: { ...NAME, required: true },
    last_name: { ...NAME, required: true },
    mobile: { ...MOBILE, required: true },
    confirm_not_duplicate: { type: 'bool' },
    reason: { ...REASON, nullable: true },
  },
};
export const PERSON_UPDATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { row_version: ROW_VERSION, ...PERSON_FIELDS },
};
export const PERSON_TRANSITION_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { row_version: ROW_VERSION, reason: { ...REASON, required: true } },
};
export const DUPLICATE_CHECK_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    first_name: { ...NAME, required: true },
    last_name: { ...NAME, required: true },
    mobile: { ...MOBILE, required: true },
    birth_date: { type: 'date', nullable: true },
  },
};
export const PERSON_MERGE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    into_id: { type: 'text', required: true, min: 1, max: 20, pattern: PERSON_ID_PATTERN },
    confirm: { type: 'bool' },
    reason: { ...REASON, nullable: true },
    row_version: { type: 'int', min: 1, nullable: true },
    into_row_version: { type: 'int', min: 1, nullable: true },
  },
};
export const ALIAS_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    alias_type: { type: 'enum', values: [...ALIAS_TYPES], required: true },
    value: { type: 'text', min: 1, max: ALIAS_VALUE_MAX, pattern: LINE, required: true },
    valid_from: { type: 'date', required: true },
    valid_to: { type: 'date', nullable: true },
  },
};
export const ALIAS_END_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { valid_to: { type: 'date', required: true } },
};

/** Text fields of a person body are trimmed before validation (one name rule); other values are left to the kernel. */
function trimmed(body: unknown, keys: readonly string[]): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
  const out: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  for (const k of keys) if (typeof out[k] === 'string') out[k] = (out[k] as string).trim();
  // Inner white space (including no-break space) is collapsed so that JS and SQL compare the same stored name.
  for (const k of NAME_KEYS)
    if (typeof out[k] === 'string') out[k] = (out[k] as string).replace(/\s+/g, ' ');
  // a blank optional text means none
  for (const k of ['middle_name', 'suffix']) if (out[k] === '') out[k] = null;
  return out;
}
const NAME_KEYS = ['first_name', 'middle_name', 'last_name', 'suffix'] as const;
const TRIM_KEYS = ['first_name', 'middle_name', 'last_name', 'suffix', 'mobile', 'reason', 'value'];

/** A blank middle name or suffix means none (null). */
const textOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function mobileOf(raw: unknown, path: string, fields: FieldProblem[]): string {
  const m = normaliseMobile(String(raw));
  if (m === null) {
    fields.push(FORMAT(path));
    return '';
  }
  return m;
}

export function checkPersonCreate(body: unknown): Checked<PersonCreateInput> {
  const r = run(trimmed(body, TRIM_KEYS), PERSON_CREATE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  const fields: FieldProblem[] = [];
  const mobile = mobileOf(v.mobile, 'mobile', fields);
  const confirm = v.confirm_not_duplicate === true;
  const reason = textOrNull(v.reason);
  if (confirm && reason === null) fields.push(REQUIRED('reason'));
  if (fields.length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      first_name: v.first_name as string,
      middle_name: textOrNull(v.middle_name),
      last_name: v.last_name as string,
      suffix: textOrNull(v.suffix),
      mobile,
      birth_date: (v.birth_date as string | null | undefined) ?? null,
      confirmNotDuplicate: confirm,
      reason,
    },
  };
}

export function checkPersonUpdate(body: unknown): Checked<PersonUpdateInput> {
  const r = run(trimmed(body, TRIM_KEYS), PERSON_UPDATE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  const fields: FieldProblem[] = [];
  const out: PersonUpdateInput = { rowVersion: v.row_version as number };
  if ('first_name' in v && v.first_name !== null) out.first_name = v.first_name as string;
  if ('last_name' in v && v.last_name !== null) out.last_name = v.last_name as string;
  if ('middle_name' in v) out.middle_name = textOrNull(v.middle_name);
  if ('suffix' in v) out.suffix = textOrNull(v.suffix);
  if ('birth_date' in v) out.birth_date = (v.birth_date as string | null) ?? null;
  if ('mobile' in v) out.mobile = mobileOf(v.mobile, 'mobile', fields);
  if ('first_name' in v && v.first_name === null) fields.push(FORMAT('first_name'));
  if ('last_name' in v && v.last_name === null) fields.push(FORMAT('last_name'));
  if (fields.length > 0) return { ok: false, fields };
  if (Object.keys(out).length === 1) return { ok: false, fields: [REQUIRED('$')] };
  return { ok: true, value: out };
}

/** Deactivate and reactivate: `row_version` and a written reason (PERM-114, reason required). */
export function checkPersonTransition(body: unknown): Checked<PersonTransitionInput> {
  const r = run(trimmed(body, TRIM_KEYS), PERSON_TRANSITION_SCHEMA);
  if (!r.ok) return r;
  return {
    ok: true,
    value: { rowVersion: r.value.row_version as number, reason: r.value.reason as string },
  };
}

/**
 * Merge (D006: merge only by confirmation). Without `confirm: true` the call is a preview and needs only `into_id`.
 * With `confirm: true` a written reason and both `row_version` values are required (a stale one gives CONFLICT).
 */
export function checkPersonMerge(body: unknown): Checked<PersonMergeInput> {
  const r = run(trimmed(body, TRIM_KEYS), PERSON_MERGE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  const confirm = v.confirm === true;
  const reason = textOrNull(v.reason);
  const rowVersion = (v.row_version as number | null | undefined) ?? null;
  const intoRowVersion = (v.into_row_version as number | null | undefined) ?? null;
  const fields: FieldProblem[] = [];
  if (confirm) {
    if (reason === null) fields.push(REQUIRED('reason'));
    if (rowVersion === null) fields.push(REQUIRED('row_version'));
    if (intoRowVersion === null) fields.push(REQUIRED('into_row_version'));
  }
  if (fields.length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: { intoId: v.into_id as string, confirm, reason, rowVersion, intoRowVersion },
  };
}

export function checkDuplicateQuery(body: unknown): Checked<PersonKey> {
  const r = run(trimmed(body, TRIM_KEYS), DUPLICATE_CHECK_SCHEMA);
  if (!r.ok) return r;
  const fields: FieldProblem[] = [];
  const mobile = mobileOf(r.value.mobile, 'mobile', fields);
  if (fields.length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      first_name: r.value.first_name as string,
      last_name: r.value.last_name as string,
      mobile,
      birth_date: (r.value.birth_date as string | null | undefined) ?? null,
    },
  };
}

export function checkAliasCreate(body: unknown): Checked<AliasCreateInput> {
  const r = run(trimmed(body, TRIM_KEYS), ALIAS_CREATE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  const validFrom = v.valid_from as string;
  const validTo = (v.valid_to as string | null | undefined) ?? null;
  if (validTo !== null && validTo < validFrom)
    return { ok: false, fields: [problem('valid_to', 'RANGE', 'Out of range.')] };
  return {
    ok: true,
    value: {
      alias_type: v.alias_type as AliasType,
      value: aliasKey(v.value as string),
      valid_from: validFrom,
      valid_to: validTo,
    },
  };
}

export function checkAliasEnd(body: unknown): Checked<{ valid_to: string }> {
  const r = run(body, ALIAS_END_SCHEMA);
  if (!r.ok) return r;
  return { ok: true, value: { valid_to: r.value.valid_to as string } };
}

const QUERY_KEYS = ['include_inactive', 'page_size', 'cursor'];

/** Query of the person list (cursor mode, API-CONTRACT section 6.1): active persons unless `include_inactive=true`. */
export function checkPersonListQuery(query: unknown): Checked<PersonListQuery> {
  const q =
    query !== null && typeof query === 'object' && !Array.isArray(query)
      ? (query as Record<string, unknown>)
      : {};
  const fields: FieldProblem[] = [];
  for (const k of Object.keys(q))
    if (!QUERY_KEYS.includes(k))
      fields.push(problem(k.slice(0, 40), 'UNKNOWN_FIELD', 'Unknown field.'));
  let includeInactive = false;
  if (q.include_inactive !== undefined) {
    if (q.include_inactive === 'true') includeInactive = true;
    else if (q.include_inactive !== 'false') fields.push(FORMAT('include_inactive'));
  }
  let pageSize = PERSON_LIST_MAX_PAGE_SIZE;
  if (q.page_size !== undefined) {
    if (typeof q.page_size !== 'string' || !/^[0-9]{1,6}$/.test(q.page_size))
      fields.push(problem('page_size', 'TYPE', 'Wrong type.'));
    else {
      const n = Number(q.page_size);
      if (n < 1 || n > PERSON_LIST_MAX_PAGE_SIZE)
        fields.push(problem('page_size', 'RANGE', 'Out of range.'));
      else pageSize = n;
    }
  }
  let after: string | null = null;
  if (q.cursor !== undefined) {
    if (typeof q.cursor !== 'string') fields.push(problem('cursor', 'TYPE', 'Wrong type.'));
    else if (!PERSON_ID_PATTERN.test(q.cursor)) fields.push(FORMAT('cursor'));
    else after = q.cursor;
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { includeInactive, pageSize, after } };
}
