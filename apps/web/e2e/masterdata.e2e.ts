import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Page, Route } from '@playwright/test';

// FS-30: the master data screens at 360, 768 and 1280 px: sign-in session, a list, create, edit, the
// deactivate confirm step (with the location reason), a conflict, a refused write, and a role without
// the capability. The API is mocked at the made-up origin of the production build (see fixtures.ts);
// nothing real is called. Screenshots go to test-results/ unless FS30_UPDATE_SCREENS=1 (Chromium only).
const UPDATE_SCREENS = process.env.FS30_UPDATE_SCREENS === '1';
const WIDTHS = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown> | undefined;
}

const stamp = {
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-12-01T08:30:00.000000Z',
};
const station = {
  id: 'STN-0001',
  name: 'Grill',
  certification_required: true,
  validity_months: 12,
  status: 'active',
  row_version: 3,
  updated_by_name: 'Ana',
  ...stamp,
};
const location = {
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
  status: 'active',
  row_version: 2,
  updated_by_name: 'Ana',
  ...stamp,
};

/** A small in-memory API: lists, create, update, transition. `failWith` makes the next write fail. */
async function mockApi(
  context: BrowserContext,
  options: { capabilities?: string[]; failWith?: { status: number; code: string } } = {},
): Promise<{ sent: Sent[]; meCalls: () => number }> {
  const sent: Sent[] = [];
  let me = 0;
  let failure = options.failWith;
  const caps = options.capabilities ?? ['PERM-061'];
  const rows: Record<string, Record<string, unknown>[]> = {
    '/stations': [station],
    '/locations': [location],
    '/regions': [],
    '/positions': [],
    '/programs': [],
    '/brands': [{ id: 'BRD-0001', name: 'Figaro', status: 'active', row_version: 1, ...stamp }],
  };
  const answer = (route: Route, status: number, payload: unknown) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': route.request().headers().origin ?? '',
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type, x-tdms-csrf',
        'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
      },
      body: JSON.stringify(payload),
    });
  await context.route(
    (url) => url.origin === SHELL_API_ORIGIN && url.pathname.startsWith('/api/v1/'),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.slice('/api/v1'.length);
      if (request.method() === 'OPTIONS') return answer(route, 204, null);
      if (path === '/auth/me') {
        me += 1;
        return answer(route, 200, {
          ok: true,
          data: {
            user: {
              user_id: 'USR-T',
              hr_employee_no: '9001',
              short_name: 'Test',
              role_code: 'admin',
            },
            must_change_password: false,
            capabilities: caps.map((perm) => ({ perm, scope: 'all' })),
          },
          meta: {},
        });
      }
      if (path.startsWith('/lookups/')) {
        const category = path.slice('/lookups/'.length);
        const items: Record<string, [string, string][]> = {
          location_type: [['store', 'Store']],
          visit_frequency: [['monthly', 'Monthly']],
          training_type: [['onboarding', 'Onboarding']],
        };
        return answer(route, 200, {
          ok: true,
          data: (items[category] ?? []).map(([value, label]) => ({
            id: value,
            category,
            value,
            label,
            sort_order: 1,
            is_system: false,
            is_active: true,
          })),
          meta: {},
        });
      }
      const segments = path.split('/');
      const entity = `/${segments[1] ?? ''}`;
      if (request.method() === 'GET') {
        return answer(route, 200, { ok: true, data: rows[entity] ?? [], meta: { page: {} } });
      }
      const body = request.postDataJSON() as Record<string, unknown> | undefined;
      sent.push({ method: request.method(), path, body });
      if (failure) {
        const { status, code } = failure;
        failure = undefined;
        return answer(route, status, {
          ok: false,
          error: { code, message: 'server text' },
          meta: {},
        });
      }
      const id = segments[2];
      const existing = rows[entity]?.find((r) => r.id === id);
      if (request.method() === 'POST' && id === undefined) {
        const created = {
          id: 'STN-0002',
          status: 'active',
          row_version: 1,
          updated_by_name: 'Test',
          ...stamp,
          ...body,
        };
        rows[entity] = [...(rows[entity] ?? []), created];
        return answer(route, 201, { ok: true, data: created, meta: {} });
      }
      if (existing) {
        const next = {
          ...existing,
          ...body,
          row_version: Number(existing.row_version) + 1,
          status:
            segments[3] === 'deactivate'
              ? 'inactive'
              : segments[3] === 'reactivate'
                ? 'active'
                : existing.status,
        };
        rows[entity] = (rows[entity] ?? []).map((r) => (r.id === id ? next : r));
        return answer(route, 200, { ok: true, data: next, meta: {} });
      }
      return answer(route, 404, {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'x' },
        meta: {},
      });
    },
  );
  return { sent, meCalls: () => me };
}

const main = (page: Page) => page.locator('main');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const { width, height } of WIDTHS) {
  test.describe(`master data at ${String(width)} px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light' });

    test('lists locations with the brand name and does not scroll sideways', async ({
      page,
      context,
    }, testInfo) => {
      await mockApi(context);
      await page.goto('/#/locations');
      await expect(page.locator('h1')).toHaveText('Locations');
      await expect(main(page)).toContainText('SM North');
      await expect(main(page)).toContainText('Figaro');
      await expect(main(page)).not.toContainText('BRD-0001');
      await noHorizontalScroll(page);
      if (testInfo.project.name === 'chromium') {
        await page.screenshot({
          path: UPDATE_SCREENS
            ? `../../docs/screens/fs-30/locations-${String(width)}.png`
            : testInfo.outputPath(`locations-${String(width)}.png`),
        });
      }
    });

    test('creates a station with typed values and shows the notice', async ({
      page,
      context,
    }, testInfo) => {
      const api = await mockApi(context);
      await page.goto('/#/stations');
      await button(page, 'New station').click();
      await page.getByLabel('Name').fill('Bar');
      await page.getByLabel('Certificate required').selectOption('true');
      // The validity rule (plan S1) is checked before the call.
      await button(page, 'Save').click();
      await expect(main(page)).toContainText('Enter the validity in months');
      expect(api.sent).toHaveLength(0);
      await page.getByLabel('Validity in months').fill('6');
      await noHorizontalScroll(page);
      if (testInfo.project.name === 'chromium') {
        await page.screenshot({
          path: UPDATE_SCREENS
            ? `../../docs/screens/fs-30/station-form-${String(width)}.png`
            : testInfo.outputPath(`station-form-${String(width)}.png`),
        });
      }
      await button(page, 'Save').click();
      await expect(main(page)).toContainText('The station was created.');
      expect(api.sent).toEqual([
        {
          method: 'POST',
          path: '/stations',
          body: { name: 'Bar', certification_required: true, validity_months: 6 },
        },
      ]);
      await expect(main(page)).toContainText('Bar');
    });

    test('edits a station and sends only the changed field with row_version', async ({
      page,
      context,
    }) => {
      const api = await mockApi(context);
      await page.goto('/#/stations');
      await button(page, 'Open Grill').click();
      await button(page, 'Edit').click();
      await page.getByLabel('Validity in months').fill('24');
      await button(page, 'Save').click();
      await expect(main(page)).toContainText('The station was saved.');
      expect(api.sent[0]).toEqual({
        method: 'PATCH',
        path: '/stations/STN-0001',
        body: { row_version: 3, validity_months: 24 },
      });
    });

    test('a stale row_version shows the reload prompt and Reload reloads the list', async ({
      page,
      context,
    }) => {
      await mockApi(context, { failWith: { status: 409, code: 'CONFLICT' } });
      await page.goto('/#/stations');
      await button(page, 'Open Grill').click();
      await button(page, 'Edit').click();
      await page.getByLabel('Validity in months').fill('18');
      await button(page, 'Save').click();
      await expect(main(page)).toContainText('This record was changed by someone else.');
      await expect(main(page)).not.toContainText('server text');
      await button(page, 'Reload').click();
      await expect(main(page)).not.toContainText('This record was changed by someone else.');
      await expect(main(page)).toContainText('Grill');
    });

    test('a refused write (403) shows a fixed text and reads the capability list again', async ({
      page,
      context,
    }) => {
      const api = await mockApi(context, { failWith: { status: 403, code: 'FORBIDDEN' } });
      await page.goto('/#/stations');
      await button(page, 'Open Grill').click();
      await button(page, 'Edit').click();
      await page.getByLabel('Validity in months').fill('18');
      const before = api.meCalls();
      await button(page, 'Save').click();
      await expect(main(page)).toContainText('You are not allowed to do this.');
      await expect(main(page)).not.toContainText('server text');
      await expect.poll(() => api.meCalls()).toBeGreaterThan(before);
    });

    test('deactivating a location asks for a reason and sends it', async ({ page, context }) => {
      const api = await mockApi(context);
      await page.goto('/#/locations');
      await button(page, 'Open SM North').click();
      await button(page, 'Deactivate').click();
      await button(page, 'Deactivate').click();
      await expect(main(page)).toContainText('Enter the reason.');
      expect(api.sent).toHaveLength(0);
      await page.getByLabel('Reason').fill('Store closed');
      await button(page, 'Deactivate').click();
      await expect(main(page)).toContainText('The location was deactivated.');
      expect(api.sent[0]).toEqual({
        method: 'POST',
        path: '/locations/LOC-0001/deactivate',
        body: { row_version: 2, reason: 'Store closed' },
      });
    });

    test('a role without PERM-061 sees no master data item and a denied page', async ({
      page,
      context,
    }) => {
      await mockApi(context, { capabilities: [] });
      await page.goto('/#/stations');
      await expect(main(page)).toContainText('You do not have access to this screen.');
      await expect(page.locator('a[href="#/stations"]')).toHaveCount(0);
      await expect(page.locator('a[href="#/locations"]')).toHaveCount(0);
      await noHorizontalScroll(page);
    });
  });
}
