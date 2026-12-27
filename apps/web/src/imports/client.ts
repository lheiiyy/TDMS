// FS-31 PR 2: typed calls of the import review screen. Existing `/api/v1/imports` routes only (PR 1).
// Every call goes through the FS-16 client, so errors are the failure envelope and no cell value is logged.
import { request, type ApiResult } from '../auth/client';
import { queryString } from '../admin/client';

export type BatchStatus =
  'uploaded' | 'validated' | 'previewed' | 'submitted' | 'verified' | 'rejected' | 'recorded';
export type RowStatus =
  'pending' | 'valid' | 'invalid' | 'already_imported' | 'skipped' | 'committed';
export type Decision = 'accept' | 'fix' | 'skip';

export interface RowError {
  readonly field: string;
  readonly code: string;
}
export interface RowCounts {
  readonly pending: number;
  readonly valid: number;
  readonly invalid: number;
  readonly already_imported: number;
  readonly skipped: number;
  readonly committed: number;
}
export interface Batch {
  readonly id: string;
  readonly kind: string;
  readonly status: BatchStatus;
  readonly file_name: string | null;
  readonly row_count: number;
  readonly uploaded_by: string;
  readonly submitted_by: string | null;
  readonly verified_by: string | null;
  readonly reject_reason: string | null;
  readonly backup_id: string | null;
  readonly row_version: number;
  readonly created_at: string;
  readonly updated_at: string;
}
/** FS-38: the signed reconciliation of an `hr_employee` batch. Counts and a hash only; null for any other kind. */
export interface Reconciliation {
  readonly source_rows: number;
  readonly created: number;
  readonly matched: number;
  readonly unchanged: number;
  readonly review: number;
  readonly rejected: number;
  readonly skipped: number;
  readonly pending: number;
  readonly source_sha256: string | null;
  readonly reconciled: boolean;
}
/** FS-37: one account made by a `tdd_team` commit. The plain value exists in the commit answer only. */
export interface TemporaryPassword {
  readonly legacy_ref: string;
  readonly user_id: string;
  readonly temporary_password: string;
}
export interface BatchDetail extends Batch {
  readonly report: {
    readonly reconciliation?: Reconciliation | null;
    readonly counts: RowCounts;
    readonly rejected: readonly { row_no: number; errors: readonly RowError[] }[];
    readonly can_submit: boolean;
    readonly summary?: {
      readonly new: number;
      readonly unchanged: number;
      readonly rejected: number;
      readonly skipped: number;
      readonly checksum: string;
    };
  };
}
/** The commit answer: the batch, plus the one-time passwords when the call made accounts. */
export type CommitAnswer = BatchDetail & { readonly temporary_passwords?: TemporaryPassword[] };
export interface ImportRow {
  readonly id: string;
  readonly row_no: number;
  readonly values: Readonly<Record<string, string>>;
  readonly row_status: RowStatus;
  readonly errors: readonly RowError[];
  readonly decision: Decision | null;
  readonly legacy_ref: string | null;
  readonly row_version: number;
}

export const BATCH_PAGE = '25';
export const ROW_PAGE = '50';

const base = (id: string) => `/imports/${encodeURIComponent(id)}`;

export const importsApi = {
  list: (cursor?: string): Promise<ApiResult<Batch[]>> =>
    request('GET', `/imports${queryString({ limit: BATCH_PAGE, cursor })}`),
  get: (id: string): Promise<ApiResult<BatchDetail>> => request('GET', base(id)),
  rows: (id: string, status: string, after?: string): Promise<ApiResult<ImportRow[]>> =>
    request('GET', `${base(id)}/rows${queryString({ limit: ROW_PAGE, status, after })}`),
  start: (kind: string): Promise<ApiResult<BatchDetail>> =>
    request('POST', '/imports', { body: { kind } }),
  upload: (id: string, fileName: string, csv: string): Promise<ApiResult<BatchDetail>> =>
    request('POST', `${base(id)}/upload`, { body: { file_name: fileName, csv } }),
  validate: (id: string): Promise<ApiResult<BatchDetail>> =>
    request('POST', `${base(id)}/validate`),
  patchRow: (
    id: string,
    rowId: string,
    body: {
      row_version: number;
      decision: Decision;
      values?: Record<string, string>;
    },
  ): Promise<ApiResult<ImportRow>> =>
    request('PATCH', `${base(id)}/rows/${encodeURIComponent(rowId)}`, { body }),
  step: (
    id: string,
    action: 'submit' | 'verify' | 'commit',
    rowVersion: number,
  ): Promise<ApiResult<CommitAnswer>> =>
    request('POST', `${base(id)}/${action}`, { body: { row_version: rowVersion } }),
  reject: (id: string, rowVersion: number, reason: string): Promise<ApiResult<BatchDetail>> =>
    request('POST', `${base(id)}/reject`, { body: { row_version: rowVersion, reason } }),
};

export const KIND_OPTIONS: readonly { value: string; label: string }[] = [
  // The master data kinds, in load order (a store file needs its brands and regions first).
  { value: 'brand', label: 'Brands' },
  { value: 'region', label: 'Regions' },
  { value: 'store', label: 'Stores' },
  { value: 'position', label: 'Positions' },
  { value: 'station', label: 'Stations' },
  { value: 'trainee', label: 'Trainees' },
  { value: 'tdd_team', label: 'TDD team' },
  { value: 'hr_employee', label: 'HR employees' },
  { value: 'history', label: 'History' },
  { value: 'other', label: 'Other' },
];

export const STATUS_TEXT: Readonly<Record<string, string>> = {
  uploaded: 'Uploaded',
  validated: 'Validated',
  previewed: 'Previewed',
  submitted: 'Submitted',
  verified: 'Verified',
  rejected: 'Rejected',
  recorded: 'Committed',
  pending: 'Pending',
  valid: 'Valid',
  invalid: 'Invalid',
  already_imported: 'Already imported',
  skipped: 'Skipped',
  committed: 'Committed',
};

export const kindText = (kind: string): string =>
  KIND_OPTIONS.find((o) => o.value === kind)?.label ?? kind;
export const statusText = (status: string): string => STATUS_TEXT[status] ?? status;

/**
 * Who may verify, commit or reject by kind (the same rule as the API, import-rules mayDecide): a trainee import needs a
 * FLAG-001 holder (`flags.execom_officer` from /me); any other kind needs the Admin role (`role_code` from /me).
 * The API checks again on every call; this only hides buttons that would be refused.
 */
export function mayDecideKind(
  kind: string,
  roleCode: string | undefined,
  execomOfficer: boolean | undefined,
): boolean {
  return kind === 'trainee' ? execomOfficer === true : roleCode === 'admin';
}

/** What the person may do with a batch in its status. Pure; the API checks the role again on every call. */
export interface BatchActions {
  readonly upload: boolean;
  readonly validate: boolean;
  readonly editRows: boolean;
  readonly submit: boolean;
  readonly verify: boolean;
  readonly commit: boolean;
  readonly reject: boolean;
}
export function actionsFor(
  batch: Pick<Batch, 'status'> & { readonly file_name?: string | null },
  canSubmitRows: boolean,
  hasPerm: boolean,
  isParty = false,
  mayDecide = true,
): BatchActions {
  const none: BatchActions = {
    upload: false,
    validate: false,
    editRows: false,
    submit: false,
    verify: false,
    commit: false,
    reject: false,
  };
  if (!hasPerm) return none;
  const s = batch.status;
  const editable = s === 'uploaded' || s === 'validated' || s === 'previewed';
  return {
    upload: s === 'uploaded' && (batch.file_name ?? null) === null,
    validate: editable,
    editRows: editable,
    submit: (s === 'validated' || s === 'previewed') && canSubmitRows,
    // The uploader and the submitter can never decide (RULE-010): the API refuses, so the screen hides them.
    verify: s === 'submitted' && !isParty && mayDecide,
    commit: s === 'verified' && !isParty && mayDecide,
    reject: (editable || s === 'submitted' || s === 'verified') && !isParty && mayDecide,
  };
}
