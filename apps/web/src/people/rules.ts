// FS-39 PR 1: pure helpers of the employee list (no I/O). The search and the filters work on the
// pages already loaded (plan L(e) A); the name comes from the person (plan L(g) A).
import type { ApiError } from '../auth/client';
import type { ApprovalItem, EmployeeRow, MatchRow, NamedRow, PersonRow } from './client';

export type StatusFilter = 'all' | 'active' | 'deactivated';

export interface ListFilters {
  readonly search: string;
  readonly status: StatusFilter;
  readonly locationId: string;
}

export const NO_FILTERS: ListFilters = { search: '', status: 'all', locationId: '' };

export function fullName(person: PersonRow | undefined): string | undefined {
  if (person === undefined) return undefined;
  const parts = [person.first_name, person.middle_name, person.last_name, person.suffix];
  return parts.filter((part): part is string => part !== null && part.trim() !== '').join(' ');
}

export function indexById<T extends { readonly id: string }>(rows: readonly T[]): Map<string, T> {
  return new Map(rows.map((row) => [row.id, row]));
}

/** The employees that match the search (name or HR number), the status and the location. */
export function filterEmployees(
  employees: readonly EmployeeRow[],
  persons: ReadonlyMap<string, PersonRow>,
  filters: ListFilters,
): EmployeeRow[] {
  const needle = filters.search.trim().toLowerCase();
  return employees.filter((employee) => {
    if (filters.status !== 'all' && employee.status !== filters.status) return false;
    if (filters.locationId !== '' && employee.location_id !== filters.locationId) return false;
    if (needle === '') return true;
    const name = fullName(persons.get(employee.person_id))?.toLowerCase() ?? '';
    return name.includes(needle) || employee.hr_employee_no.toLowerCase().includes(needle);
  });
}

export function nameOf(rows: ReadonlyMap<string, NamedRow>, id: string): string {
  return rows.get(id)?.name ?? id;
}

/** A value hidden until the viewer taps "Show": a convenience, not a control (plan L(c)). */
export function maskValue(value: string | null): string {
  if (value === null || value === '') return 'Not recorded';
  return '•'.repeat(Math.min(value.length, 10));
}

/**
 * True while a loaded employee has no person yet and more persons can be loaded. The two lists
 * page independently, so names are joined by loading persons until nothing is missing.
 */
export function needsMorePersons(
  employees: readonly EmployeeRow[],
  persons: ReadonlyMap<string, PersonRow>,
  personsNextCursor: string | undefined,
): boolean {
  return personsNextCursor !== undefined && employees.some((row) => !persons.has(row.person_id));
}

// ---------- FS-39 PR 2: forms, match prompt, merge and deactivation (pure, no I/O) ----------
export const REASON_MAX = 500;
/** The existing PERM ids behind the write actions (no new id; the API still decides). */
export const WRITE_PERM = {
  person: 'PERM-110',
  merge: 'PERM-114',
  deactivation: 'PERM-115',
  approvals: 'PERM-100',
} as const;

export interface PersonFormValues {
  readonly first_name: string;
  readonly middle_name: string;
  readonly last_name: string;
  readonly suffix: string;
  readonly mobile: string;
  readonly birth_date: string;
}
export const EMPTY_PERSON_FORM: PersonFormValues = {
  first_name: '',
  middle_name: '',
  last_name: '',
  suffix: '',
  mobile: '',
  birth_date: '',
};
export type FormProblems = Partial<Record<keyof PersonFormValues | 'reason', string>>;

const FIELD_LABEL: Record<keyof PersonFormValues, string> = {
  first_name: 'First name',
  middle_name: 'Middle name',
  last_name: 'Last name',
  suffix: 'Suffix',
  mobile: 'Mobile',
  birth_date: 'Birth date',
};
export const fieldLabel = (key: keyof PersonFormValues): string => FIELD_LABEL[key];

export function formFromPerson(p: {
  first_name: string;
  middle_name: string | null;
  last_name: string;
  suffix: string | null;
  mobile: string;
  birth_date: string | null;
}): PersonFormValues {
  return {
    first_name: p.first_name,
    middle_name: p.middle_name ?? '',
    last_name: p.last_name,
    suffix: p.suffix ?? '',
    mobile: p.mobile,
    birth_date: p.birth_date ?? '',
  };
}

/** The required fields the form can check before it calls the API (the API checks the rest). */
export function checkPersonForm(values: PersonFormValues): FormProblems {
  const problems: FormProblems = {};
  if (values.first_name.trim() === '') problems.first_name = 'Enter the first name.';
  if (values.last_name.trim() === '') problems.last_name = 'Enter the last name.';
  if (values.mobile.trim() === '') problems.mobile = 'Enter the mobile number.';
  return problems;
}

const blankToNull = (v: string): string | null => (v.trim() === '' ? null : v.trim());

/** The create body; the duplicate override is added only with a reason. */
export function createBody(values: PersonFormValues, override?: string): Record<string, unknown> {
  const body: Record<string, unknown> = {
    first_name: values.first_name.trim(),
    middle_name: blankToNull(values.middle_name),
    last_name: values.last_name.trim(),
    suffix: blankToNull(values.suffix),
    mobile: values.mobile.trim(),
    birth_date: blankToNull(values.birth_date),
  };
  if (override !== undefined) {
    body.confirm_not_duplicate = true;
    body.reason = override.trim();
  }
  return body;
}

/** Only the fields that changed, with the row version the person was read at. */
export function updateBody(
  before: PersonFormValues,
  after: PersonFormValues,
  rowVersion: number,
): Record<string, unknown> {
  const body: Record<string, unknown> = { row_version: rowVersion };
  for (const key of Object.keys(before) as (keyof PersonFormValues)[]) {
    if (before[key] === after[key]) continue;
    body[key] =
      key === 'first_name' || key === 'last_name' || key === 'mobile'
        ? after[key].trim()
        : blankToNull(after[key]);
  }
  return body;
}
export const hasChanges = (body: Record<string, unknown>): boolean => Object.keys(body).length > 1;

/** The duplicate-check body: the key fields only. */
export function duplicateBody(values: PersonFormValues): Record<string, unknown> {
  return {
    first_name: values.first_name.trim(),
    last_name: values.last_name.trim(),
    mobile: values.mobile.trim(),
    birth_date: blankToNull(values.birth_date),
  };
}

/** A reason for an override, a merge or a deactivation: 1 to 500 characters after trimming. */
export function checkReason(text: string): string | undefined {
  const t = text.trim();
  if (t === '') return 'Enter a reason.';
  if (t.length > REASON_MAX) return `The reason must be at most ${String(REASON_MAX)} characters.`;
  return undefined;
}

/** Field messages from a VALIDATION error, by form field. Only the API's code is used, never a value. */
export function problemsFromApi(error: ApiError): FormProblems {
  const out: FormProblems = {};
  for (const f of error.fields ?? []) {
    const key = f.path as keyof PersonFormValues | 'reason';
    if (key in FIELD_LABEL || key === 'reason') {
      const label = key === 'reason' ? 'The reason' : FIELD_LABEL[key];
      out[key] =
        f.code === 'REQUIRED' ? `${label} is required.` : `Check the ${label.toLowerCase()}.`;
    }
  }
  return out;
}

export function matchName(m: MatchRow): string {
  return [m.first_name, m.middle_name, m.last_name, m.suffix]
    .filter((p): p is string => p !== null && p.trim() !== '')
    .join(' ');
}

export type PeopleFailure = 'create-conflict' | 'text';

/** A VALIDATION on something no form field shows (a chosen record, a reason) is named here instead. */
function validationText(error: ApiError): string {
  const paths = (error.fields ?? []).map((f) => f.path);
  if (paths.includes('subject_id'))
    return 'This record cannot be deactivated. Check the ID, and that the record is still active.';
  if (paths.includes('id'))
    return 'These persons cannot be merged. One of the two records is no longer active; reload and check.';
  if (paths.includes('reason')) return 'Check the reason and try again.';
  if (paths.includes('remark')) return 'Check the remark and try again.';
  return 'Check the highlighted entries and try again.';
}

/** One plain text for a failed write; the API's own message is never shown (it may name a value). */
export function writeFailureText(error: ApiError): string {
  switch (error.code) {
    case 'CONFLICT':
      return 'This record changed or the request was already made. Reload and check it.';
    case 'FORBIDDEN':
      return 'You are not allowed to do this. Ask a System Admin if you think you should be.';
    case 'NOT_FOUND':
      return 'This record no longer exists. Go back and reload the list.';
    case 'BLOCKED_BY_RULE':
      return 'This is not allowed by a rule (for example a request on your own record).';
    case 'VALIDATION':
      return validationText(error);
    case 'NETWORK':
    case 'TIMEOUT':
    case 'BAD_RESPONSE':
      return 'The server could not be reached. Try again in a moment.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** The merge body: a preview needs only the survivor; the confirm adds the reason and both versions. */
export function mergeBody(
  intoId: string,
  confirm?: { reason: string; rowVersion: number; intoRowVersion: number },
): Record<string, unknown> {
  if (confirm === undefined) return { into_id: intoId.trim() };
  return {
    into_id: intoId.trim(),
    confirm: true,
    reason: confirm.reason.trim(),
    row_version: confirm.rowVersion,
    into_row_version: confirm.intoRowVersion,
  };
}
export const PERSON_ID = /^PER-[0-9]{6}$/;
export const USER_ID = /^USR-[0-9]{4}$/;

export type SubjectType = 'employee' | 'user';

/** The request body and its local check: the id pattern of the type and a reason. */
export function checkDeactivation(
  type: SubjectType,
  subjectId: string,
  reason: string,
):
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; problems: FormProblems & { subject?: string } } {
  const problems: FormProblems & { subject?: string } = {};
  const id = subjectId.trim();
  // An employee ID comes from the open record; a user ID is typed, so its pattern is checked here.
  if (type === 'user' ? !USER_ID.test(id) : id === '')
    problems.subject =
      type === 'user' ? 'Enter a user ID such as USR-0001.' : 'Choose an employee.';
  const reasonProblem = checkReason(reason);
  if (reasonProblem !== undefined) problems.reason = reasonProblem;
  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return {
    ok: true,
    body: { subject_type: type, subject_id: id, reason: reason.trim() },
  };
}

/** The Admin may decide a pending deactivation that someone else raised: never one's own (AR-15). */
export function canDecide(item: ApprovalItem, meUserId: string | undefined): boolean {
  return (
    item.kind === 'EMPLOYEE_DEACTIVATION' &&
    item.status === 'pending' &&
    meUserId !== undefined &&
    item.requested_by !== meUserId
  );
}

/**
 * Whether the request is about the signed-in user's own record: the user ID, or for an employee the
 * HR number of the employee read from the API. Undefined when that is not known (still loading, or
 * the read failed).
 */
export function isOwnRecord(
  item: ApprovalItem,
  me: { readonly user_id: string; readonly hr_employee_no: string } | undefined,
  subjectHrNo: string | undefined,
): boolean | undefined {
  if (me === undefined) return undefined;
  if (item.subject_type === 'users') return item.subject_id === me.user_id;
  return subjectHrNo === undefined ? undefined : subjectHrNo === me.hr_employee_no;
}

/**
 * Approve needs more than `canDecide`: the request must be known to be about someone else (WF-008,
 * WF-012). The subject may still reject (PLAN section 15 item 21(j)), so Reject uses `canDecide`.
 */
export function canApprove(
  item: ApprovalItem,
  meUserId: string | undefined,
  ownRecord: boolean | undefined,
): boolean {
  return canDecide(item, meUserId) && ownRecord === false;
}

/** A deactivation always needs a remark, to approve and to reject (API-CONTRACT approvals.decide). */
export function decisionBody(
  item: ApprovalItem,
  decision: 'approved' | 'rejected',
  remark: string,
): { ok: true; body: Record<string, unknown> } | { ok: false; problem: string } {
  const problem = checkReason(remark);
  if (problem !== undefined) return { ok: false, problem: problem.replace('reason', 'remark') };
  return {
    ok: true,
    body: { row_version: item.row_version, decision, remark: remark.trim() },
  };
}

/** The loaded deactivation requests of one employee (every status), for the profile. */
export function approvalsOfSubject(
  items: readonly ApprovalItem[],
  subjectId: string,
): ApprovalItem[] {
  return items.filter((i) => i.kind === 'EMPLOYEE_DEACTIVATION' && i.subject_id === subjectId);
}
