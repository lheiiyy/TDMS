import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import { unwrapEnvelope, type ApiError } from '../auth/client';
import { AuditFilterForm, AuditView } from './AuditScreen';
import { adminApi, queryString, type MatrixCell } from './client';
import { appendPage } from './paging';
import { formatStamp, roleText } from './format';
import { HolidaysView } from './HolidaysScreen';
import { LookupItems, LookupsView } from './LookupsScreen';
import { matrixTable, MatrixView } from './MatrixScreen';
import { SettingHistory, SettingsView } from './SettingsScreen';
import { UserDetail, UsersView } from './UsersScreen';
import type { LoadState } from './useLoad';

const noop = () => undefined;
const html = (element: ReactElement) => renderToString(element);
const LOADING: LoadState<never> = { status: 'loading' };
const err = (code: string, status: number): LoadState<never> => ({
  status: 'error',
  error: { code, status } as ApiError,
});
const ready = <T,>(data: T, nextCursor?: string): LoadState<T> => ({
  status: 'ready',
  data,
  ...(nextCursor === undefined ? {} : { nextCursor }),
});

const USER = {
  id: 'USR-1',
  hr_employee_no: '1001',
  short_name: 'Ana',
  role_code: 'senior',
  status: 'active',
  execom_officer: false,
  must_change_password: true,
  last_login_at: '2026-12-01T08:30:00.123456Z',
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-01-02T00:00:00.000000Z',
  row_version: 3,
};

// The four states every screen shows (FS-27b item 4), through one table.
const SCREENS: { name: string; view: (state: LoadState<never>) => ReactElement; empty: unknown }[] =
  [
    {
      name: 'Users',
      empty: [],
      view: (state) => (
        <UsersView
          state={state}
          onSelect={noop}
          onMore={noop}
          loadingMore={false}
          moreFailed={false}
        />
      ),
    },
    {
      name: 'Audit log',
      empty: [],
      view: (state) => (
        <AuditView state={state} onMore={noop} loadingMore={false} moreFailed={false} />
      ),
    },
    { name: 'Settings', empty: [], view: (state) => <SettingsView state={state} onOpen={noop} /> },
    { name: 'Lookups', empty: [], view: (state) => <LookupsView state={state} onOpen={noop} /> },
    { name: 'Holidays', empty: [], view: (state) => <HolidaysView state={state} /> },
    {
      name: 'Permission matrix',
      empty: { cells: [] },
      view: (state) => <MatrixView state={state} />,
    },
  ];

describe.each(SCREENS)('$name states', ({ name, view, empty }) => {
  it('shows the title and a loading line while loading', () => {
    const out = html(view(LOADING));
    expect(out).toContain(`>${name}</h1>`);
    expect(out).toMatch(/role="status"[^>]*>Loading</);
  });
  it('shows the empty text for an empty list', () => {
    const out = html(view(ready(empty) as LoadState<never>));
    expect(out).toMatch(/There are no|No audit entries|has no cells/);
    expect(out).not.toContain('<table');
  });
  it('shows an alert from the code (never the server message) and a retry for a failed call', () => {
    const out = html(view(err('INTERNAL', 500)));
    expect(out).toContain('role="alert"');
    expect(out).toContain('Something went wrong. Try again.');
  });
  it('shows permission-denied for a 403, with no retry', () => {
    const out = html(view(err('FORBIDDEN', 403)));
    expect(out).toContain('You do not have access to this screen.');
    expect(out).not.toContain('Try again');
  });
});

describe('Users', () => {
  const out = html(
    <UsersView
      state={ready([USER], 'c1')}
      onSelect={noop}
      onMore={noop}
      loadingMore={false}
      moreFailed={false}
    />,
  );
  it('lists the rows with an Open button per row and a Load more button when a cursor exists', () => {
    expect(out).toContain('<th');
    expect(out).toContain('Ana');
    expect(out).toContain('aria-label="Open Ana"');
    expect(out).toContain('Load more');
    expect(out).toContain('Senior');
  });
  it('has no write control without the toolbar, and shows no e-mail, password or token (FS-21: the buttons need the screen)', () => {
    expect(out).not.toMatch(/>New user<|>Deactivate<|E-mail|Email|Password hash|Token/i);
  });
  it('has no Load more without a cursor, and reports a failed next page', () => {
    const last = html(
      <UsersView
        state={ready([USER])}
        onSelect={noop}
        onMore={noop}
        loadingMore={false}
        moreFailed
      />,
    );
    expect(last).not.toContain('Load more');
    expect(last).toContain('The next page could not be loaded.');
  });
  it('renders the detail with the Last sign-in as UTC text', () => {
    const detail = html(<UserDetail user={USER} onClose={noop} />);
    expect(detail).toContain('2026-12-01 08:30 UTC');
    expect(detail).toContain('Employee ID');
  });
});

describe('Audit', () => {
  it('renders the filter form with the six filters and no value columns', () => {
    const form = html(<AuditFilterForm value={{ entity: 'user' }} onApply={noop} />);
    for (const label of ['User ID', 'Entity', 'Record ID', 'Action', 'From', 'To']) {
      expect(form).toContain(label);
    }
    expect(form).toContain('value="user"');
    const out = html(
      <AuditView
        state={ready([
          {
            id: 'A1',
            action: 'AUTH.SIGNED_IN',
            entity: 'user',
            record_id: 'USR-1',
            user_id: 'USR-1',
            hr_employee_no: '1001',
            reason: null,
            created_at: '2026-12-01T08:30:00.000001Z',
          },
        ])}
        onMore={noop}
        loadingMore={false}
        moreFailed={false}
      />,
    );
    expect(out).toContain('AUTH.SIGNED_IN');
    // FS-30 (FS-27b follow-up): the User ID filter has a matching column beside the Employee ID.
    expect(out).toMatch(/>User ID<\/th>/);
    expect(out).toMatch(/>Employee ID<\/th>/);
    expect(out).toContain('>1001<');
    expect(out).not.toMatch(/old_value|new_value/);
  });
});

describe('Settings, Lookups, Holidays, Matrix', () => {
  it('Settings without an edit handler has no edit control, history on request', () => {
    const view = html(
      <SettingsView
        state={ready([
          {
            key: 'x.y',
            value_type: 'int',
            group: 'g',
            in_force: {
              id: 's1',
              setting_key: 'x.y',
              value: '5',
              value_type: 'int',
              group: 'g',
              effective_from: '2026-01-01',
              reason: 'Start',
            },
          },
          { key: 'a.b', value_type: 'text', group: 'g', in_force: null },
        ])}
        onOpen={noop}
      />,
    );
    expect(view).toContain('Not set');
    expect(view).toContain('Show history of x.y');
    expect(view).not.toMatch(/>Edit<|>Save<|<input/);
    const history = html(
      <SettingHistory
        detail={{
          key: 'x.y',
          value_type: 'int',
          group: 'g',
          in_force: null,
          history: [
            {
              id: 's1',
              setting_key: 'x.y',
              value: '5',
              value_type: 'int',
              group: 'g',
              effective_from: '2026-01-01',
              reason: null,
            },
          ],
        }}
      />,
    );
    expect(history).toContain('History of x.y');
    expect(history).toContain('2026-01-01');
  });
  it('Lookups lists categories and items', () => {
    expect(
      html(<LookupsView state={ready([{ category: 'store_type', items: 3 }])} onOpen={noop} />),
    ).toContain('Show items of store_type');
    const items = html(
      <LookupItems
        category="store_type"
        rows={[
          {
            id: 'l1',
            category: 'store_type',
            value: 'mall',
            label: 'Mall',
            sort_order: 1,
            is_system: false,
            is_active: true,
          },
        ]}
      />,
    );
    expect(items).toContain('Mall');
  });
  it('Holidays shows All for a null scope', () => {
    const out = html(
      <HolidaysView
        state={ready([
          { id: 'h1', date: '2026-12-25', name: 'Christmas Day', scope: null, is_active: true },
        ])}
      />,
    );
    expect(out).toContain('Christmas Day');
    expect(out).toContain('>All<');
  });
  it('Matrix pivots the cells to one row per permission and one column per role', () => {
    const cells: MatrixCell[] = [
      {
        permission_code: 'PERM-002',
        role_code: 'admin',
        decision: 'allow',
        scope_kind: 'all',
        effective_from: null,
      },
      {
        permission_code: 'PERM-001',
        role_code: 'admin',
        decision: 'deny',
        scope_kind: 'all',
        effective_from: null,
      },
      {
        permission_code: 'PERM-001',
        role_code: 'officer',
        decision: 'allow',
        scope_kind: 'own',
        effective_from: null,
      },
    ];
    expect(matrixTable(cells)).toEqual({
      roles: ['admin', 'officer'],
      rows: [
        ['PERM-001', 'Deny', 'Allow (own)'],
        ['PERM-002', 'Allow (all)', 'Not set'],
      ],
    });
  });
});

describe('helpers', () => {
  it('queryString leaves empty values out and encodes the rest', () => {
    expect(queryString({ a: 'x y', b: '', c: undefined, d: ' 1 ' })).toBe('?a=x%20y&d=1');
    expect(queryString({})).toBe('');
  });
  it('appendPage keeps order and does not change its inputs', () => {
    const a = [1, 2];
    expect(appendPage(a, [3])).toEqual([1, 2, 3]);
    expect(a).toEqual([1, 2]);
  });
  it('formats a stamp and a role as plain text', () => {
    expect(formatStamp(null)).toBe('Never');
    expect(formatStamp('odd')).toBe('odd');
    expect(roleText('system_admin')).toBe('System admin');
  });
  it('the envelope keeps the next cursor of a list, and only when there is one', () => {
    const body = (next: unknown) => ({
      ok: true,
      data: [1],
      meta: { page: { next_cursor: next } },
    });
    expect(unwrapEnvelope(200, body('abc'))).toEqual({ ok: true, data: [1], nextCursor: 'abc' });
    expect(unwrapEnvelope(200, body(null))).toEqual({ ok: true, data: [1] });
    expect(unwrapEnvelope(200, { ok: true, data: [1] })).toEqual({ ok: true, data: [1] });
  });
  it('the Admin calls use only existing GET routes', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
    const seen: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = ((url: string, init: RequestInit) => {
      seen.push(`${init.method ?? ''} ${url.replace(/^.*\/api\/v1/, '')}`);
      return Promise.resolve(new Response(JSON.stringify({ ok: true, data: [], meta: {} })));
    }) as typeof fetch;
    try {
      await adminApi.users('c 1');
      await adminApi.audit({ entity: 'user', action: '' }, 'c2');
      await adminApi.settings();
      await adminApi.setting('a.b');
      await adminApi.lookupCategories();
      await adminApi.lookupGroup('store type');
      await adminApi.holidays();
      await adminApi.matrix();
    } finally {
      globalThis.fetch = original;
      vi.unstubAllEnvs();
    }
    expect(seen).toEqual([
      'GET /admin/users?limit=25&cursor=c%201',
      'GET /audit?limit=25&entity=user&cursor=c2',
      'GET /settings',
      'GET /settings/a.b',
      'GET /lookups',
      'GET /lookups/store%20type',
      'GET /holidays',
      'GET /admin/permission-matrix',
    ]);
  });
});
