// FS-40-SETTINGSEED: the Settings edit and set-value form. Pure views and helpers; the route is tested in the API.
import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ApiError } from '../auth/client';
import { adminApi, type SettingDetail, type SettingRow } from './client';
import { SettingForm } from './SettingForm';
import { SettingsView } from './SettingsScreen';
import {
  checkSettingForm,
  defaultEffectiveFrom,
  initialSettingValues,
  pendingVersion,
  settingBody,
  settingFailureText,
  settingHead,
  settingServerProblems,
} from './settingForms';

const noop = () => undefined;
const IN_FORCE: SettingRow = {
  id: 'SET-000007',
  setting_key: 'CFG-093',
  value: '14',
  value_type: 'integer',
  group: 'backup',
  effective_from: '2026-12-12',
  reason: null,
};
const PENDING: SettingRow = {
  ...IN_FORCE,
  id: 'SET-000008',
  value: '10',
  effective_from: '2027-01-05',
};
const SET: SettingDetail = {
  key: 'CFG-093',
  value_type: 'integer',
  group: 'backup',
  in_force: IN_FORCE,
  history: [IN_FORCE],
};
const UNSET: SettingDetail = {
  key: 'CFG-105',
  value_type: 'integer',
  group: 'delegations',
  in_force: null,
  history: [],
};
const VALUES = { value: '10', effective_from: '2026-12-31', reason: '' };

describe('Settings edit path', () => {
  it('lists an Edit button for a set value and a Set value button for a key that is not set', () => {
    const out = renderToString(
      <SettingsView state={{ status: 'ready', data: [SET, UNSET] }} onOpen={noop} onEdit={noop} />,
    );
    expect(out).toContain('Change value of CFG-093');
    expect(out).toContain('Set value of CFG-105');
    expect(out).not.toContain('View only');
  });

  it('the form names the current value, has the three fields and a plain-English failure', () => {
    const failure = { code: 'CONFLICT', status: 409 } as ApiError;
    const out = renderToString(
      <SettingForm
        setting={SET}
        values={VALUES}
        problems={{ value: 'Enter a value.' }}
        failure={failure}
        busy={false}
        onChange={noop}
        onSubmit={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
    expect(out).toContain('Change CFG-093');
    expect(out).toContain('Current value: 14');
    expect(out).toContain('Effective from');
    expect(out).toContain('Reason (optional)');
    expect(out).toContain('changed by someone else');
    expect(out).toContain('Reload');
    expect(out).toContain('Enter a value.');
  });

  it('the form for a key that is not set says so', () => {
    const out = renderToString(
      <SettingForm
        setting={UNSET}
        values={VALUES}
        problems={{}}
        busy
        onChange={noop}
        onSubmit={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
    expect(out).toContain('Set a value for CFG-105');
    expect(out).toContain('has no value yet');
    expect(out).toContain('Saving');
  });

  it('a pending future version is the head: its id, value and next day are used, and it is shown', () => {
    const changed: SettingDetail = { ...SET, history: [PENDING, IN_FORCE] };
    const first: SettingDetail = { ...SET, in_force: null, history: [PENDING] };
    for (const detail of [changed, first]) {
      expect(settingHead(detail)?.id).toBe('SET-000008');
      expect(pendingVersion(detail)).toBe(PENDING);
      expect(initialSettingValues(detail, '2026-12-30')).toEqual({
        value: '10',
        effective_from: '2027-01-06',
        reason: '',
      });
      const out = renderToString(
        <SettingForm
          setting={detail}
          values={VALUES}
          problems={{}}
          busy={false}
          onChange={noop}
          onSubmit={noop}
          onCancel={noop}
          onReload={noop}
        />,
      );
      expect(out).toContain('Pending value: 10, from 2027-01-05.');
    }
    expect(pendingVersion(SET)).toBeNull();
    expect(settingHead(SET)?.id).toBe('SET-000007');
    expect(settingHead(UNSET)).toBeNull();
    expect(pendingVersion(UNSET)).toBeNull();
    expect(initialSettingValues(UNSET, '2026-12-30')).toEqual({
      value: '',
      effective_from: '2026-12-30',
      reason: '',
    });
  });

  it('the effective date defaults to today, or the day after a current value that starts today or later', () => {
    expect(defaultEffectiveFrom('2026-12-30', '2026-12-12')).toBe('2026-12-30');
    expect(defaultEffectiveFrom('2026-12-30', null)).toBe('2026-12-30');
    expect(defaultEffectiveFrom('2026-12-30', '2026-12-30')).toBe('2026-12-31');
    expect(defaultEffectiveFrom('2026-12-30', '2027-01-05')).toBe('2027-01-06');
  });

  it('checks the entries and builds a body of the four route fields only', () => {
    expect(checkSettingForm({ value: ' ', effective_from: 'x', reason: '' })).toEqual({
      value: 'Enter a value.',
      effective_from: 'Enter a date as yyyy-mm-dd.',
    });
    expect(checkSettingForm(VALUES)).toEqual({});
    expect(settingBody({ ...VALUES, reason: ' Less storage ' }, 'SET-000007')).toEqual({
      value: '10',
      effective_from: '2026-12-31',
      supersedes_id: 'SET-000007',
      reason: 'Less storage',
    });
    expect(settingBody(VALUES, null)).toEqual({
      value: '10',
      effective_from: '2026-12-31',
      supersedes_id: null,
    });
  });

  it('server problems and failures are shown from the code only', () => {
    const e = {
      code: 'VALIDATION',
      status: 400,
      fields: [
        { path: 'value', code: 'FORMAT', message: 'secret server text' },
        { path: 'effective_from', code: 'BACKDATED', message: 'x' },
        { path: 'key', code: 'UNKNOWN', message: 'x' },
      ],
    } as ApiError;
    const problems = settingServerProblems(e);
    expect(Object.keys(problems).sort()).toEqual(['effective_from', 'value']);
    expect(JSON.stringify(problems)).not.toContain('secret');
    expect(settingFailureText({ code: 'FORBIDDEN', status: 403 } as ApiError)).toContain(
      'not allowed',
    );
    expect(settingFailureText({ code: 'NETWORK', status: 0 } as ApiError)).toContain(
      'could not be reached',
    );
    expect(settingFailureText({ code: 'X', status: 500 } as ApiError)).toContain(
      'Something went wrong',
    );
  });

  it('setSetting sends PUT /settings/:key with the body', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
    const seen: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = ((url: string, init: RequestInit) => {
      seen.push(`${init.method ?? ''} ${url.replace(/^.*\/api\/v1/, '')} ${String(init.body)}`);
      return Promise.resolve(new Response(JSON.stringify({ ok: true, data: {}, meta: {} })));
    }) as typeof fetch;
    try {
      await adminApi.setSetting('CFG-062.max_file_size_mb', { value: '10' });
    } finally {
      globalThis.fetch = original;
      vi.unstubAllEnvs();
    }
    expect(seen).toEqual(['PUT /settings/CFG-062.max_file_size_mb {"value":"10"}']);
  });
});
