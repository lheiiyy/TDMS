import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ApiError } from '../auth/client';
import type { LoadState } from '../admin/useLoad';
import { actionErrorText } from './errorText';
import {
  actionsFor,
  kindText,
  KIND_OPTIONS,
  mayDecideKind,
  statusText,
  type Batch,
  type BatchDetail,
} from './client';
import { BatchActionsBar, BatchListView, isParty, ReportView } from './ImportsScreen';
import { RowEditor } from './RowTable';

const noop = () => undefined;
const BATCH: Batch = {
  id: 'IMP-000001',
  kind: 'history',
  status: 'validated',
  file_name: 'synthetic.csv',
  row_count: 3,
  uploaded_by: 'USR-1',
  submitted_by: null,
  verified_by: null,
  reject_reason: null,
  backup_id: null,
  row_version: 4,
  created_at: '2026-12-21T00:00:00.000000Z',
  updated_at: '2026-12-21T00:00:00.000000Z',
};
const DETAIL = (over: Partial<BatchDetail> = {}, canSubmit = true): BatchDetail => ({
  ...BATCH,
  report: {
    counts: { pending: 0, valid: 1, invalid: 1, already_imported: 1, skipped: 0, committed: 0 },
    rejected: [{ row_no: 3, errors: [{ field: 'name', code: 'REQUIRED' }] }],
    can_submit: canSubmit,
  },
  ...over,
});
const ready = <T,>(data: T): LoadState<T> => ({ status: 'ready', data });
const listHtml = (state: LoadState<Batch[]>, canStart = true) =>
  renderToString(
    <BatchListView
      state={state}
      canStart={canStart}
      onOpen={noop}
      onMore={noop}
      loadingMore={false}
      moreFailed={false}
      onStart={noop}
      starting={false}
    />,
  );
const barHtml = (batch: BatchDetail, hasPerm = true, userId?: string, stale = false) =>
  renderToString(
    <BatchActionsBar
      batch={batch}
      hasPerm={hasPerm}
      userId={userId}
      stale={stale}
      onReload={noop}
      busy={false}
      onAction={noop}
      onUpload={noop}
      onReject={noop}
    />,
  );

describe('import batch list states', () => {
  it('shows loading, an error with retry, denied without retry, empty and rows', () => {
    expect(listHtml({ status: 'loading' })).toContain('Loading');
    const failed = (code: string, status: number): LoadState<Batch[]> => ({
      status: 'error',
      error: { code, status } as ApiError,
    });
    expect(listHtml(failed('INTERNAL', 500))).toContain('Try again');
    const denied = listHtml(failed('FORBIDDEN', 403));
    expect(denied).toContain('You do not have access to this screen.');
    expect(denied).not.toContain('Try again');
    expect(listHtml(ready([]), false)).toContain('There are no imports to show.');
    expect(listHtml(ready([]))).toContain('There are no imports yet.');
    const rows = listHtml(ready([BATCH]));
    expect(rows).toContain('IMP-000001');
    expect(rows).toContain('Validated');
    expect(rows).toContain('New import');
  });

  it('hides the New import form without the capability', () => {
    expect(listHtml(ready([BATCH]), false)).not.toContain('New import');
  });
});

describe('import actions by status and capability', () => {
  const at = (status: BatchDetail['status'], canSubmit = true, perm = true) =>
    actionsFor({ status }, canSubmit, perm);
  it('offers upload and dry run on an uploaded batch, no submit', () => {
    expect(at('uploaded')).toMatchObject({
      upload: true,
      validate: true,
      submit: false,
      editRows: true,
    });
  });
  it('offers submit only when the report allows it (RULE-091)', () => {
    expect(at('validated', true).submit).toBe(true);
    expect(at('validated', false).submit).toBe(false);
  });
  it('offers verify on submitted and commit on verified, and reject until recorded', () => {
    expect(at('submitted')).toMatchObject({
      verify: true,
      commit: false,
      editRows: false,
      reject: true,
    });
    expect(at('verified')).toMatchObject({ commit: true, verify: false, reject: true });
    expect(at('recorded')).toMatchObject({ commit: false, reject: false, editRows: false });
    expect(at('rejected').reject).toBe(false);
  });
  it('hides Choose CSV file once a file is stored', () => {
    expect(barHtml(DETAIL({ status: 'uploaded', file_name: null }))).toContain('Choose CSV file');
    expect(barHtml(DETAIL({ status: 'uploaded' }))).not.toContain('Choose CSV file');
  });
  it('hides verify, commit and reject from the uploader and the submitter (RULE-010)', () => {
    const submitted = DETAIL({ status: 'submitted', submitted_by: 'USR-2' });
    expect(isParty(submitted, 'USR-1')).toBe(true);
    expect(isParty(submitted, 'USR-2')).toBe(true);
    expect(isParty(submitted, 'USR-3')).toBe(false);
    for (const who of ['USR-1', 'USR-2']) {
      const html = barHtml(submitted, true, who);
      expect(html).not.toContain('Verify');
      expect(html).not.toContain('Reject import');
    }
    expect(barHtml(submitted, true, 'USR-3')).toContain('Verify');
    expect(barHtml(DETAIL({ status: 'verified' }), true, 'USR-1')).not.toContain('Commit');
    expect(barHtml(DETAIL(), true, 'USR-1')).not.toContain('Reject import');
    expect(barHtml(DETAIL(), true, 'USR-3')).toContain('Reject import');
  });
  it('offers a Reload control only after a conflict', () => {
    expect(barHtml(DETAIL(), true, 'USR-3', true)).toContain('Reload');
    expect(barHtml(DETAIL(), true, 'USR-3', false)).not.toContain('Reload');
  });
  it('offers nothing without the capability', () => {
    expect(Object.values(at('validated', true, false)).every((v) => v === false)).toBe(true);
  });
  it('renders only the buttons of the status', () => {
    expect(barHtml(DETAIL())).toContain('Submit for verification');
    expect(barHtml(DETAIL({}, false))).not.toContain('Submit for verification');
    expect(barHtml(DETAIL({ status: 'submitted' }))).toContain('Verify');
    expect(barHtml(DETAIL({ status: 'verified' }))).toContain('Commit');
    expect(barHtml(DETAIL({ status: 'recorded' }))).not.toContain('Reject import');
    expect(barHtml(DETAIL(), false)).not.toContain('Run dry run');
  });
});

describe('review report and row editor', () => {
  it('lists the counts and each rejected row by number and code, never a value', () => {
    const html = renderToString(<ReportView batch={DETAIL()} />);
    expect(html).toContain('Already imported');
    expect(html.replace(/<!-- -->/g, '')).toContain('Row 3: name REQUIRED');
  });
  it('shows one field per column', () => {
    const html = renderToString(
      <RowEditor
        row={{
          id: 'IMR-000001',
          row_no: 1,
          values: { ref: 'P-1', name: 'Ana Synthetic' },
          row_status: 'invalid',
          errors: [],
          decision: null,
          legacy_ref: null,
          row_version: 1,
        }}
        busy={false}
        onFix={noop}
        onSkip={noop}
        onCancel={noop}
      />,
    );
    expect(html).toContain('Save fix');
    expect(html).toContain('Skip row');
    expect(html).toContain('Ana Synthetic');
  });
});

describe('who may decide, from /me (FS-32 follow-up)', () => {
  it('needs FLAG-001 for a trainee import and the Admin role for any other kind', () => {
    expect(mayDecideKind('trainee', 'admin', false)).toBe(false);
    expect(mayDecideKind('trainee', 'trainer', true)).toBe(true);
    expect(mayDecideKind('trainee', undefined, undefined)).toBe(false);
    expect(mayDecideKind('brand', 'admin', false)).toBe(true);
    expect(mayDecideKind('brand', 'trainer', true)).toBe(false);
    expect(mayDecideKind('store', undefined, true)).toBe(false);
  });
  it('hides verify, commit and reject when the person may not decide this kind', () => {
    const submitted = DETAIL({ status: 'submitted', submitted_by: 'USR-2' });
    expect(actionsFor(submitted, true, true, false, false)).toMatchObject({
      verify: false,
      commit: false,
      reject: false,
    });
    expect(actionsFor(submitted, true, true, false, true).verify).toBe(true);
    expect(actionsFor(DETAIL({ status: 'verified' }), true, true, false, false).commit).toBe(false);
  });
  it('names a kind with no importer and an unreadable file', () => {
    expect(
      actionErrorText({
        code: 'VALIDATION',
        status: 422,
        fields: [{ path: 'kind', code: 'VALUE', message: 'x' }],
      } as ApiError),
    ).toContain('No importer is installed for this kind');
    expect(
      actionErrorText({
        code: 'VALIDATION',
        status: 422,
        fields: [{ path: 'csv', code: 'VALUE', message: 'x' }],
      } as ApiError),
    ).toContain('could not be read as CSV');
  });
});

describe('csv length error', () => {
  it('names too many rows apart from an unreadable file', () => {
    expect(
      actionErrorText({
        code: 'VALIDATION',
        status: 422,
        fields: [{ path: 'csv', code: 'LENGTH', message: 'x' }],
      } as ApiError),
    ).toContain('too many rows');
  });
});

describe('text helpers', () => {
  it('names kinds and statuses, and falls back to the code', () => {
    expect(kindText('hr_employee')).toBe('HR employees');
    expect(kindText('x')).toBe('x');
    expect(KIND_OPTIONS.map((o) => o.value).slice(0, 5)).toEqual([
      'brand',
      'region',
      'store',
      'position',
      'station',
    ]);
    expect(kindText('store')).toBe('Stores');
    expect(statusText('recorded')).toBe('Committed');
  });
  it('reads a conflict, a denial and other errors from the code only', () => {
    expect(actionErrorText({ code: 'CONFLICT', status: 409 } as ApiError)).toContain('changed');
    expect(actionErrorText({ code: 'BLOCKED_BY_RULE', status: 409 } as ApiError)).toContain(
      'another person',
    );
    expect(
      actionErrorText({
        code: 'VALIDATION',
        status: 422,
        fields: [
          { path: 'csv.score', code: 'REQUIRED', message: 'x' },
          { path: 'csv.name', code: 'REQUIRED', message: 'x' },
        ],
      } as ApiError),
    ).toContain('missing these columns: score, name');
    expect(actionErrorText({ code: 'FORBIDDEN', status: 403 } as ApiError)).toBe(
      'You do not have access to this screen.',
    );
  });
});
