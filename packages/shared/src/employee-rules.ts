// Employee rules (FS-35 T2; DATA-MODEL ENT-022 employees and ENT-023 employee_assignments; plan L2). Pure: no I/O, no clock.
// Input schemas run on the validation kernel (validate.ts), so field problems carry the API-CONTRACT field codes and
// fixed messages that never echo a submitted value (no personal data in error text).
import type { FieldProblem } from './envelope.js';
import { run, type ObjectSchema } from './validate.js';

export const EMPLOYEE_ID_PATTERN = /^EMP-[0-9]{6}$/;
export const ASSIGNMENT_ID_PATTERN = /^ASG-[0-9]{6}$/;
export const PERSON_REF_PATTERN = /^PER-[0-9]{6}$/;
export const LOCATION_REF_PATTERN = /^LOC-[0-9]{4}$/;
export const POSITION_REF_PATTERN = /^POS-[0-9]{4}$/;
export const HR_NUMBER_MAX = 20;
export const EMPLOYMENT_TYPE_MAX = 40;
export const AGENCY_NAME_MAX = 80;
export const EMPLOYEE_LIST_MAX_PAGE_SIZE = 50;
export const REASON_MAX = 500;
export const EMPLOYEE_STATUSES = ['active', 'deactivated'] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

/** Not blank and no control characters (one line of text). */
const LINE = /^(?=.*\S)[^\u0000-\u001f\u007f-\u009f]+$/;
/** The HR number is text (plan L2): no white space and no control characters, any other character, compared exactly. */
const HR_NUMBER = /^[^\s\u0000-\u001f\u007f-\u009f]+$/;
const ROW_VERSION = { type: 'int', required: true, min: 1 };
const REASON = { type: 'text', min: 1, max: REASON_MAX, pattern: LINE };
const HR = { type: 'text', min: 1, max: HR_NUMBER_MAX, pattern: HR_NUMBER };

export type Checked<T> = { ok: true; value: T } | { ok: false; fields: FieldProblem[] };

const problem = (path: string, code: string, message: string): FieldProblem => ({
  path,
  code,
  message,
});
const REQUIRED = (path: string): FieldProblem => problem(path, 'REQUIRED', 'Required.');

// ---------- HR number ----------

/** True when the value is a storable HR number: 1 to 20 characters, no white space, no control characters. */
export function isHrNumber(value: unknown): value is string {
  return typeof value === 'string' && value.length <= HR_NUMBER_MAX && HR_NUMBER.test(value);
}

// ---------- dates ----------

/** The calendar day before a yyyy-mm-dd date (pure date arithmetic, no clock). */
export function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// ---------- assignment windows ----------

export interface AssignmentWindow {
  effective_from: string;
  effective_to: string | null;
}

export type AssignmentRefusal = 'FUTURE' | 'NOT_AFTER_LATEST';

/**
 * A new assignment starts on `from` (never after `today`) and must start after every earlier assignment began and
 * after every closed one ended, so windows never overlap. The one open assignment (if any) is closed the day before
 * by the service. Returns the reason or null.
 */
export function assignmentRefusal(
  existing: readonly AssignmentWindow[],
  from: string,
  today: string,
): AssignmentRefusal | null {
  if (from > today) return 'FUTURE';
  for (const a of existing) {
    if (from <= a.effective_from) return 'NOT_AFTER_LATEST';
    if (a.effective_to !== null && from <= a.effective_to) return 'NOT_AFTER_LATEST';
  }
  return null;
}

/** An assignment can be end-dated once: only while it is open, not before it starts, and not after `today`. */
export function canEndDate(a: AssignmentWindow, to: string, today: string): boolean {
  return a.effective_to === null && to >= a.effective_from && to <= today;
}

// ---------- status eligibility ----------

/** Deactivate needs an active employee; reactivate needs a deactivated one. The same status again is no change. */
export function canTransition(from: EmployeeStatus, to: EmployeeStatus): boolean {
  return from !== to;
}

// ---------- input checks ----------

export interface EmployeeCreateInput {
  person_id: string;
  hr_employee_no: string;
  location_id: string;
  position_id: string;
  employment_type: string | null;
  agency_name: string | null;
  date_hired: string | null;
  regularization_date: string | null;
  date_separated: string | null;
  legacy_ref: string | null;
}
export interface EmployeeUpdateInput {
  rowVersion: number;
  hr_employee_no?: string;
  employment_type?: string | null;
  agency_name?: string | null;
  date_hired?: string | null;
  regularization_date?: string | null;
  date_separated?: string | null;
  legacy_ref?: string | null;
}
export interface EmployeeTransitionInput {
  rowVersion: number;
  reason: string;
}
export interface AssignmentCreateInput {
  location_id: string;
  position_id: string;
  effective_from: string;
  reason: string | null;
}
export interface AssignmentEndInput {
  effective_to: string;
}
export interface EmployeeListQuery {
  includeInactive: boolean;
  pageSize: number;
  after: string | null;
}

const OPT_TYPE = { type: 'text', nullable: true, min: 1, max: EMPLOYMENT_TYPE_MAX, pattern: LINE };
const OPT_AGENCY = { type: 'text', nullable: true, min: 1, max: AGENCY_NAME_MAX, pattern: LINE };
const OPT_LEGACY = { type: 'text', nullable: true, min: 1, max: 80, pattern: LINE };
const OPT_DATE = { type: 'date', nullable: true };
const REF = (pattern: RegExp, max: number) => ({ type: 'text', min: 1, max, pattern });

const OPTIONAL_FIELDS = {
  employment_type: OPT_TYPE,
  agency_name: OPT_AGENCY,
  date_hired: OPT_DATE,
  regularization_date: OPT_DATE,
  date_separated: OPT_DATE,
  legacy_ref: OPT_LEGACY,
};

export const EMPLOYEE_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    person_id: { ...REF(PERSON_REF_PATTERN, 20), required: true },
    hr_employee_no: { ...HR, required: true },
    location_id: { ...REF(LOCATION_REF_PATTERN, 20), required: true },
    position_id: { ...REF(POSITION_REF_PATTERN, 20), required: true },
    ...OPTIONAL_FIELDS,
  },
};
export const EMPLOYEE_UPDATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { row_version: ROW_VERSION, hr_employee_no: HR, ...OPTIONAL_FIELDS },
};
export const EMPLOYEE_TRANSITION_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { row_version: ROW_VERSION, reason: { ...REASON, required: true } },
};
export const ASSIGNMENT_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    location_id: { ...REF(LOCATION_REF_PATTERN, 20), required: true },
    position_id: { ...REF(POSITION_REF_PATTERN, 20), required: true },
    effective_from: { type: 'date', required: true },
    reason: { ...REASON, nullable: true },
  },
};
export const ASSIGNMENT_END_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { effective_to: { type: 'date', required: true } },
};

const TRIM_KEYS = ['employment_type', 'agency_name', 'legacy_ref', 'reason'];
const BLANK_NULL_KEYS = ['employment_type', 'agency_name', 'legacy_ref', 'reason'];

/** Free text fields are trimmed; a blank optional text means none. The HR number is never trimmed (exact round trip). */
function trimmed(body: unknown): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
  const out: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  for (const k of TRIM_KEYS) if (typeof out[k] === 'string') out[k] = (out[k] as string).trim();
  for (const k of BLANK_NULL_KEYS) if (out[k] === '') out[k] = null;
  return out;
}

const orNull = <T>(v: T | null | undefined): T | null => v ?? null;

function datesInOrder(v: Record<string, unknown>, fields: FieldProblem[]): void {
  fields.push(
    ...dateOrderProblems(
      v.date_hired as string | null | undefined,
      v.regularization_date as string | null | undefined,
      v.date_separated as string | null | undefined,
    ),
  );
}

/** Field problems when the regularization or separation date is before the hire date (a null or missing date is skipped). */
export function dateOrderProblems(
  hired: string | null | undefined,
  reg: string | null | undefined,
  sep: string | null | undefined,
): FieldProblem[] {
  const out: FieldProblem[] = [];
  if (hired && reg && reg < hired)
    out.push(problem('regularization_date', 'RANGE', 'Out of range.'));
  if (hired && sep && sep < hired) out.push(problem('date_separated', 'RANGE', 'Out of range.'));
  return out;
}

export function checkEmployeeCreate(body: unknown): Checked<EmployeeCreateInput> {
  const r = run(trimmed(body), EMPLOYEE_CREATE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  const fields: FieldProblem[] = [];
  datesInOrder(v, fields);
  if (fields.length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      person_id: v.person_id as string,
      hr_employee_no: v.hr_employee_no as string,
      location_id: v.location_id as string,
      position_id: v.position_id as string,
      employment_type: orNull(v.employment_type as string | null | undefined),
      agency_name: orNull(v.agency_name as string | null | undefined),
      date_hired: orNull(v.date_hired as string | null | undefined),
      regularization_date: orNull(v.regularization_date as string | null | undefined),
      date_separated: orNull(v.date_separated as string | null | undefined),
      legacy_ref: orNull(v.legacy_ref as string | null | undefined),
    },
  };
}

/** Edit: location and position change only through an assignment, so they are not accepted here. */
export function checkEmployeeUpdate(body: unknown): Checked<EmployeeUpdateInput> {
  const r = run(trimmed(body), EMPLOYEE_UPDATE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  const fields: FieldProblem[] = [];
  const out: EmployeeUpdateInput = { rowVersion: v.row_version as number };
  if ('hr_employee_no' in v) {
    if (v.hr_employee_no === null)
      fields.push(problem('hr_employee_no', 'FORMAT', 'Invalid format.'));
    else out.hr_employee_no = v.hr_employee_no as string;
  }
  for (const k of [
    'employment_type',
    'agency_name',
    'date_hired',
    'regularization_date',
    'date_separated',
    'legacy_ref',
  ] as const)
    if (k in v) (out as unknown as Record<string, unknown>)[k] = orNull(v[k] as string | null);
  datesInOrder(v, fields);
  if (fields.length > 0) return { ok: false, fields };
  if (Object.keys(out).length === 1) return { ok: false, fields: [REQUIRED('$')] };
  return { ok: true, value: out };
}

/** Deactivate and reactivate: `row_version` and a written reason (PERM-114, reason required). */
export function checkEmployeeTransition(body: unknown): Checked<EmployeeTransitionInput> {
  const r = run(trimmed(body), EMPLOYEE_TRANSITION_SCHEMA);
  if (!r.ok) return r;
  return {
    ok: true,
    value: { rowVersion: r.value.row_version as number, reason: r.value.reason as string },
  };
}

export function checkAssignmentCreate(body: unknown): Checked<AssignmentCreateInput> {
  const r = run(trimmed(body), ASSIGNMENT_CREATE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  return {
    ok: true,
    value: {
      location_id: v.location_id as string,
      position_id: v.position_id as string,
      effective_from: v.effective_from as string,
      reason: orNull(v.reason as string | null | undefined),
    },
  };
}

export function checkAssignmentEnd(body: unknown): Checked<AssignmentEndInput> {
  const r = run(body, ASSIGNMENT_END_SCHEMA);
  if (!r.ok) return r;
  return { ok: true, value: { effective_to: r.value.effective_to as string } };
}

const QUERY_KEYS = ['include_inactive', 'page_size', 'cursor'];

/** Query of the employee list (cursor mode, API-CONTRACT section 6.1): active employees unless `include_inactive=true`. */
export function checkEmployeeListQuery(query: unknown): Checked<EmployeeListQuery> {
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
    else if (q.include_inactive !== 'false')
      fields.push(problem('include_inactive', 'FORMAT', 'Invalid format.'));
  }
  let pageSize = EMPLOYEE_LIST_MAX_PAGE_SIZE;
  if (q.page_size !== undefined) {
    if (typeof q.page_size !== 'string' || !/^[0-9]{1,6}$/.test(q.page_size))
      fields.push(problem('page_size', 'TYPE', 'Wrong type.'));
    else {
      const n = Number(q.page_size);
      if (n < 1 || n > EMPLOYEE_LIST_MAX_PAGE_SIZE)
        fields.push(problem('page_size', 'RANGE', 'Out of range.'));
      else pageSize = n;
    }
  }
  let after: string | null = null;
  if (q.cursor !== undefined) {
    if (typeof q.cursor !== 'string') fields.push(problem('cursor', 'TYPE', 'Wrong type.'));
    else if (!EMPLOYEE_ID_PATTERN.test(q.cursor))
      fields.push(problem('cursor', 'FORMAT', 'Invalid format.'));
    else after = q.cursor;
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { includeInactive, pageSize, after } };
}
