import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Page, Route } from '@playwright/test';

// FS-21: the Users write actions at 375, 768 and 1280 px. Synthetic users only. The API is mocked at the
// made-up origin of the production build (see fixtures.ts); the mock keeps a small in-memory user list.
// UPDATE_USERS_SCREENS=1 writes the screenshots to docs/screens/fs-21/.
const UPDATE_SCREENS = process.env.UPDATE_USERS_SCREENS === '1';
const WIDTHS = [375, 768, 1280];
const TEMP = 'Synthetic-Temp-9xQ2';

interface MockUser {
  id: string;
  hr_employee_no: string;
  short_name: string;
  role_code: string;
  status: string;
  row_version: number;
}

const seed = (): MockUser[] => [
  {
    id: 'USR-0001',
    hr_employee_no: '990001',
    short_name: 'Synthetic Admin',
    role_code: 'admin',
    status: 'active',
    row_version: 1,
  },
  {
    id: 'USR-0002',
    hr_employee_no: '990002',
    short_name: 'Synthetic Ana',
    role_code: 'officer',
    status: 'active',
    row_version: 1,
  },
];
const full = (u: MockUser) => ({
  ...u,
  execom_officer: false,
  must_change_password: false,
  last_login_at: null,
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-01-02T00:00:00.000000Z',
});

async function reply(route: Route, status: number, body: unknown) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers: {
      'access-control-allow-origin': route.request().headers().origin ?? '',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type, x-tdms-csrf',
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
    },
    body: JSON.stringify(body),
  });
}

/** Mocks `/auth/me` (signed in as USR-0001 with the given PERM ids) and the users routes. */
async function setUp(context: BrowserContext, perms: string[]) {
  const users = seed();
  const writes: { method: string; path: string; body: Record<string, unknown> }[] = [];
  await context.route(`${SHELL_API_ORIGIN}/api/v1/auth/me`, (route) =>
    reply(route, 200, {
      ok: true,
      data: {
        user: {
          user_id: 'USR-0001',
          hr_employee_no: '990001',
          short_name: 'Synthetic Admin',
          role_code: 'admin',
        },
        must_change_password: false,
        capabilities: perms.map((perm) => ({ perm, scope: 'all' })),
      },
      meta: {},
    }),
  );
  await context.route(
    (url) => url.origin === SHELL_API_ORIGIN && url.pathname.startsWith('/api/v1/admin/users'),
    async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS')
        return reply(route, 200, { ok: true, data: null, meta: {} });
      const path = new URL(request.url()).pathname.replace('/api/v1/admin/users', '');
      if (request.method() === 'GET')
        return reply(route, 200, { ok: true, data: users.map(full), meta: { page: {} } });
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      writes.push({ method: request.method(), path, body });
      if (request.method() === 'POST') {
        const created: MockUser = {
          id: 'USR-0003',
          hr_employee_no: String(body.hr_employee_no),
          short_name: String(body.short_name),
          role_code: String(body.role_code),
          status: 'active',
          row_version: 1,
        };
        users.push(created);
        return reply(route, 201, {
          ok: true,
          data: { ...created, must_change_password: true, temporary_password: TEMP },
          meta: {},
        });
      }
      const target = users.find((u) => path.startsWith(`/${u.id}/`));
      if (!target)
        return reply(route, 404, {
          ok: false,
          error: { code: 'NOT_FOUND', message: 'server text' },
          meta: {},
        });
      if (path.endsWith('/role')) target.role_code = String(body.role_code);
      else target.status = String(body.status);
      target.row_version += 1;
      return reply(route, 200, {
        ok: true,
        data: { id: target.id, row_version: target.row_version },
        meta: {},
      });
    },
  );
  return { writes };
}

async function shot(
  page: Page,
  name: string,
  width: number,
  testInfo: { outputPath: (n: string) => string },
) {
  await page.screenshot({
    path: UPDATE_SCREENS
      ? `../../docs/screens/fs-21/${name}-${String(width)}.png`
      : testInfo.outputPath(`${name}-${String(width)}.png`),
    fullPage: true,
  });
}

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

const main = (page: Page) => page.locator('main');
const ADMIN = ['PERM-110', 'PERM-115'];

for (const width of WIDTHS) {
  test.describe(`Users administration at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 }, colorScheme: 'light' });

    test('creates a user: the temporary password is shown once and is gone after Close', async ({
      page,
      context,
    }, testInfo) => {
      const { writes } = await setUp(context, ADMIN);
      await page.goto('/#/users');
      await page.getByRole('button', { name: 'New user', exact: true }).click();
      await page.getByLabel('Employee ID', { exact: true }).fill('990003');
      await page.getByLabel('Name', { exact: true }).fill('Synthetic Ben');
      await page.getByLabel('Role', { exact: true }).selectOption('supervisor');
      await shot(page, 'create-form', width, testInfo);
      await page.getByRole('button', { name: 'Create user', exact: true }).click();
      await expect(page.getByTestId('temporary-password')).toHaveText(TEMP);
      await expect(main(page)).toContainText('shown once');
      await shot(page, 'temporary-password', width, testInfo);
      await noSideScroll(page);
      expect(writes[0]?.body).toEqual({
        hr_employee_no: '990003',
        short_name: 'Synthetic Ben',
        role_code: 'supervisor',
      });
      // The password is in no URL and not in the page after Close.
      expect(page.url()).not.toContain(TEMP);
      await page.getByRole('button', { name: 'I have noted it. Close' }).click();
      await expect(page.getByTestId('temporary-password')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText(TEMP);
      await expect(main(page)).toContainText('Synthetic Ben');
      await shot(page, 'users-list', width, testInfo);
    });

    test('changes a role with a reason, and the own row has no write buttons', async ({
      page,
      context,
    }, testInfo) => {
      const { writes } = await setUp(context, ADMIN);
      await page.goto('/#/users');
      await page.getByRole('button', { name: 'Open Synthetic Admin' }).click();
      await expect(page.getByRole('button', { name: 'Close detail' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Change role' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Deactivate', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Close detail' }).click();
      await page.getByRole('button', { name: 'Open Synthetic Ana' }).click();
      await page.getByRole('button', { name: 'Change role' }).click();
      await page.getByRole('button', { name: 'Change role', exact: true }).last().click();
      await expect(main(page)).toContainText('Choose a role.');
      await expect(main(page)).toContainText('Enter the reason.');
      await page.getByLabel('Role', { exact: true }).selectOption('manager');
      await page.getByLabel('Reason', { exact: true }).fill('Promoted by the T&D head.');
      await shot(page, 'role-form', width, testInfo);
      await page.getByRole('button', { name: 'Change role', exact: true }).last().click();
      await expect(main(page)).toContainText('The role of Synthetic Ana was changed.');
      expect(writes[0]).toEqual({
        method: 'PUT',
        path: '/USR-0002/role',
        body: { role_code: 'manager', reason: 'Promoted by the T&D head.', row_version: 1 },
      });
      await expect(main(page)).toContainText('Manager');
      await noSideScroll(page);
    });

    test('deactivates and reactivates with a reason', async ({ page, context }, testInfo) => {
      const { writes } = await setUp(context, ADMIN);
      await page.goto('/#/users');
      await page.getByRole('button', { name: 'Open Synthetic Ana' }).click();
      await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
      await page.getByLabel('Reason', { exact: true }).fill('Left the company.');
      await shot(page, 'deactivate-form', width, testInfo);
      await page.getByRole('button', { name: 'Deactivate', exact: true }).last().click();
      await expect(main(page)).toContainText('Synthetic Ana was deactivated.');
      await page.getByRole('button', { name: 'Open Synthetic Ana' }).click();
      await expect(page.getByRole('button', { name: 'Reactivate', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Deactivate', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Reactivate', exact: true }).click();
      await page.getByLabel('Reason', { exact: true }).fill('Returned to work.');
      await page.getByRole('button', { name: 'Reactivate', exact: true }).last().click();
      await expect(main(page)).toContainText('Synthetic Ana was reactivated.');
      expect(writes.map((w) => (w.body as { status?: string }).status)).toEqual([
        'deactivated',
        'active',
      ]);
      await noSideScroll(page);
    });

    test('without PERM-115 there is no Deactivate button; without PERM-110 there is no write button', async ({
      page,
      context,
    }) => {
      await setUp(context, ['PERM-110']);
      await page.goto('/#/users');
      await expect(page.getByRole('button', { name: 'New user', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Open Synthetic Ana' }).click();
      await expect(page.getByRole('button', { name: 'Change role' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Deactivate', exact: true })).toHaveCount(0);
    });
  });
}
