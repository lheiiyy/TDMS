import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { AuthContext, type AuthApi } from '../auth/useAuth';
import type { ApiError } from '../auth/client';
import { expectAbsent, expectPlainText, HOSTILE } from '../hostile';
import { mount, type Screen } from '../people/testDom';
import {
  importsApi,
  type Batch,
  type BatchDetail,
  type ImportRow,
  type Reconciliation,
} from './client';
import { actionErrorText } from './errorText';
import { BatchListView, ReportView } from './ImportsScreen';
import { ReconciliationBlock } from './ReconciliationBlock';
import { RowEditor, RowTable } from './RowTable';

// FS-40-XSSTEST (PLAN 15 item 25(f)): TDD and HR import review cells, error rows and error text.
const noop = () => undefined;
const auth = {
  state: { status: 'signed-out' },
  reportError: noop,
  refreshAccess: () => Promise.resolve(),
} as unknown as AuthApi;
const batch = (hostile: string): Batch => ({
  id: 'IMP-000001',
  kind: 'history',
  status: 'validated',
  file_name: hostile,
  row_count: 1,
  uploaded_by: 'USR-1',
  submitted_by: null,
  verified_by: null,
  reject_reason: hostile,
  backup_id: null,
  row_version: 1,
  created_at: '2026-12-21T00:00:00.000000Z',
  updated_at: '2026-12-21T00:00:00.000000Z',
});
const importRow = (hostile: string): ImportRow => ({
  id: 'IMR-1',
  row_no: 1,
  values: { [hostile]: hostile, name: hostile },
  row_status: 'invalid',
  errors: [{ field: hostile, code: hostile }],
  decision: null,
  legacy_ref: hostile,
  row_version: 1,
});

describe.each(HOSTILE.map((h) => [h.slice(0, 24), h] as const))(
  'hostile text %s',
  (_label, hostile) => {
    it('shows a file name in the batch list as text', () => {
      const out = renderToString(
        <BatchListView
          state={{ status: 'ready', data: [batch(hostile)] }}
          canStart
          onStart={noop}
          starting={false}
          onOpen={noop}
          onMore={noop}
          loadingMore={false}
          moreFailed={false}
        />,
      );
      expectPlainText(out, hostile, 'batch list');
    });
    it('shows rejected rows of the report as text', () => {
      const detail: BatchDetail = {
        ...batch(hostile),
        report: {
          counts: {
            pending: 0,
            valid: 0,
            invalid: 1,
            already_imported: 0,
            skipped: 0,
            committed: 0,
          },
          rejected: [{ row_no: 1, errors: [{ field: hostile, code: hostile }] }],
          can_submit: false,
        },
      };
      expectPlainText(renderToString(<ReportView batch={detail} />), hostile, 'report');
    });
    it('shows the reconciliation checksum as text', () => {
      const rec: Reconciliation = {
        source_rows: 1,
        created: 0,
        matched: 0,
        unchanged: 0,
        review: 1,
        rejected: 0,
        skipped: 0,
        pending: 0,
        source_sha256: hostile,
        reconciled: false,
      };
      expectPlainText(
        renderToString(<ReconciliationBlock reconciliation={rec} />),
        hostile,
        'reconciliation',
      );
    });
    it('shows a row in the editor as text', () => {
      const out = renderToString(
        <RowEditor
          row={importRow(hostile)}
          busy={false}
          error={hostile}
          onFix={noop}
          onSkip={noop}
          onCancel={noop}
        />,
      );
      expectPlainText(out, hostile, 'row editor');
    });
    it('never shows a server message in the action error text', () => {
      const error = {
        code: 'INTERNAL',
        status: 500,
        message: hostile,
        fields: [{ path: `csv.${'x'}`, code: 'X', message: hostile }],
      } as unknown as ApiError;
      expectAbsent(actionErrorText(error), hostile, 'action error');
    });
  },
);

describe('review rows (mounted)', () => {
  let screen: Screen | undefined;
  afterEach(async () => {
    await screen?.unmount();
    screen = undefined;
    vi.restoreAllMocks();
  });
  it.each(HOSTILE.map((h) => [h.slice(0, 24), h] as const))(
    'shows review cells and error rows as text: %s',
    async (_l, hostile) => {
      vi.spyOn(importsApi, 'rows').mockResolvedValue({ ok: true, data: [importRow(hostile)] });
      screen = await mount(
        <AuthContext.Provider value={auth}>
          <RowTable batchId="IMP-000001" editable={false} onRowChanged={noop} />
        </AuthContext.Provider>,
      );
      expect(screen.text()).toContain(`name: ${hostile}`);
      expect(screen.text()).toContain(`${hostile} ${hostile}`);
    },
  );
});
