import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ApiError } from '../auth/client';
import type { LoadState } from '../admin/useLoad';
import { actionErrorText } from './errorText';
import { actionsFor, kindText, statusText, type Batch, type BatchDetail } from './client';
import { BatchActionsBar, BatchListView, ReportView } from './ImportsScreen';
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
const barHtml = (batch: BatchDetail, hasPerm = true) =>
  renderToString(
    <BatchActionsBar
      batch={batch}
      hasPerm={hasPerm}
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

describe('text helpers', () => {
  it('names kinds and statuses, and falls back to the code', () => {
    expect(kindText('hr_employee')).toBe('HR employees');
    expect(kindText('x')).toBe('x');
    expect(statusText('recorded')).toBe('Committed');
  });
  it('reads a conflict, a denial and other errors from the code only', () => {
    expect(actionErrorText({ code: 'CONFLICT', status: 409 } as ApiError)).toContain('changed');
    expect(actionErrorText({ code: 'FORBIDDEN', status: 403 } as ApiError)).toBe(
      'You do not have access to this screen.',
    );
  });
});
