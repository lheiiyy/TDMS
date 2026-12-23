import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import type { ApiError } from '../auth/client';
import type { LoadState } from '../admin/useLoad';
import { masterApi } from './client';
import { BRANDS, entityFor } from './entities';
import {
  checkValues,
  createBody,
  editBody,
  initialValues,
  messageForField,
  NOTHING_CHANGED,
  serverFieldErrors,
} from './formRules';
import {
  CONFLICT_TEXT,
  ConfirmStep,
  MasterDetail,
  MasterForm,
  MasterListView,
  Toolbar,
  writeFailureText,
} from './MasterViews';
import type { EntityConfig, MasterRow } from './types';

const noop = () => undefined;
const html = (element: ReactElement) => renderToString(element);
const err = (code: string, status: number, fields?: ApiError['fields']): ApiError =>
  ({ code, status, ...(fields ? { fields } : {}) }) as ApiError;

const BRAND: MasterRow = {
  id: 'BRD-0001',
  code: 'FIG',
  name: 'Figaro',
  colour: '#C8DC2E',
  status: 'active',
  row_version: 3,
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-12-01T08:30:00.123456Z',
  updated_by_name: 'Ana',
};

const ready = (data: MasterRow[], nextCursor?: string): LoadState<MasterRow[]> => ({
  status: 'ready',
  data,
  ...(nextCursor === undefined ? {} : { nextCursor }),
});
const list = (state: LoadState<MasterRow[]>, config: EntityConfig = BRANDS) =>
  html(
    <MasterListView
      config={config}
      state={state}
      onOpen={noop}
      onMore={noop}
      loadingMore={false}
      moreFailed={false}
      onRetry={noop}
    />,
  );

describe('list states', () => {
  it('shows loading', () => {
    expect(list({ status: 'loading' })).toMatch(/role="status"[^>]*>Loading</);
  });
  it('shows an empty line', () => {
    expect(list(ready([]))).toContain('There are no brands to show.');
  });
  it('shows an error with a retry button for a failed call', () => {
    const out = list({ status: 'error', error: err('SERVER', 500) });
    expect(out).toContain('role="alert"');
    expect(out).toContain('Try again');
  });
  it('shows permission-denied for a 403, without a retry button', () => {
    const out = list({ status: 'error', error: err('FORBIDDEN', 403) });
    expect(out).toContain('You do not have access to this screen.');
    expect(out).not.toContain('Try again');
  });
  it('never shows the server text of an error', () => {
    const error = { ...err('SERVER', 500), message: 'secret server text' } as ApiError;
    expect(list({ status: 'error', error })).not.toContain('secret server text');
  });
  it('lists rows with an Open button, the status and Load more when a cursor exists', () => {
    const out = list(ready([BRAND], 'BRD-0001'));
    expect(out).toContain('Figaro');
    expect(out).toContain('aria-label="Open Figaro"');
    expect(out).toContain('2026-12-01 08:30 UTC');
    expect(out).toContain('Load more');
    expect(list(ready([BRAND]))).not.toContain('Load more');
  });
  it('reports a failed next page', () => {
    const out = html(
      <MasterListView
        config={BRANDS}
        state={ready([BRAND])}
        onOpen={noop}
        onMore={noop}
        loadingMore={false}
        moreFailed
      />,
    );
    expect(out).toContain('The next page could not be loaded.');
  });
});

describe('toolbar and detail', () => {
  it('offers the status filter and a New button only for a writable entity', () => {
    const on = html(<Toolbar config={BRANDS} status="active" onStatus={noop} onNew={noop} />);
    expect(on).toContain('New brand');
    expect(on).toContain('<option value="inactive">Inactive</option>');
    const off = html(
      <Toolbar config={{ ...BRANDS, writable: false }} status="all" onStatus={noop} onNew={noop} />,
    );
    expect(off).not.toContain('New brand');
  });
  it('shows Edit and Deactivate for an active record, Reactivate for an inactive one', () => {
    const detail = (row: MasterRow, config = BRANDS) =>
      html(<MasterDetail config={config} row={row} onEdit={noop} onToggle={noop} onClose={noop} />);
    const active = detail(BRAND);
    expect(active).toContain('Edit');
    expect(active).toContain('Deactivate');
    expect(active).toContain('Changed by');
    expect(detail({ ...BRAND, status: 'inactive' })).toContain('Reactivate');
  });
  it('shows no write action when the entity is read only', () => {
    const out = html(
      <MasterDetail
        config={{ ...BRANDS, writable: false }}
        row={BRAND}
        onEdit={noop}
        onToggle={noop}
        onClose={noop}
      />,
    );
    expect(out).not.toMatch(/Edit|Deactivate|Reactivate/);
    expect(out).toContain('Close detail');
  });
});

describe('form', () => {
  const form = (props: Partial<Parameters<typeof MasterForm>[0]> = {}) =>
    html(
      <MasterForm
        config={BRANDS}
        mode="create"
        values={initialValues(BRANDS)}
        errors={{}}
        busy={false}
        onChange={noop}
        onSubmit={noop}
        onCancel={noop}
        onReload={noop}
        {...props}
      />,
    );
  it('create shows the code, the name and an optional colour with labels above the fields', () => {
    const out = form();
    expect(out).toContain('>Code<');
    expect(out).toContain('>Name<');
    expect(out).toContain('Colour (optional)');
    expect(out).toContain('The code cannot be changed after the brand is created.');
  });
  it('edit shows the code as plain text and no code input', () => {
    const out = form({ mode: 'edit', row: BRAND, values: initialValues(BRANDS, BRAND) });
    expect(out).toContain('Code: ');
    expect(out).toContain('FIG');
    expect(out).not.toContain('id="field-code"');
    expect(out).toContain('id="field-name"');
  });
  it('shows a message under an invalid field and marks it invalid', () => {
    const out = form({ errors: { name: 'Enter a value.' } });
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('Enter a value.');
  });
  it('shows validation messages by field from the server, never the server text', () => {
    const error = err('VALIDATION', 400, [{ path: 'code', code: 'VALUE', message: 'raw server' }]);
    const placed = serverFieldErrors(BRANDS, error);
    expect(placed).toEqual({ code: 'This value is already in use.' });
    expect(form({ errors: placed, failure: error })).not.toContain('raw server');
  });
  it('shows the conflict prompt with a Reload button', () => {
    const out = form({ mode: 'edit', row: BRAND, failure: err('CONFLICT', 409) });
    expect(out).toContain(CONFLICT_TEXT);
    expect(out).toContain('Reload');
  });
  it('shows permission-denied text for a 403 on save', () => {
    expect(form({ failure: err('FORBIDDEN', 403) })).toContain('You are not allowed to do this.');
  });
  it('disables Save while a write is on its way', () => {
    expect(form({ busy: true })).toMatch(/<button type="submit" disabled=""[^>]*>Saving</);
  });
});

describe('confirm step', () => {
  const confirm = (row: MasterRow, failure?: ApiError) =>
    html(
      <ConfirmStep
        config={BRANDS}
        row={row}
        busy={false}
        failure={failure}
        onConfirm={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
  it('asks before deactivating, with no reason field', () => {
    const out = confirm(BRAND);
    expect(out).toContain('Deactivate brand?');
    expect(out).toContain('Cancel');
    expect(out).not.toContain('<input');
  });
  it('asks before reactivating', () => {
    expect(confirm({ ...BRAND, status: 'inactive' })).toContain('Reactivate brand?');
  });
  it('shows the conflict prompt and the other failures from the code', () => {
    expect(confirm(BRAND, err('CONFLICT', 409))).toContain('Reload');
    expect(confirm(BRAND, err('NETWORK', 0))).toContain('The server could not be reached.');
  });
});

describe('form rules', () => {
  it('checks the brand code, name and colour', () => {
    expect(checkValues(BRANDS, 'create', { code: '', name: '', colour: '' })).toEqual({
      code: 'Enter a value.',
      name: 'Enter a value.',
    });
    expect(checkValues(BRANDS, 'create', { code: 'a', name: 'x', colour: 'red' })).toEqual({
      code: 'Use 2 to 10 capital letters or digits.',
      colour: 'Use a colour such as #C8DC2E, or leave it empty.',
    });
    expect(checkValues(BRANDS, 'create', { code: ' fig ', name: ' Figaro ', colour: '' })).toEqual(
      {},
    );
    expect(
      checkValues(BRANDS, 'create', { code: 'FIG', name: 'x'.repeat(81), colour: '' }),
    ).toEqual({
      name: 'Use at most 80 characters.',
    });
  });
  it('does not check the permanent code on edit', () => {
    expect(checkValues(BRANDS, 'edit', { code: '', name: 'A', colour: '' })).toEqual({});
  });
  it('builds a create body from trimmed values and leaves out an empty optional field', () => {
    expect(createBody(BRANDS, { code: ' fig ', name: ' Figaro ', colour: '' })).toEqual({
      code: 'FIG',
      name: 'Figaro',
    });
  });
  it('builds an edit body with the row version and only the changed fields', () => {
    expect(editBody(BRANDS, BRAND, initialValues(BRANDS, BRAND))).toBeUndefined();
    expect(editBody(BRANDS, BRAND, { code: 'ZZ', name: 'Figaro 2', colour: '#C8DC2E' })).toEqual({
      row_version: 3,
      name: 'Figaro 2',
    });
    expect(editBody(BRANDS, BRAND, { code: 'FIG', name: 'Figaro', colour: '' })).toEqual({
      row_version: 3,
      colour: '',
    });
  });
  it('has a fixed message for the nothing-changed case and for each field code', () => {
    expect(NOTHING_CHANGED).toContain('Change at least one entry');
    expect(messageForField('REQUIRED')).toBe('Enter a value.');
    expect(messageForField('ANYTHING')).toBe('This entry is not valid.');
  });
  it('puts a problem that is not a form field into the form message', () => {
    const error = err('VALIDATION', 400, [{ path: '$', code: 'REQUIRED', message: 'x' }]);
    expect(serverFieldErrors(BRANDS, error)).toEqual({ $: 'Enter a value.' });
  });
  it('writeFailureText covers conflict, forbidden, not found, validation and a dead network', () => {
    expect(writeFailureText(err('CONFLICT', 409))).toBe(CONFLICT_TEXT);
    expect(writeFailureText(err('FORBIDDEN', 403))).toContain('not allowed');
    expect(writeFailureText(err('NOT_FOUND', 404))).toContain('no longer exists');
    expect(writeFailureText(err('VALIDATION', 400))).toContain('highlighted');
    expect(writeFailureText(err('TIMEOUT', 0))).toContain('could not be reached');
    expect(writeFailureText(err('SERVER', 500))).toBe('Something went wrong. Try again.');
  });
});

describe('entities and calls', () => {
  it('finds an entity by its nav item id', () => {
    expect(entityFor('brands')).toBe(BRANDS);
    expect(entityFor('nope')).toBeUndefined();
  });
  it('the master data calls use only the existing brand routes and methods', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
    const seen: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = ((url: string, init: RequestInit) => {
      seen.push(
        `${init.method ?? ''} ${url.replace(/^.*\/api\/v1/, '')} ${String(init.body ?? '')}`,
      );
      return Promise.resolve(new Response(JSON.stringify({ ok: true, data: [], meta: {} })));
    }) as typeof fetch;
    try {
      const api = masterApi('/brands');
      await api.list('active');
      await api.list('all', 'BRD-0005');
      await api.create({ code: 'FIG', name: 'Figaro' });
      await api.update('BRD-0001', { row_version: 3, name: 'F' });
      await api.transition('BRD-0001', 'deactivate', 3);
      await api.transition('BRD-0001', 'reactivate', 4);
    } finally {
      globalThis.fetch = original;
      vi.unstubAllEnvs();
    }
    expect(seen).toEqual([
      'GET /brands?page_size=25&status=active ',
      'GET /brands?page_size=25&status=all&cursor=BRD-0005 ',
      'POST /brands {"code":"FIG","name":"Figaro"}',
      'PATCH /brands/BRD-0001 {"row_version":3,"name":"F"}',
      'POST /brands/BRD-0001/deactivate {"row_version":3}',
      'POST /brands/BRD-0001/reactivate {"row_version":4}',
    ]);
  });
});
