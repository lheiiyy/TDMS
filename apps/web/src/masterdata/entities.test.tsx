// FS-30 PR 2: the five entities on the pattern (regions, locations, positions, stations, programs).
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import type { ApiError } from '../auth/client';
import { ENTITIES, entityFor, LOCATIONS, POSITIONS, PROGRAMS, REGIONS, STATIONS } from './entities';
import {
  checkValues,
  createBody,
  editBody,
  initialValues,
  reasonProblem,
  rowText,
  serverFieldErrors,
} from './formRules';
import { ConfirmStep, displayValue, MasterDetail, MasterForm, MasterListView } from './MasterViews';
import type { EntityConfig, MasterRow, OptionsByField } from './types';

const noop = () => undefined;
const html = (element: ReactElement) => renderToString(element);
const err = (code: string, status: number, fields?: ApiError['fields']): ApiError =>
  ({ code, status, ...(fields ? { fields } : {}) }) as ApiError;
const base = {
  status: 'active',
  row_version: 4,
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-12-01T08:30:00.123456Z',
  updated_by_name: 'Ana',
};
const LOADED: OptionsByField = {
  brand_id: [{ value: 'BRD-0001', label: 'Figaro' }],
  region_id: [{ value: 'REG-0001', label: 'Metro' }],
  location_type: [{ value: 'store', label: 'Store' }],
  visit_frequency: [{ value: 'monthly', label: 'Monthly' }],
  training_type: [{ value: 'onboarding', label: 'Onboarding' }],
};
const LOCATION: MasterRow = {
  ...base,
  id: 'LOC-0001',
  name: 'SM North',
  brand_id: 'BRD-0001',
  location_type: 'store',
  region_id: null,
  date_opened: '2025-01-15',
  date_closed: null,
  visit_frequency: 'monthly',
  ownership_type: null,
  address: null,
};
const STATION: MasterRow = {
  ...base,
  id: 'STN-0001',
  name: 'Grill',
  certification_required: true,
  validity_months: 12,
};
const PROGRAM: MasterRow = {
  ...base,
  id: 'PRG-0001',
  name: 'Crew start',
  training_type: 'onboarding',
  duration_days: 5,
  has_post_test: false,
};
const POSITION: MasterRow = {
  ...base,
  id: 'POS-0001',
  name: 'Cook',
  level: 'staff',
  requires_ho_techval: true,
};

describe('the entity configs', () => {
  it('lists the six entities, each reachable by its nav id and API path', () => {
    expect(ENTITIES.map((e) => e.id)).toEqual([
      'brands',
      'regions',
      'locations',
      'positions',
      'stations',
      'programs',
    ]);
    for (const entity of ENTITIES) {
      expect(entityFor(entity.id)).toBe(entity);
      expect(entity.path).toBe(`/${entity.id}`);
      expect(entity.writable).toBe(true);
      for (const column of entity.columns)
        expect(entity.fields.some((f) => f.name === column.name)).toBe(true);
    }
  });
});

describe.each<[EntityConfig, MasterRow | undefined]>([
  [REGIONS, { ...base, id: 'REG-0001', name: 'Metro' }],
  [LOCATIONS, LOCATION],
  [POSITIONS, POSITION],
  [STATIONS, STATION],
  [PROGRAMS, PROGRAM],
])('screen states of %s', (config, row) => {
  const state = (data: MasterRow[]) => ({ status: 'ready' as const, data });
  const list = (s: Parameters<typeof MasterListView>[0]['state']) =>
    html(
      <MasterListView
        config={config}
        state={s}
        options={LOADED}
        onOpen={noop}
        onMore={noop}
        loadingMore={false}
        moreFailed={false}
      />,
    );
  it('shows loading, empty, error and permission-denied', () => {
    expect(list({ status: 'loading' })).toContain('Loading');
    expect(list(state([]))).toContain(`There are no ${config.title.toLowerCase()} to show.`);
    const error = (code: string, status: number) =>
      list({ status: 'error', error: { code, status } as ApiError });
    expect(error('SERVER', 500)).toContain('Try again');
    expect(error('FORBIDDEN', 403)).toContain('You do not have access to this screen.');
  });
  it('lists a row and shows its detail with the actions', () => {
    expect(list(state([row!]))).toContain(`aria-label="Open ${String(row!.name)}"`);
    const detail = html(
      <MasterDetail
        config={config}
        row={row!}
        options={LOADED}
        onEdit={noop}
        onToggle={noop}
        onClose={noop}
      />,
    );
    expect(detail).toContain('Edit');
    expect(detail).toContain('Deactivate');
  });
  it('renders the create form with a labelled control for each field', () => {
    const out = html(
      <MasterForm
        config={config}
        mode="create"
        values={initialValues(config)}
        errors={{}}
        busy={false}
        options={LOADED}
        onChange={noop}
        onSubmit={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
    for (const field of config.fields) expect(out).toContain(`id="field-${field.name}"`);
    expect(out).toContain('Save');
  });
});

describe('select and display values', () => {
  it('shows the name of a brand, a lookup value and a Yes or No, and None for no region', () => {
    const out = html(
      <MasterListView
        config={LOCATIONS}
        state={{ status: 'ready', data: [LOCATION] }}
        options={LOADED}
        onOpen={noop}
        onMore={noop}
        loadingMore={false}
        moreFailed={false}
      />,
    );
    expect(out).toContain('Figaro');
    expect(out).toContain('Store');
    expect(out).toContain('None');
    expect(displayValue(STATIONS.fields[1], true, {})).toBe('Yes');
    expect(displayValue(PROGRAMS.fields[3], false, {})).toBe('No');
    expect(displayValue(LOCATIONS.fields[1], 'BRD-0009', LOADED)).toBe('BRD-0009');
  });
  it('shows the select as loading until the choices arrive, and a failure message', () => {
    const form = (optionsState: 'loading' | 'error') =>
      html(
        <MasterForm
          config={LOCATIONS}
          mode="create"
          values={initialValues(LOCATIONS)}
          errors={{}}
          busy={false}
          options={{}}
          optionsState={optionsState}
          onChange={noop}
          onSubmit={noop}
          onCancel={noop}
          onReload={noop}
        />,
      );
    expect(form('loading')).toContain('disabled');
    expect(form('error')).toContain('could not be loaded');
  });
  it('keeps the stored choice selectable when it is no longer an active one', () => {
    const out = html(
      <MasterForm
        config={LOCATIONS}
        mode="edit"
        row={LOCATION}
        values={{ ...initialValues(LOCATIONS, LOCATION), brand_id: 'BRD-0042' }}
        errors={{}}
        busy={false}
        options={LOADED}
        onChange={noop}
        onSubmit={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
    expect(out).toContain('value="BRD-0042"');
  });
});

describe('form rules of the new kinds', () => {
  it('maps stored values to form text', () => {
    expect(rowText(STATIONS.fields[1]!, true)).toBe('true');
    expect(rowText(STATIONS.fields[2]!, 12)).toBe('12');
    expect(rowText(STATIONS.fields[2]!, null)).toBe('');
    expect(initialValues(STATIONS).certification_required).toBe('false');
  });
  it('checks a whole number within its range', () => {
    const ok = { ...initialValues(PROGRAMS), name: 'X', training_type: 'onboarding' };
    expect(checkValues(PROGRAMS, 'create', { ...ok, duration_days: '5' })).toEqual({});
    for (const bad of ['0', '3651', '1.5', 'abc', '']) {
      expect(
        checkValues(PROGRAMS, 'create', { ...ok, duration_days: bad }).duration_days,
      ).toBeDefined();
    }
  });
  it('checks a real calendar date', () => {
    const v = {
      ...initialValues(LOCATIONS),
      name: 'A',
      brand_id: 'BRD-0001',
      location_type: 'store',
    };
    expect(
      checkValues(LOCATIONS, 'create', { ...v, date_opened: '2025-02-29' }).date_opened,
    ).toBeDefined();
    expect(checkValues(LOCATIONS, 'create', { ...v, date_opened: '2024-02-29' })).toEqual({});
  });
  it('requires validity with a certificate and none without (plan S1)', () => {
    const v = { ...initialValues(STATIONS), name: 'Grill' };
    expect(
      checkValues(STATIONS, 'create', { ...v, certification_required: 'true' }).validity_months,
    ).toBeDefined();
    expect(
      checkValues(STATIONS, 'create', {
        ...v,
        certification_required: 'true',
        validity_months: '12',
      }),
    ).toEqual({});
    expect(
      checkValues(STATIONS, 'create', { ...v, validity_months: '6' }).validity_months,
    ).toBeDefined();
    expect(checkValues(STATIONS, 'create', v)).toEqual({});
  });
  it('rejects a closing date before the opening date', () => {
    const v = {
      ...initialValues(LOCATIONS),
      name: 'A',
      brand_id: 'BRD-0001',
      location_type: 'store',
      date_opened: '2025-05-01',
      date_closed: '2025-04-01',
    };
    expect(checkValues(LOCATIONS, 'create', v).date_closed).toBeDefined();
  });
  it('builds a typed create body and leaves empty optional fields out', () => {
    expect(
      createBody(STATIONS, {
        name: ' Grill ',
        certification_required: 'true',
        validity_months: '12',
      }),
    ).toEqual({ name: 'Grill', certification_required: true, validity_months: 12 });
    expect(
      createBody(STATIONS, { name: 'Bar', certification_required: 'false', validity_months: '' }),
    ).toEqual({
      name: 'Bar',
      certification_required: false,
    });
  });
  it('sends null for a cleared nullable field and the typed value for a changed one', () => {
    const values = {
      ...initialValues(LOCATIONS, LOCATION),
      visit_frequency: '',
      address: 'Main road',
    };
    expect(editBody(LOCATIONS, LOCATION, values)).toEqual({
      row_version: 4,
      visit_frequency: null,
      address: 'Main road',
    });
    const station = { ...initialValues(STATIONS, STATION), validity_months: '24' };
    expect(editBody(STATIONS, STATION, station)).toEqual({ row_version: 4, validity_months: 24 });
    const toggled = { ...initialValues(POSITIONS, POSITION), requires_ho_techval: 'false' };
    expect(editBody(POSITIONS, POSITION, toggled)).toEqual({
      row_version: 4,
      requires_ho_techval: false,
    });
    expect(editBody(PROGRAMS, PROGRAM, initialValues(PROGRAMS, PROGRAM))).toBeUndefined();
  });
  it('places a server problem on a select or a reason', () => {
    const error = err('VALIDATION', 422, [{ path: 'brand_id', code: 'VALUE', message: 'raw' }]);
    expect(serverFieldErrors(LOCATIONS, error).brand_id).toBeDefined();
    const reason = err('VALIDATION', 422, [{ path: 'reason', code: 'REQUIRED', message: 'raw' }]);
    expect(serverFieldErrors(LOCATIONS, reason).reason).toBeDefined();
    expect(serverFieldErrors(REGIONS, reason).$).toBeDefined();
  });
});

describe('the reason of a location deactivation (WF-011)', () => {
  const confirm = (config: EntityConfig, row: MasterRow, withReason: boolean) =>
    html(
      <ConfirmStep
        config={config}
        row={row}
        busy={false}
        errors={{ reason: 'Enter the reason.' }}
        reason=""
        onReason={withReason ? noop : undefined}
        onConfirm={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
  it('asks for a reason only where the API requires one, and shows its message', () => {
    expect(confirm(LOCATIONS, LOCATION, true)).toContain('id="field-reason"');
    expect(confirm(LOCATIONS, LOCATION, true)).toContain('Enter the reason.');
    expect(confirm(STATIONS, STATION, false)).not.toContain('field-reason');
  });
  it('does not ask for a reason on a reactivation', () => {
    expect(confirm(LOCATIONS, { ...LOCATION, status: 'inactive' }, true)).not.toContain(
      'field-reason',
    );
  });
  it('checks the reason: required, trimmed, at most 500 characters', () => {
    expect(reasonProblem('  ')).toBeDefined();
    expect(reasonProblem('x'.repeat(501))).toBeDefined();
    expect(reasonProblem('Closed for good')).toBeUndefined();
  });
  it('shows a field message of a failed reactivation (a taken name) in the confirm step', () => {
    const out = html(
      <ConfirmStep
        config={LOCATIONS}
        row={{ ...LOCATION, status: 'inactive' }}
        busy={false}
        failure={{ code: 'VALIDATION', status: 422 } as ApiError}
        errors={{ name: 'This value is already in use.' }}
        onConfirm={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
    expect(out).toContain('This value is already in use.');
  });
});
