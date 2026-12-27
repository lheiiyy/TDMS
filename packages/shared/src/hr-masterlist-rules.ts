// FS-38 (plan T1): the pure rules of the HR masterlist importer (kind `hr_employee`): the CSV column contract, the
// check of one row's text values (person and employee; never a user account), the match decision (HR number first,
// then name and store, D006) and the reconciliation counts. No I/O, no clock, no hashing. A row is checked by the
// same shared rules the owning services use, so a row the importer accepts is a row the services accept. Problems
// are by CSV column and stable code, never a cell value (no personal data).
import type { FieldProblem } from './envelope.js';
import * as emp from './employee-rules.js';
import type { RowError } from './import-rules.js';
import * as per from './person-rules.js';

export const KIND = 'hr_employee' as const;

/** The code of the note kept on a row that the commit recorded without a write (the HR number was already held by the same person). */
export const MATCHED_NOTE = 'MATCHED';

/** The CSV contract (docs/API-CONTRACT.md, import section, kind `hr_employee`). Plan L(b) option A: ids for location and position. */
export const REQUIRED_COLUMNS = [
  'legacy_ref',
  'first_name',
  'last_name',
  'mobile',
  'hr_employee_no',
  'location_ref',
  'position_ref',
] as const;
export const OPTIONAL_COLUMNS = [
  'middle_name',
  'suffix',
  'birth_date',
  'employment_type',
  'agency_name',
  'date_hired',
] as const;
/** This importer never makes a sign-in account: a file with one of these columns is refused at upload. */
export const REFUSED_COLUMNS = [
  'user_role',
  'short_name',
  'password',
  'temporary_password',
] as const;

/** A cell, or null when the column is absent or blank. Values are trimmed, except the HR number (kept exactly as text). */
const cell = (raw: Readonly<Record<string, string>>, col: string, trim = true): string | null => {
  if (!Object.hasOwn(raw, col)) return null;
  const v = trim ? raw[col]!.trim() : raw[col]!;
  return v.trim() === '' ? null : v;
};

export interface HrPerson {
  first_name: string;
  middle_name: string | null;
  last_name: string;
  suffix: string | null;
  mobile: string;
  birth_date: string | null;
}
export interface HrEmployee {
  hr_employee_no: string;
  location_id: string;
  position_id: string;
  employment_type: string | null;
  agency_name: string | null;
  date_hired: string | null;
}
export interface HrRowCheck {
  /** The trimmed `legacy_ref` cell, or null when blank. */
  legacyRef: string | null;
  /** Problems by CSV column, one per column, in a stable order. Never cell values. */
  errors: RowError[];
  person: HrPerson | null;
  employee: HrEmployee | null;
}

const COLUMN: Readonly<Record<string, string>> = {
  location_id: 'location_ref',
  position_id: 'position_ref',
};
const toErrors = (fields: readonly FieldProblem[]): RowError[] =>
  fields.map((f) => ({ field: COLUMN[f.path] ?? f.path.slice(0, 60), code: f.code }));

const PLACEHOLDER_PERSON = 'PER-000001';

export function checkHrRow(raw: Readonly<Record<string, string>>): HrRowCheck {
  const legacyRef = cell(raw, 'legacy_ref');
  const found: RowError[] = [];
  const out: HrRowCheck = { legacyRef, errors: found, person: null, employee: null };

  const p = per.checkPersonCreate({
    first_name: cell(raw, 'first_name') ?? undefined,
    middle_name: cell(raw, 'middle_name'),
    last_name: cell(raw, 'last_name') ?? undefined,
    suffix: cell(raw, 'suffix'),
    mobile: cell(raw, 'mobile') ?? undefined,
    birth_date: cell(raw, 'birth_date'),
  });
  if (!p.ok) found.push(...toErrors(p.fields));

  // The HR number is text and is never trimmed or reformatted: "9E-26" and a 12-digit number round-trip exactly.
  const hr = cell(raw, 'hr_employee_no', false);
  const e = emp.checkEmployeeCreate({
    person_id: PLACEHOLDER_PERSON,
    hr_employee_no: hr ?? undefined,
    location_id: cell(raw, 'location_ref') ?? undefined,
    position_id: cell(raw, 'position_ref') ?? undefined,
    employment_type: cell(raw, 'employment_type'),
    agency_name: cell(raw, 'agency_name'),
    date_hired: cell(raw, 'date_hired'),
    legacy_ref: legacyRef,
  });
  if (!e.ok) found.push(...toErrors(e.fields));

  const seen = new Set<string>();
  out.errors = found.filter((x) => {
    if (seen.has(x.field)) return false;
    seen.add(x.field);
    return true;
  });
  if (out.errors.length === 0 && p.ok && e.ok) {
    out.person = {
      first_name: p.value.first_name,
      middle_name: p.value.middle_name,
      last_name: p.value.last_name,
      suffix: p.value.suffix,
      mobile: p.value.mobile,
      birth_date: p.value.birth_date,
    };
    out.employee = {
      hr_employee_no: e.value.hr_employee_no,
      location_id: e.value.location_id,
      position_id: e.value.position_id,
      employment_type: e.value.employment_type,
      agency_name: e.value.agency_name,
      date_hired: e.value.date_hired,
    };
  }
  return out;
}

/**
 * Natural keys inside one file. Two rows must not share an HR number (`DUPLICATE`). Two rows that would make the same
 * person (name and mobile, the D006 key) or the same name at the same store (D006 second key) are ambiguous, and
 * the later one is listed for review (`POSSIBLE_DUPLICATE`), as the same pair is against the database. Pure.
 */
export function fileKeys(
  raw: Readonly<Record<string, string>>,
): { field: string; key: string; code?: string }[] {
  const keys: { field: string; key: string; code?: string }[] = [];
  const hr = cell(raw, 'hr_employee_no', false);
  if (hr !== null) keys.push({ field: 'hr_employee_no', key: `hr:hr:${hr}` });
  const first = cell(raw, 'first_name');
  const last = cell(raw, 'last_name');
  if (first === null || last === null) return keys;
  const name = `${per.normaliseName(first)}|${per.normaliseName(last)}`;
  const mobile = cell(raw, 'mobile');
  const m = mobile === null ? null : per.normaliseMobile(mobile);
  if (m !== null)
    keys.push({ field: 'mobile', key: `hr:person:${name}|${m}`, code: 'POSSIBLE_DUPLICATE' });
  const store = cell(raw, 'location_ref');
  if (store !== null)
    keys.push({
      field: 'location_ref',
      key: `hr:store:${name}|${store}`,
      code: 'POSSIBLE_DUPLICATE',
    });
  return keys;
}

// ------------------------------------------------------------------------------------------------ match

export interface NamePair {
  first_name: string;
  last_name: string;
}
export interface MatchFacts {
  /** The active employee that holds the row's HR number (with the person's name), or null. */
  holder: ({ person_id: string } & NamePair) | null;
  /** How many active persons the D006 check (name and mobile) finds. */
  mobileMatches: number;
  /** How many active employees with an open assignment at the row's location have the same name. */
  storeMatches: number;
}
export type MatchDecision =
  /** The HR number is held by a person with the same name: recorded, nothing written. */
  | { outcome: 'matched'; personId: string }
  /** The HR number is held by a person with another name: not written, listed for review. */
  | { outcome: 'review'; error: RowError }
  /** No HR number match, but a possible duplicate by name and mobile, or name and store (D006): listed for review. */
  | { outcome: 'review'; error: RowError }
  | { outcome: 'create' };

/** True when two names are the same after `normaliseName` (first and last name; middle name and suffix are ignored). */
export const sameName = (a: NamePair, b: NamePair): boolean =>
  per.normaliseName(a.first_name) === per.normaliseName(b.first_name) &&
  per.normaliseName(a.last_name) === per.normaliseName(b.last_name);

/**
 * Plan L(d) option A. Order: (1) HR number, (2) name and mobile (the D006 check), (3) name and store, else create.
 * An existing record is never updated and never merged; an ambiguous row is never written.
 */
export function decideMatch(row: NamePair, f: MatchFacts): MatchDecision {
  if (f.holder !== null) {
    if (sameName(row, f.holder)) return { outcome: 'matched', personId: f.holder.person_id };
    return { outcome: 'review', error: { field: 'hr_employee_no', code: 'DUPLICATE' } };
  }
  if (f.mobileMatches > 0)
    return { outcome: 'review', error: { field: 'mobile', code: 'POSSIBLE_DUPLICATE' } };
  if (f.storeMatches > 0)
    return { outcome: 'review', error: { field: 'location_ref', code: 'POSSIBLE_DUPLICATE' } };
  return { outcome: 'create' };
}

/** Error codes that put a rejected row on the review list (an ambiguous match), as opposed to a plain rejection. */
export const isReviewError = (e: RowError): boolean =>
  e.code === 'POSSIBLE_DUPLICATE' || (e.code === 'DUPLICATE' && e.field === 'hr_employee_no');

// ------------------------------------------------------------------------------------------ reconciliation

export interface Reconciliation {
  source_rows: number;
  /** Would be (or were) created. */
  created: number;
  /** An HR number match with the same name: recorded without a write. */
  matched: number;
  /** The row's `legacy_ref` already made a record: unchanged. */
  unchanged: number;
  /** Ambiguous matches listed for a person to decide; nothing was written. */
  review: number;
  /** Invalid for another reason. */
  rejected: number;
  skipped: number;
  /** Rows not validated yet (zero once the batch was validated). */
  pending: number;
  /** The SHA-256 of the uploaded copy, or null before a file exists. */
  source_sha256: string | null;
  /** True when the counts add up to `source_rows`. */
  reconciled: boolean;
}

export function reconcile(i: {
  sourceRows: number;
  created: number;
  matched: number;
  unchanged: number;
  review: number;
  rejected: number;
  skipped: number;
  pending: number;
  sha256: string | null;
}): Reconciliation {
  const sum = i.created + i.matched + i.unchanged + i.review + i.rejected + i.skipped + i.pending;
  return {
    source_rows: i.sourceRows,
    created: i.created,
    matched: i.matched,
    unchanged: i.unchanged,
    review: i.review,
    rejected: i.rejected,
    skipped: i.skipped,
    pending: i.pending,
    source_sha256: i.sha256,
    reconciled: sum === i.sourceRows,
  };
}
