import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import { AuthContext, type AuthApi } from '../auth/useAuth';
import { authApi, type ApiResult } from '../auth/client';
import { mount, type Screen } from '../people/testDom';
import { importsApi, type BatchDetail, type CommitAnswer, type Reconciliation } from './client';
import { BatchDetailView, ReportView } from './ImportsScreen';
import { ReconciliationBlock } from './ReconciliationBlock';

// FS-39 PR 3. Synthetic values only (D096, D097): the "passwords" below are made-up test strings.
const SECRET = 'Test-Only-Pw-0001';
const noop = () => undefined;
const html = (element: ReactElement) => renderToString(element).replaceAll('<!-- -->', '');
const signedIn = {
  state: {
    status: 'signed-in',
    user: {
      user_id: 'USR-0001',
      hr_employee_no: 'TEST-0001',
      short_name: 'Test',
      role_code: 'admin',
    },
  },
  reportError: noop,
  refreshAccess: () => Promise.resolve(),
} as unknown as AuthApi;

const BATCH = (over: Partial<BatchDetail> = {}): BatchDetail => ({
  id: 'IMP-000009',
  kind: 'tdd_team',
  status: 'verified',
  file_name: 'synthetic-team.csv',
  row_count: 1,
  uploaded_by: 'USR-0002',
  submitted_by: 'USR-0003',
  verified_by: 'USR-0004',
  reject_reason: null,
  backup_id: null,
  row_version: 6,
  created_at: '2026-12-27T00:00:00.000000Z',
  updated_at: '2026-12-27T00:00:00.000000Z',
  report: {
    counts: { pending: 0, valid: 1, invalid: 0, already_imported: 0, skipped: 0, committed: 0 },
    rejected: [],
    can_submit: true,
  },
  ...over,
});
const RECON: Reconciliation = {
  source_rows: 5,
  created: 2,
  matched: 1,
  unchanged: 0,
  review: 1,
  rejected: 1,
  skipped: 0,
  pending: 0,
  source_sha256: 'a'.repeat(64),
  reconciled: true,
};
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data });
const answer = (passwords = true): CommitAnswer => ({
  ...BATCH({ status: 'recorded' }),
  ...(passwords
    ? {
        temporary_passwords: [
          { legacy_ref: 'TEST-LEG-1', user_id: 'USR-0010', temporary_password: SECRET },
        ],
      }
    : {}),
});

describe('reconciliation and possible duplicates (T8)', () => {
  it('shows every count, the reconciled flag and the full source checksum', () => {
    const text = html(<ReconciliationBlock reconciliation={RECON} />);
    for (const label of ['Source rows', 'Created', 'Matched', 'Unchanged', 'Review', 'Rejected'])
      expect(text).toContain(label);
    expect(text).toContain('Reconciled: the counts add up');
    expect(text).toContain('a'.repeat(64));
    const bad = html(<ReconciliationBlock reconciliation={{ ...RECON, reconciled: false }} />);
    expect(bad).toContain('Not reconciled');
  });
  it('shows the block only for a batch that carries one', () => {
    expect(html(<ReportView batch={BATCH()} />)).not.toContain('Reconciliation');
    const withRec = BATCH({ report: { ...BATCH().report, reconciliation: RECON } });
    expect(html(<ReportView batch={withRec} />)).toContain('Reconciliation');
  });
  it('lists possible duplicates apart from plain rejections, with codes only', () => {
    const batch = BATCH({
      kind: 'hr_employee',
      report: {
        ...BATCH().report,
        rejected: [
          { row_no: 2, errors: [{ field: 'mobile', code: 'POSSIBLE_DUPLICATE' }] },
          { row_no: 3, errors: [{ field: 'hr_employee_no', code: 'DUPLICATE' }] },
          { row_no: 4, errors: [{ field: 'last_name', code: 'REQUIRED' }] },
        ],
      },
    });
    const text = html(<ReportView batch={batch} />);
    const [rejected = '', duplicates = ''] = text.split('Possible duplicates</h3>');
    expect(rejected).toContain('Row 4: last_name REQUIRED');
    expect(rejected).not.toContain('Row 2');
    expect(duplicates).toContain('Row 2: mobile POSSIBLE_DUPLICATE');
    expect(duplicates).toContain('Row 3: hr_employee_no DUPLICATE');
  });
});

describe('one-time temporary passwords (T8)', () => {
  let screen: Screen | undefined;
  const open = async (batch: BatchDetail, onChanged: (b: BatchDetail) => void = noop) => {
    screen = await mount(
      <AuthContext.Provider value={signedIn}>
        <BatchDetailView
          batch={batch}
          hasPerm
          onBack={noop}
          onChanged={onChanged}
          rowsSlot={() => null}
        />
      </AuthContext.Provider>,
    );
    return screen;
  };
  const asRole = (role_code: string) =>
    vi.spyOn(authApi, 'me').mockResolvedValue(
      ok({
        user: { user_id: 'USR-0001', hr_employee_no: 'TEST-0001', short_name: 'T', role_code },
        must_change_password: false,
        capabilities: [],
      }) as never,
    );
  beforeEach(() => {
    vi.stubGlobal('fetch', () => {
      throw new Error('unexpected call');
    });
    asRole('admin');
  });
  afterEach(async () => {
    await screen?.unmount();
    screen = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('shows the passwords once after the commit and clears them on "I have noted these"', async () => {
    vi.spyOn(importsApi, 'step').mockResolvedValue(ok(answer()));
    const changed = vi.fn();
    const s = await open(BATCH(), changed);
    await s.click('Commit');
    expect(s.text()).toContain(SECRET);
    expect(s.text()).toContain('shown only once');
    // The batch the screen keeps never holds a password.
    expect(JSON.stringify(changed.mock.calls)).not.toContain(SECRET);
    await s.click('I have noted these');
    expect(s.text()).not.toContain(SECRET);
    expect(s.has('I have noted these')).toBe(false);
  });

  it('shows nothing when the screen is opened again (a fresh read has no password)', async () => {
    vi.spyOn(importsApi, 'step').mockResolvedValue(ok(answer()));
    const first = await open(BATCH());
    await first.click('Commit');
    expect(first.text()).toContain(SECRET);
    await first.unmount();
    screen = undefined;
    const again = await open(BATCH({ status: 'recorded' }));
    expect(again.text()).not.toContain(SECRET);
    expect(again.text()).not.toContain('Temporary passwords');
  });

  it('shows no password after a commit that made no account, or a repeated commit (CONFLICT)', async () => {
    const step = vi
      .spyOn(importsApi, 'step')
      .mockResolvedValueOnce(ok(answer(false)))
      .mockResolvedValueOnce({ ok: false, error: { code: 'CONFLICT', status: 409 } } as never);
    const s = await open(BATCH());
    await s.click('Commit');
    expect(s.text()).not.toContain('Temporary passwords');
    await s.click('Commit');
    expect(step).toHaveBeenCalledTimes(2);
    expect(s.text()).not.toContain(SECRET);
    expect(s.alerts().join(' ')).toContain('changed while you were working');
  });

  it('offers no commit button to a person who is not an Admin', async () => {
    vi.restoreAllMocks();
    asRole('trainer');
    const s = await open(BATCH());
    expect(s.has('Commit')).toBe(false);
  });
});
