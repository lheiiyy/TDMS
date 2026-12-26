// FS-37 (plan T1): the pure rules of the TDD team importer: the CSV column contract and the check of one row's text
// values (person, employee and the optional user account). No I/O, no clock, no hashing. A row is checked by the same
// shared rules the owning services use (person, employee and user administration), so a row the importer accepts is
// a row the services accept. Problems are by CSV column and stable code, never a cell value (no personal data).
import type { FieldProblem } from './envelope.js';
import * as emp from './employee-rules.js';
import type { RowError } from './import-rules.js';
import * as per from './person-rules.js';
import {
  CREATABLE_ROLES,
  EMPLOYEE_NO_MAX,
  SHORT_NAME_MAX,
  type CreatableRole,
} from './user-admin-rules.js';

export const KIND = 'tdd_team' as const;

/** The CSV contract (docs/API-CONTRACT.md, import section, kind `tdd_team`). Plan L(b) option A: ids for location and position. */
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
  'user_role',
  'short_name',
] as const;

/** A cell, or null when the column is absent or blank. Values are trimmed, except the HR number (kept exactly as text). */
const cell = (raw: Readonly<Record<string, string>>, col: string, trim = true): string | null => {
  if (!Object.hasOwn(raw, col)) return null;
  const v = trim ? raw[col]!.trim() : raw[col]!;
  return v.trim() === '' ? null : v;
};

export interface TddPerson {
  first_name: string;
  middle_name: string | null;
  last_name: string;
  suffix: string | null;
  mobile: string;
  birth_date: string | null;
}
export interface TddEmployee {
  hr_employee_no: string;
  location_id: string;
  position_id: string;
  employment_type: string | null;
  agency_name: string | null;
  date_hired: string | null;
}
export interface TddUser {
  role_code: CreatableRole;
  short_name: string;
}
export interface TddRowCheck {
  /** The trimmed `legacy_ref` cell, or null when blank. */
  legacyRef: string | null;
  /** Problems by CSV column, one per column, in a stable order. Never cell values. */
  errors: RowError[];
  person: TddPerson | null;
  employee: TddEmployee | null;
  /** Null when `user_role` is blank (no account is created). */
  user: TddUser | null;
}

/** Maps a service field path to the CSV column the person must fix. */
const COLUMN: Readonly<Record<string, string>> = {
  location_id: 'location_ref',
  position_id: 'position_ref',
};
const toErrors = (fields: readonly FieldProblem[]): RowError[] =>
  fields.map((f) => ({ field: COLUMN[f.path] ?? f.path.slice(0, 60), code: f.code }));

const CONTROL = /[\u0000-\u001f\u007f]/;
const PLACEHOLDER_PERSON = 'PER-000001';

export function checkTddRow(raw: Readonly<Record<string, string>>): TddRowCheck {
  const legacyRef = cell(raw, 'legacy_ref');
  const found: RowError[] = [];
  const out: TddRowCheck = { legacyRef, errors: found, person: null, employee: null, user: null };

  const personBody = {
    first_name: cell(raw, 'first_name') ?? undefined,
    middle_name: cell(raw, 'middle_name'),
    last_name: cell(raw, 'last_name') ?? undefined,
    suffix: cell(raw, 'suffix'),
    mobile: cell(raw, 'mobile') ?? undefined,
    birth_date: cell(raw, 'birth_date'),
  };
  const p = per.checkPersonCreate(personBody);
  if (!p.ok) found.push(...toErrors(p.fields));

  // The HR number is text and is never trimmed or reformatted: "9E-26" and a 12-digit number round-trip exactly.
  const hr = cell(raw, 'hr_employee_no', false);
  const empBody = {
    person_id: PLACEHOLDER_PERSON,
    hr_employee_no: hr ?? undefined,
    location_id: cell(raw, 'location_ref') ?? undefined,
    position_id: cell(raw, 'position_ref') ?? undefined,
    employment_type: cell(raw, 'employment_type'),
    agency_name: cell(raw, 'agency_name'),
    date_hired: cell(raw, 'date_hired'),
    legacy_ref: legacyRef,
  };
  const e = emp.checkEmployeeCreate(empBody);
  if (!e.ok) found.push(...toErrors(e.fields));

  const role = cell(raw, 'user_role');
  const shortName = cell(raw, 'short_name');
  let user: TddUser | null = null;
  if (role === null) {
    if (shortName !== null) found.push({ field: 'user_role', code: 'REQUIRED' });
  } else if (!(CREATABLE_ROLES as readonly string[]).includes(role)) {
    found.push({ field: 'user_role', code: 'VALUE' });
  } else if (hr !== null && (!/^[0-9]+$/.test(hr) || hr.length > EMPLOYEE_NO_MAX)) {
    // The sign-in handle is digits only (FS-14, PLAN section 15 item 20(b)): the person and the employee can be
    // created, the account cannot, so the row is refused on `user_role` with a code that says why.
    found.push({ field: 'user_role', code: 'HR_NUMBER_NOT_DIGITS' });
  } else if (shortName === null) {
    found.push({ field: 'short_name', code: 'REQUIRED' });
  } else if (shortName.length > SHORT_NAME_MAX) {
    found.push({ field: 'short_name', code: 'LENGTH' });
  } else if (CONTROL.test(shortName)) {
    found.push({ field: 'short_name', code: 'FORMAT' });
  } else user = { role_code: role as CreatableRole, short_name: shortName };

  // One problem per column (the first found), in a stable order.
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
    out.user = user;
  }
  return out;
}

/** The natural keys of a row inside one file (two rows must not share an HR number or a user short name). Pure. */
export function fileKeys(raw: Readonly<Record<string, string>>): { field: string; key: string }[] {
  const keys: { field: string; key: string }[] = [];
  const hr = cell(raw, 'hr_employee_no', false);
  if (hr !== null) keys.push({ field: 'hr_employee_no', key: `tdd:hr:${hr}` });
  // Two rows of one file that would make the same person (D006 key: names and mobile) are flagged, not merged.
  const first = cell(raw, 'first_name');
  const last = cell(raw, 'last_name');
  const mobile = cell(raw, 'mobile');
  const m = mobile === null ? null : per.normaliseMobile(mobile);
  if (first !== null && last !== null && m !== null)
    keys.push({
      field: 'mobile',
      key: `tdd:person:${per.normaliseName(first)}|${per.normaliseName(last)}|${m}`,
    });
  const role = cell(raw, 'user_role');
  const short = cell(raw, 'short_name');
  if (role !== null && short !== null)
    keys.push({ field: 'short_name', key: `tdd:short:${short.toLowerCase()}` });
  return keys;
}
