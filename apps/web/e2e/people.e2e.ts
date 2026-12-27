import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Route } from '@playwright/test';

// FS-39 PR 1: the People screen (employee list and profile) at 375, 768 and 1280 px. The API is mocked
// at the made-up origin of the production build (see fixtures.ts); nothing real is called. Synthetic
// data only. Screenshots go to test-results/ unless FS39_UPDATE_SCREENS=1 (docs/screens/fs-39/).
const UPDATE_SCREENS = process.env.FS39_UPDATE_SCREENS === '1';
const WIDTHS = [
  { width: 375, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

const persons = [1, 2, 3].map((n) => ({
  id: `PER-${String(n)}`,
  first_name: 'Test',
  middle_name: null,
  last_name: `Person ${String(n).padStart(3, '0')}`,
  suffix: null,
  mobile: `090000000${String(n)}0`,
  birth_date: '2000-01-01',
  is_active: true,
  merged_into_id: null,
  row_version: 1,
}));
const employees = persons.map((p, i) => ({
  id: `EMP-${String(i + 1)}`,
  person_id: p.id,
  hr_employee_no: `TEST-000${String(i + 1)}`,
  location_id: i === 2 ? 'LOC-2' : 'LOC-1',
  position_id: 'POS-1',
  employment_type: null,
  agency_name: null,
  status: i === 2 ? 'deactivated' : 'active',
  date_hired: '2026-01-05',
  regularization_date: null,
  date_separated: null,
  row_version: 1,
}));

async function mockApi(context: BrowserContext): Promise<void> {
  const answer = (route: Route, status: number, payload: unknown) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': route.request().headers().origin ?? '',
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type, x-tdms-csrf',
      },
      body: JSON.stringify(payload),
    });
  await context.route(
    (url) => url.origin === SHELL_API_ORIGIN && url.pathname !== '/api/v1/auth/me',
    async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return answer(route, 200, { ok: true, data: null });
      const requestUrl = new URL(request.url());
      const path = requestUrl.pathname.replace('/api/v1', '');
      // Like the real list routes: an unknown query key is refused.
      const allowed =
        path === '/locations' || path === '/positions'
          ? ['status', 'page_size', 'cursor']
          : ['include_inactive', 'page_size', 'cursor'];
      for (const key of requestUrl.searchParams.keys()) {
        if (!allowed.includes(key))
          return answer(route, 400, {
            ok: false,
            error: { code: 'UNKNOWN_FIELD', message: 'Unknown field.' },
          });
      }
      const ok = (data: unknown) => answer(route, 200, { ok: true, data, meta: { page: {} } });
      if (path === '/employees') return ok(employees);
      if (path === '/persons') return ok(persons);
      if (path === '/locations')
        return ok([
          { id: 'LOC-1', name: 'Test Store One' },
          { id: 'LOC-2', name: 'Test Store Two' },
        ]);
      if (path === '/positions') return ok([{ id: 'POS-1', name: 'Test Position' }]);
      const employee = /^\/employees\/(EMP-\d)$/.exec(path);
      if (employee) {
        const row = employees.find((e) => e.id === employee[1]);
        return row
          ? ok({
              ...row,
              assignments: [
                {
                  id: 'ASG-1',
                  location_id: row.location_id,
                  position_id: 'POS-1',
                  effective_from: '2026-01-05',
                  effective_to: null,
                  reason: null,
                },
              ],
            })
          : answer(route, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'x' }, meta: {} });
      }
      const person = /^\/persons\/(PER-\d)$/.exec(path);
      if (person) return ok(persons.find((p) => p.id === person[1]));
      return answer(route, 404, {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'x' },
        meta: {},
      });
    },
  );
}

for (const size of WIDTHS) {
  test(`People list and profile at ${String(size.width)} px`, async ({ page, context }) => {
    await page.setViewportSize(size);
    await mockApi(context);
    await page.goto('/#/people');
    await expect(page.getByRole('heading', { name: 'People', level: 1 })).toBeVisible();
    await expect(page.getByText('Showing 3 of 3 loaded.')).toBeVisible();
    await expect(page.getByText('Test Person 001').locator('visible=true').first()).toBeVisible();
    // No horizontal scroll of the page, whatever the width.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const dir = UPDATE_SCREENS ? '../../docs/screens/fs-39' : 'test-results';
    await page.screenshot({ path: `${dir}/people-list-${String(size.width)}.png` });

    // Search and status filter work on the loaded rows.
    await page.getByLabel('Search name or HR number').fill('person 002');
    await expect(page.getByText('Showing 1 of 3 loaded.')).toBeVisible();
    await page.getByLabel('Search name or HR number').fill('');
    await page.getByLabel('Status').selectOption('deactivated');
    await expect(page.getByText('Showing 1 of 3 loaded.')).toBeVisible();
    await page.getByLabel('Status').selectOption('all');

    // Open a profile by keyboard-reachable button; values are masked until Show.
    const openButton = page
      .getByRole('button', { name: /Test Person 001/ })
      .locator('visible=true')
      .first();
    await openButton.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Employment' })).toBeVisible();
    // Focus moves to the profile heading on open.
    await expect(page.getByRole('heading', { name: 'Test Person 001', level: 2 })).toBeFocused();
    await expect(page.getByTestId('value-Mobile')).not.toContainText('0900');
    await page.getByRole('button', { name: 'Show Mobile' }).click();
    await expect(page.getByTestId('value-Mobile')).toContainText('0900');
    await page.getByRole('button', { name: 'Hide Mobile' }).click();
    await expect(page.getByTestId('value-Mobile')).not.toContainText('0900');
    expect(page.url()).not.toContain('0900');
    const stored = await page.evaluate(
      () => JSON.stringify(localStorage) + JSON.stringify(sessionStorage),
    );
    expect(stored).not.toContain('Test Person');
    expect(stored).not.toContain('0900');
    const overflow2 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow2).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${dir}/people-profile-${String(size.width)}.png` });
    await page.getByRole('button', { name: 'Back to the list' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Showing 3 of 3 loaded.')).toBeVisible();
    // Focus returns to the row that was opened.
    await expect(
      page
        .getByRole('button', { name: /Test Person 001/ })
        .locator('visible=true')
        .first(),
    ).toBeFocused();
  });
}
