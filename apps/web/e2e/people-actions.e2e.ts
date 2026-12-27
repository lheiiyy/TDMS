import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Route } from '@playwright/test';

// FS-39 PR 2: person create with the match prompt, merge by confirmation and the deactivation
// screens at 375, 768 and 1280 px. The API is mocked at the made-up origin of the production build
// (see fixtures.ts); nothing real is called. Synthetic data only. Screenshots go to test-results/
// unless FS39_UPDATE_SCREENS=1 (docs/screens/fs-39/).
const UPDATE_SCREENS = process.env.FS39_UPDATE_SCREENS === '1';
const WIDTHS = [
  { width: 375, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

const persons = [1, 2, 3].map((n) => ({
  id: `PER-00000${String(n)}`,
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
  id: `EMP-00000${String(i + 1)}`,
  person_id: p.id,
  hr_employee_no: `TEST-000${String(i + 1)}`,
  location_id: 'LOC-1',
  position_id: 'POS-1',
  employment_type: null,
  agency_name: null,
  status: 'active',
  date_hired: '2026-01-05',
  regularization_date: null,
  date_separated: null,
  row_version: 1,
}));
const pending = {
  id: 'APR-000001',
  kind: 'EMPLOYEE_DEACTIVATION',
  subject_type: 'employees',
  subject_id: 'EMP-000002',
  requested_by: 'USR-OTHER',
  status: 'pending',
  decided_by: null,
  decided_at: null,
  remark: null,
  row_version: 1,
  created_at: '2026-12-01T08:00:00.000Z',
};

async function mockApi(context: BrowserContext, calls: string[]): Promise<void> {
  const cors = (route: Route) => ({
    'access-control-allow-origin': route.request().headers().origin ?? '',
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'content-type, x-tdms-csrf',
  });
  const answer = (route: Route, status: number, payload: unknown) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: cors(route),
      body: JSON.stringify(payload),
    });
  // The Admin list of the fixture plus the write permissions this screen needs.
  await context.route(`${SHELL_API_ORIGIN}/api/v1/auth/me`, (route) =>
    answer(route, 200, {
      ok: true,
      data: {
        user: {
          user_id: 'USR-TEST',
          hr_employee_no: '9001',
          short_name: 'Test Admin',
          role_code: 'ADMIN',
        },
        must_change_password: false,
        capabilities: [
          'PERM-110',
          'PERM-112',
          'PERM-113',
          'PERM-118',
          'PERM-061',
          'PERM-114',
          'PERM-115',
          'PERM-100',
        ].map((perm) => ({ perm, scope: 'all' })),
      },
      meta: {},
    }),
  );
  await context.route(
    (url) => url.origin === SHELL_API_ORIGIN && url.pathname !== '/api/v1/auth/me',
    async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return answer(route, 200, { ok: true, data: null });
      const path = new URL(request.url()).pathname.replace('/api/v1', '');
      const method = request.method();
      if (method !== 'GET') calls.push(`${method} ${path}`);
      const ok = (data: unknown, status = 200) =>
        answer(route, status, { ok: true, data, meta: { page: {} } });
      const fail = (status: number, code: string) =>
        answer(route, status, { ok: false, error: { code, message: 'x' }, meta: {} });
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      if (method === 'GET') {
        if (path === '/employees') return ok(employees);
        if (path === '/persons') return ok(persons);
        if (path === '/locations') return ok([{ id: 'LOC-1', name: 'Test Store One' }]);
        if (path === '/positions') return ok([{ id: 'POS-1', name: 'Test Position' }]);
        if (path === '/approvals') return ok([pending]);
        const person = /^\/persons\/(PER-\d+)$/.exec(path);
        if (person)
          return ok(
            person[1] === 'PER-000009'
              ? { ...persons[0], id: 'PER-000009', last_name: 'Person 009' }
              : persons.find((p) => p.id === person[1]),
          );
        const employee = /^\/employees\/(EMP-\d+)$/.exec(path);
        if (employee)
          return ok({ ...employees.find((e) => e.id === employee[1]), assignments: [] });
        return fail(404, 'NOT_FOUND');
      }
      if (path === '/persons' && method === 'POST') {
        if (body.confirm_not_duplicate !== true) return fail(409, 'CONFLICT');
        return ok({ ...persons[0], id: 'PER-000009', last_name: 'Person 009' }, 201);
      }
      if (path === '/persons/duplicate-check') {
        // Like the real answer: names, the active flag and the version only.
        const { id, first_name, middle_name, last_name, suffix, is_active, row_version } =
          persons[0];
        const match = { id, first_name, middle_name, last_name, suffix, is_active, row_version };
        return ok({ possible_matches: [match] });
      }
      if (/\/merge$/.test(path)) {
        const preview = {
          merged: body.confirm === true,
          from: { ...persons[1], mobile: undefined },
          into: { ...persons[0], mobile: undefined },
          moves: { employee: false, user: false },
        };
        return ok(preview);
      }
      if (path === '/deactivations') return ok({ ...pending, requested_by: 'USR-TEST' }, 201);
      if (/\/withdraw$/.test(path)) return ok({ ...pending, status: 'withdrawn' });
      if (/\/decision$/.test(path)) return ok({ ...pending, status: body.decision });
      return fail(404, 'NOT_FOUND');
    },
  );
}

for (const size of WIDTHS) {
  test(`People actions at ${String(size.width)} px`, async ({ page, context }) => {
    const calls: string[] = [];
    await page.setViewportSize(size);
    await mockApi(context, calls);
    const dir = UPDATE_SCREENS ? '../../docs/screens/fs-39' : 'test-results';
    const noOverflow = async () => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    };
    await page.goto('/#/people');

    // Create a person: the duplicate prompt shows the match, then the reason is confirmed.
    await page.getByRole('button', { name: 'New person' }).click();
    await page.getByLabel('First name').fill('Test');
    await page.getByLabel('Last name').fill('Person 001');
    await page.getByLabel('Mobile').fill('09000000010');
    await page.getByRole('button', { name: 'Create person' }).click();
    await expect(page.getByRole('heading', { name: 'Possible duplicate' })).toBeVisible();
    await expect(page.getByText('PER-000001 · Active')).toBeVisible();
    // The prompt takes the focus and is on the screen, also on a phone.
    await expect(page.getByRole('heading', { name: 'Possible duplicate' })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Possible duplicate' })).toBeInViewport();
    await expect(page.getByText('PER-000001 · Active')).toBeInViewport();
    // An edit of a checked field withdraws the prompt; the new values are checked again (D006).
    await page.getByLabel('Mobile').fill('09000000019');
    await expect(page.getByRole('button', { name: 'This is a different person' })).toHaveCount(0);
    await page.getByLabel('Mobile').fill('09000000010');
    await page.getByRole('button', { name: 'Create person' }).click();
    await expect(page.getByRole('heading', { name: 'Possible duplicate' })).toBeFocused();
    await noOverflow();
    await page.screenshot({ path: `${dir}/match-prompt-${String(size.width)}.png` });
    await page.getByRole('button', { name: 'This is a different person' }).click();
    await expect(page.getByText('Enter a reason.')).toBeVisible();
    await page.getByLabel('Why is this a different person?').fill('Different birth date');
    await page.getByRole('button', { name: 'This is a different person' }).click();
    await expect(page.getByRole('heading', { name: 'Test Person 009' })).toBeVisible();
    expect(calls.filter((c) => c === 'POST /persons')).toHaveLength(3);

    // Merge by confirmation: preview first, the confirm needs a reason.
    await page.getByRole('button', { name: 'Back to the list' }).click();
    await page
      .getByRole('button', { name: /Test Person 002/ })
      .locator('visible=true')
      .first()
      .click();
    await page.getByRole('button', { name: 'Open the person record' }).click();
    await page.getByRole('button', { name: 'Merge into another person' }).click();
    await page.getByLabel('Person ID to keep').fill('PER-000001');
    await page.getByRole('button', { name: 'Preview the merge' }).click();
    await expect(page.getByText('No employee record or user account moves.')).toBeVisible();
    await noOverflow();
    await page.screenshot({ path: `${dir}/merge-${String(size.width)}.png` });
    await page.getByRole('button', { name: 'Confirm the merge' }).click();
    await expect(page.getByText('Enter a reason.')).toBeVisible();
    await page.getByLabel('Reason for the merge').fill('Same person');
    await page.getByRole('button', { name: 'Confirm the merge' }).click();
    await expect(page.getByRole('button', { name: 'Edit person' })).toBeVisible();

    // Deactivation request and withdraw from the profile (Back from the person returns to the profile).
    await page.getByRole('button', { name: 'Back to the list' }).click();
    await page.getByRole('button', { name: 'Back to the list' }).click();
    await page
      .getByRole('button', { name: /Test Person 001/ })
      .locator('visible=true')
      .first()
      .click();
    await page.getByLabel('Reason', { exact: true }).fill('Resigned');
    await page.getByRole('button', { name: 'Send the request' }).click();
    await expect(page.getByText('You cannot approve your own request.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve deactivation' })).toHaveCount(0);
    await page.getByLabel('Reason to withdraw').fill('Entered by mistake');
    await page.getByRole('button', { name: 'Withdraw the request' }).click();
    await expect(page.getByText('The request was withdrawn.')).toBeVisible();

    // The Admin decision on another person's request, with a remark.
    await page.getByRole('button', { name: 'Back to the list' }).click();
    await page.getByRole('button', { name: 'Deactivations' }).click();
    await expect(page.getByText('Employee EMP-000002')).toBeVisible();
    await noOverflow();
    await page.screenshot({ path: `${dir}/deactivations-${String(size.width)}.png` });
    await page.getByRole('button', { name: 'Approve deactivation' }).click();
    await expect(page.getByText('Enter a remark.')).toBeVisible();
    await page.getByLabel('Remark (required)').fill('Confirmed with HR');
    await page.getByRole('button', { name: 'Approve deactivation' }).click();
    expect(calls).toContain('POST /approvals/APR-000001/decision');
  });
}
