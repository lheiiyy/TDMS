import { describe, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import type { ApiError } from '../auth/client';
import { expectAbsent, expectPlainText, HOSTILE } from '../hostile';
import { BackupsView } from './BackupsScreen';
import type { BackupEntry, SettingView, UserRow } from './client';
import { FailedState } from './ScreenFrame';
import { SettingsView } from './SettingsScreen';
import { UserDetail, UsersView } from './UsersScreen';
import type { LoadState } from './useLoad';

// FS-40-XSSTEST (PLAN 15 item 25(f)): Users admin, Settings, Backups and the error text.
const noop = () => undefined;
const html = (element: ReactElement) => renderToString(element);
const ready = <T,>(data: T): LoadState<T> => ({ status: 'ready', data });
const CASES = HOSTILE.map((h) => [h.slice(0, 24), h] as const);

const user = (hostile: string): UserRow => ({
  id: 'USR-1',
  hr_employee_no: hostile,
  short_name: hostile,
  role_code: hostile,
  status: 'active',
  execom_officer: false,
  must_change_password: false,
  last_login_at: null,
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-01-02T00:00:00.000000Z',
  row_version: 1,
});

describe.each(CASES)('hostile text %s', (_label, hostile) => {
  it('shows in the Users list as text', () => {
    const out = html(
      <UsersView
        state={ready([user(hostile)])}
        onSelect={noop}
        onMore={noop}
        loadingMore={false}
        moreFailed={false}
      />,
    );
    expectPlainText(out, hostile, 'users list');
  });
  it('shows in the user detail as text', () => {
    const out = html(<UserDetail user={user(hostile)} onClose={noop} />);
    expectPlainText(out, hostile, 'user detail');
  });
  it('shows in Settings as text', () => {
    const setting: SettingView = {
      key: hostile,
      value_type: 'string',
      group: hostile,
      in_force: {
        id: 'S-1',
        setting_key: hostile,
        value: hostile,
        value_type: 'string',
        group: hostile,
        effective_from: '2026-01-01',
        reason: hostile,
      },
    };
    expectPlainText(
      html(<SettingsView state={ready([setting])} onOpen={noop} />),
      hostile,
      'settings',
    );
  });
  it('shows in the Backups list as text', () => {
    const entry: BackupEntry = { backup_id: hostile, valid: false, summary: null };
    expectPlainText(html(<BackupsView state={ready({ backups: [entry] })} />), hostile, 'backups');
  });
  it('never shows a server message in a failed state', () => {
    const error = {
      code: 'INTERNAL',
      status: 500,
      message: hostile,
      fields: [{ path: hostile, code: 'X', message: hostile }],
    } as unknown as ApiError;
    expectAbsent(html(<FailedState error={error} onRetry={noop} />), hostile, 'failed state');
    expectAbsent(
      html(<BackupsView state={{ status: 'error', error }} />),
      hostile,
      'backups error',
    );
    expectAbsent(
      html(<SettingsView state={{ status: 'error', error }} onOpen={noop} />),
      hostile,
      'settings error',
    );
  });
});
