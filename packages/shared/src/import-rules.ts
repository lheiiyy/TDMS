// FS-31 (plan L1 to L6): the pure rules of the import framework (WF-009, DATA-MODEL ENT-047). No I/O, no clock.
// States, transitions, the CSV parser, the `legacy_ref` key, request body checks and who may decide.
import type { FieldProblem } from './envelope.js';
import {
  isPlain,
  pageParams,
  problem,
  requiredText,
  rowVersionOf,
  unknownKeys,
  type Checked,
  type PageCursor,
} from './rules-common.js';

/** FS-32 (migration 0022): the master data kinds, one importer each. */
export const MASTER_KINDS = ['brand', 'region', 'store', 'position', 'station'] as const;
export type MasterImportKind = (typeof MASTER_KINDS)[number];
/** FS-37 (migration 0025): the TDD team importer (persons, employees and users in one file). */
export const KINDS = [
  'trainee',
  'hr_employee',
  'history',
  'other',
  ...MASTER_KINDS,
  'tdd_team',
] as const;
export type ImportKind = (typeof KINDS)[number];
export const isKind = (v: unknown): v is ImportKind =>
  typeof v === 'string' && (KINDS as readonly string[]).includes(v);

/** Batch statuses (ENT-047, WF-009). `previewed` is reserved: the dry run answer is the preview (plan T2). */
export const STATUSES = [
  'uploaded',
  'validated',
  'previewed',
  'submitted',
  'verified',
  'rejected',
  'recorded',
] as const;
export type BatchStatus = (typeof STATUSES)[number];

export const ROW_STATUSES = [
  'pending',
  'valid',
  'invalid',
  'already_imported',
  'skipped',
  'committed',
] as const;
export type RowStatus = (typeof ROW_STATUSES)[number];
export const isRowStatus = (v: unknown): v is RowStatus =>
  typeof v === 'string' && (ROW_STATUSES as readonly string[]).includes(v);

export const DECISIONS = ['accept', 'fix', 'skip'] as const;
export type Decision = (typeof DECISIONS)[number];

/** Rule ids named in BUSINESS-RULES: RULE-091 (nothing saves until every row is valid or skipped), RULE-010 (FLAG-001). */
export const RULE_REVIEW_FIRST = 'RULE-091';
export const RULE_FLAG_VERIFY = 'RULE-010';

/** L4 (A): a batch holds at most this many data rows. More is refused with VALIDATION (no job queue in FS-31). */
export const MAX_ROWS = 5000;
export const MAX_CHARS = 2_000_000;
export const MAX_CELL = 1000;
export const MAX_COLUMNS = 40;
export const REASON_MAX = 500;
export const FILE_NAME_MAX = 200;
export const ROW_PAGE_DEFAULT = 100;
export const ROW_PAGE_MAX = 200;

export const IMPORT_ID_PATTERN = /^IMP-[0-9]{6}$/;
export const ROW_ID_PATTERN = /^IMR-[0-9]{6}$/;

const TRANSITIONS: Readonly<Record<BatchStatus, readonly BatchStatus[]>> = {
  uploaded: ['validated', 'rejected'],
  validated: ['validated', 'submitted', 'rejected'],
  previewed: ['validated', 'submitted', 'rejected'],
  submitted: ['verified', 'rejected'],
  verified: ['recorded', 'rejected'],
  rejected: [],
  recorded: [],
};
export function canTransition(from: BatchStatus, to: BatchStatus): boolean {
  return TRANSITIONS[from].includes(to);
}
/** Rows can be fixed or skipped only before the batch is submitted (WF-009). */
export const isEditable = (s: BatchStatus): boolean =>
  s === 'uploaded' || s === 'validated' || s === 'previewed';

// ---------------------------------------------------------------------------------------------- CSV (L3 A)

export interface ParsedCsv {
  header: string[];
  rows: Record<string, string>[];
}
export type CsvResult =
  | { ok: true; value: ParsedCsv }
  | {
      ok: false;
      code: 'EMPTY' | 'ENCODING' | 'FORMAT' | 'TOO_MANY_ROWS' | 'TOO_LONG';
      line: number;
    };

/**
 * A small RFC 4180 parser: comma separated, double quotes with `""` as an escaped quote, CRLF or LF, an optional
 * leading BOM, blank lines ignored. The first line is the header (unique, not blank). Every data line must have
 * as many cells as the header. The text must be UTF-8 text already decoded: a replacement character or a control
 * character other than tab means a bad encoding. Cell values are kept exactly (never trimmed).
 */
export function parseCsv(input: string): CsvResult {
  let text = input.startsWith('\uFEFF') ? input.slice(1) : input;
  if (text.length > MAX_CHARS) return { ok: false, code: 'TOO_LONG', line: 0 };
  if (text.includes('\uFFFD') || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))
    return { ok: false, code: 'ENCODING', line: 0 };
  if (!text.endsWith('\n')) text += '\n';
  const lines: string[][] = [];
  let cur: string[] = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  let line = 1;
  let startLine = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === '\n') line++;
        cell += c;
      }
      continue;
    }
    if (c === '"') {
      if (cell !== '' || wasQuoted) return { ok: false, code: 'FORMAT', line };
      quoted = true;
      wasQuoted = true;
    } else if (c === ',') {
      cur.push(cell);
      cell = '';
      wasQuoted = false;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      cur.push(cell);
      cell = '';
      wasQuoted = false;
      const blank = cur.length === 1 && cur[0] === '';
      if (!blank) lines.push(Object.assign(cur, { line: startLine }) as string[]);
      cur = [];
      line++;
      startLine = line;
    } else {
      if (wasQuoted) return { ok: false, code: 'FORMAT', line };
      cell += c;
    }
  }
  if (quoted) return { ok: false, code: 'FORMAT', line: startLine };
  if (lines.length === 0) return { ok: false, code: 'EMPTY', line: 0 };
  const header = lines[0]!.map((h) => h.trim());
  if (header.includes('__proto__')) return { ok: false, code: 'FORMAT', line: 1 };
  if (
    header.length > MAX_COLUMNS ||
    header.some((h) => h === '' || h.length > 60) ||
    new Set(header).size !== header.length
  )
    return { ok: false, code: 'FORMAT', line: 1 };
  if (lines.length === 1) return { ok: false, code: 'EMPTY', line: 0 };
  if (lines.length - 1 > MAX_ROWS) return { ok: false, code: 'TOO_MANY_ROWS', line: 0 };
  const rows: Record<string, string>[] = [];
  for (const cells of lines.slice(1)) {
    const at = (cells as unknown as { line: number }).line;
    if (cells.length !== header.length) return { ok: false, code: 'FORMAT', line: at };
    if (cells.some((v) => v.length > MAX_CELL)) return { ok: false, code: 'TOO_LONG', line: at };
    const row: Record<string, string> = {};
    header.forEach((h, i) => {
      row[h] = cells[i]!;
    });
    rows.push(row);
  }
  return { ok: true, value: { header, rows } };
}

// ---------------------------------------------------------------------------------------- legacy_ref and rows

/** One validation problem of a row: the column and a stable code. Never the cell value. */
export interface RowError {
  field: string;
  code: string;
}
const CODE = /^[A-Z][A-Z0-9_]{0,39}$/;
export const isRowError = (v: unknown): v is RowError =>
  isPlain(v) &&
  Object.keys(v).length === 2 &&
  typeof v.field === 'string' &&
  v.field.length > 0 &&
  v.field.length <= 60 &&
  typeof v.code === 'string' &&
  CODE.test(v.code);

/** The idempotency key of a row: the kind and the trimmed legacy reference (L1: looked up by the importer). */
export function legacyRefKey(kind: ImportKind, ref: string): string | null {
  const t = ref.trim();
  if (t === '' || t.length > 100 || /[\u0000-\u001f\u007f]/.test(t)) return null;
  return `${kind}:${t}`;
}

/** The status a validated row takes: the importer's errors win, then an existing record, else valid. */
export function rowStatusAfterValidation(i: {
  errors: readonly RowError[];
  alreadyImported: boolean;
}): RowStatus {
  if (i.errors.length > 0) return 'invalid';
  return i.alreadyImported ? 'already_imported' : 'valid';
}

export interface RowCounts {
  pending: number;
  valid: number;
  invalid: number;
  already_imported: number;
  skipped: number;
  committed: number;
}
export const emptyCounts = (): RowCounts => ({
  pending: 0,
  valid: 0,
  invalid: 0,
  already_imported: 0,
  skipped: 0,
  committed: 0,
});

/** RULE-091: a batch can be submitted only when every row is valid, already imported or skipped (and there is a row). */
export function canSubmit(counts: RowCounts): boolean {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return total > 0 && counts.pending === 0 && counts.invalid === 0;
}

// -------------------------------------------------------------------------------------------- who may decide

export interface Decider {
  userId: string;
  roleCode: string;
  execomOfficer: boolean;
}
/** `ruleId` is set when a business rule blocks the decision (BLOCKED_BY_RULE); null means the person lacks permission (FORBIDDEN). */
export type DecideVerdict =
  { allowed: true } | { allowed: false; ruleId: string | null; message: string };

/**
 * FS-37, FS-38: a `tdd_team` or `hr_employee` batch belongs to an Admin from start to commit. PERM-044 is Y for every role, and the dry run of
 * this kind says whether a person, an HR number or a short name already exists, so any other role is refused.
 */
export const mayUseKind = (kind: ImportKind, roleCode: string): boolean =>
  (kind !== 'tdd_team' && kind !== 'hr_employee') || roleCode === 'admin';

/**
 * L2 (A): verify, commit and reject (PERM-045 intent). A trainee batch needs a FLAG-001 holder who is not the
 * submitter (D037; AMB-12 as decided: no self-verification). Any other kind is decided by an Admin after review.
 */
export function mayDecide(
  kind: ImportKind,
  who: Decider,
  submittedBy: string | null,
  uploadedBy: string | null = null,
): DecideVerdict {
  if (uploadedBy !== null && uploadedBy === who.userId)
    return {
      allowed: false,
      ruleId: RULE_FLAG_VERIFY,
      message: 'You cannot decide an import you uploaded.',
    };
  if (submittedBy !== null && submittedBy === who.userId)
    return {
      allowed: false,
      ruleId: RULE_FLAG_VERIFY,
      message: 'You cannot decide an import you submitted.',
    };
  if (kind === 'trainee') {
    if (!who.execomOfficer)
      return {
        allowed: false,
        ruleId: null,
        message: 'A FLAG-001 holder must decide a trainee import.',
      };
    return { allowed: true };
  }
  if (who.roleCode !== 'admin')
    return { allowed: false, ruleId: null, message: 'Only an Admin decides this import.' };
  return { allowed: true };
}

// ----------------------------------------------------------------------------------------------- bodies

export interface StartBody {
  kind: ImportKind;
}
export function checkStartBody(body: unknown): Checked<StartBody> {
  const fields: FieldProblem[] = [];
  const b = isPlain(body) ? body : {};
  if (!isPlain(body)) fields.push(problem('body', 'TYPE'));
  unknownKeys(b, ['kind'], fields);
  if (b.kind === undefined) fields.push(problem('kind', 'REQUIRED'));
  else if (!isKind(b.kind)) fields.push(problem('kind', 'VALUE'));
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { kind: b.kind as ImportKind } };
}

export interface UploadBody {
  fileName: string;
  csv: string;
}
export function checkUploadBody(body: unknown): Checked<UploadBody> {
  const fields: FieldProblem[] = [];
  const b = isPlain(body) ? body : {};
  if (!isPlain(body)) fields.push(problem('body', 'TYPE'));
  unknownKeys(b, ['file_name', 'csv'], fields);
  const fileName = requiredText(b, 'file_name', FILE_NAME_MAX, fields);
  if (b.csv === undefined) fields.push(problem('csv', 'REQUIRED'));
  else if (typeof b.csv !== 'string') fields.push(problem('csv', 'TYPE'));
  else if (b.csv.trim() === '') fields.push(problem('csv', 'REQUIRED'));
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { fileName, csv: b.csv as string } };
}

/** `{row_version}` for submit, verify and commit. */
export function checkVersionBody(body: unknown): Checked<{ rowVersion: number }> {
  const fields: FieldProblem[] = [];
  const b = isPlain(body) ? body : {};
  if (!isPlain(body)) fields.push(problem('body', 'TYPE'));
  unknownKeys(b, ['row_version'], fields);
  const rowVersion = rowVersionOf(b, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { rowVersion } };
}

/** `{row_version, reason}` for reject. */
export function checkRejectBody(body: unknown): Checked<{ rowVersion: number; reason: string }> {
  const fields: FieldProblem[] = [];
  const b = isPlain(body) ? body : {};
  if (!isPlain(body)) fields.push(problem('body', 'TYPE'));
  unknownKeys(b, ['row_version', 'reason'], fields);
  const rowVersion = rowVersionOf(b, fields);
  const reason = requiredText(b, 'reason', REASON_MAX, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { rowVersion, reason } };
}

export interface RowPatch {
  rowVersion: number;
  decision: Decision;
  /** Only for `fix`: new cell values by column name. */
  values: Record<string, string>;
}
/**
 * `{row_version, decision: 'fix' | 'skip' | 'accept', values?}`. `fix` needs at least one value; `accept` re-checks the row
 * as it is (it also brings a skipped row back); `skip` takes no values.
 */
export function checkRowPatchBody(body: unknown): Checked<RowPatch> {
  const fields: FieldProblem[] = [];
  const b = isPlain(body) ? body : {};
  if (!isPlain(body)) fields.push(problem('body', 'TYPE'));
  unknownKeys(b, ['row_version', 'decision', 'values'], fields);
  const rowVersion = rowVersionOf(b, fields);
  let decision: Decision = 'accept';
  if (b.decision === undefined) fields.push(problem('decision', 'REQUIRED'));
  else if (typeof b.decision !== 'string' || !(DECISIONS as readonly string[]).includes(b.decision))
    fields.push(problem('decision', 'VALUE'));
  else decision = b.decision as Decision;
  const values: Record<string, string> = {};
  if (b.values !== undefined) {
    if (!isPlain(b.values)) fields.push(problem('values', 'TYPE'));
    else
      for (const [k, v] of Object.entries(b.values)) {
        if (k.length === 0 || k.length > 60) fields.push(problem('values', 'FORMAT'));
        else if (typeof v !== 'string') fields.push(problem(`values.${k.slice(0, 40)}`, 'TYPE'));
        else if (v.length > MAX_CELL) fields.push(problem(`values.${k.slice(0, 40)}`, 'LENGTH'));
        else values[k] = v;
      }
  }
  const n = Object.keys(values).length;
  if (decision === 'fix' && n === 0 && !fields.some((f) => f.path.startsWith('values')))
    fields.push(problem('values', 'REQUIRED'));
  if (decision !== 'fix' && n > 0) fields.push(problem('values', 'VALUE'));
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { rowVersion, decision, values } };
}

export interface BatchListQuery {
  limit: number;
  after: PageCursor | null;
}
export function checkListQuery(query: unknown): Checked<BatchListQuery> {
  const q = isPlain(query) ? query : {};
  const fields: FieldProblem[] = [];
  unknownKeys(q, ['cursor', 'limit'], fields);
  const { limit, after } = pageParams(q, IMPORT_ID_PATTERN, fields);
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { limit, after } };
}

export interface RowListQuery {
  limit: number;
  afterRowNo: number;
  status: RowStatus | null;
}
/** `?status=&after=<row_no>&limit=1..200` (rows go by row number, so the cursor is the last row number). */
export function checkRowListQuery(query: unknown): Checked<RowListQuery> {
  const q = isPlain(query) ? query : {};
  const fields: FieldProblem[] = [];
  unknownKeys(q, ['status', 'after', 'limit'], fields);
  let limit = ROW_PAGE_DEFAULT;
  if (q.limit !== undefined) {
    if (typeof q.limit !== 'string' || !/^[0-9]{1,6}$/.test(q.limit))
      fields.push(problem('limit', 'TYPE'));
    else if (Number(q.limit) < 1 || Number(q.limit) > ROW_PAGE_MAX)
      fields.push(problem('limit', 'RANGE'));
    else limit = Number(q.limit);
  }
  let afterRowNo = 0;
  if (q.after !== undefined) {
    if (typeof q.after !== 'string' || !/^[0-9]{1,6}$/.test(q.after))
      fields.push(problem('after', 'TYPE'));
    else afterRowNo = Number(q.after);
  }
  let status: RowStatus | null = null;
  if (q.status !== undefined) {
    if (!isRowStatus(q.status)) fields.push(problem('status', 'VALUE'));
    else status = q.status;
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { limit, afterRowNo, status } };
}

export { encodeCursor, decodeCursor } from './rules-common.js';
