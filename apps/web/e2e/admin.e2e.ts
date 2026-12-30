import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';

// FS-27b: sign-in session, then each Admin screen at 360, 768 and 1280 px. The API is mocked at
// the made-up origin of the production build (see fixtures.ts); nothing real is called.
const WIDTHS = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

async function mock(
  context: BrowserContext,
  path: string,
  data: unknown,
  status = 200,
  nextCursor?: string,
) {
  await context.route(`${SHELL_API_ORIGIN}/api/v1${path}`, async (route) => {
    const origin = route.request().headers().origin ?? '';
    await route.fulfill({
      status,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify(
        status === 200
          ? { ok: true, data, meta: { page: nextCursor ? { next_cursor: nextCursor } : {} } }
          : { ok: false, error: { code: 'FORBIDDEN', message: 'server text' }, meta: {} },
      ),
    });
  });
}

const user = {
  id: 'USR-1',
  hr_employee_no: '1001',
  short_name: 'Ana Cruz',
  role_code: 'senior',
  status: 'active',
  execom_officer: false,
  must_change_password: false,
  last_login_at: '2026-12-01T08:30:00.000000Z',
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-01-02T00:00:00.000000Z',
  row_version: 1,
};

async function mockAll(context: BrowserContext) {
  await mock(context, '/admin/users?*', [user], 200, 'next-1');
  await mock(context, '/audit?*', [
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
  ]);
  await mock(context, '/settings', [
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
  ]);
  await mock(context, '/lookups', [{ category: 'store_type', items: 1 }]);
  await mock(context, '/holidays', [
    { id: 'h1', date: '2026-12-25', name: 'Christmas Day', scope: null, is_active: true },
  ]);
  await mock(context, '/admin/backups', {
    backups: [
      {
        backup_id: 'BKP-SYNTH-1',
        valid: true,
        summary: {
          backup_id: 'BKP-SYNTH-1',
          created_at: '2026-12-29T01:00:00.000000Z',
          trigger: 'on_demand',
          schema_version: 1,
          tables: 5,
          rows: 42,
          data_bytes: 2048,
          data_sha256: 'x',
        },
      },
    ],
  });
  await mock(context, '/admin/permission-matrix', {
    cells: [
      {
        permission_code: 'PERM-110',
        role_code: 'admin',
        decision: 'allow',
        scope_kind: 'all',
        effective_from: null,
      },
    ],
  });
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

const SCREENS: { path: string; title: string; text: string }[] = [
  { path: '#/users', title: 'Users', text: 'Ana Cruz' },
  { path: '#/audit', title: 'Audit log', text: 'AUTH.SIGNED_IN' },
  { path: '#/settings', title: 'Settings', text: 'x.y' },
  { path: '#/lookups', title: 'Lookups', text: 'store_type' },
  { path: '#/holidays', title: 'Holidays', text: 'Christmas Day' },
  { path: '#/backups', title: 'Backups', text: 'BKP-SYNTH-1' },
  { path: '#/permission-matrix', title: 'Permission matrix', text: 'PERM-110' },
];

for (const { width, height } of WIDTHS) {
  test.describe(`Admin screens at ${String(width)} px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light' });

    for (const screen of SCREENS) {
      test(`${screen.title} loads and does not scroll sideways`, async ({ page, context }) => {
        await mockAll(context);
        await page.goto(`/${screen.path}`);
        await expect(page.locator('h1')).toHaveText(screen.title);
        await expect(page.locator('main')).toContainText(screen.text);
        await noHorizontalScroll(page);
      });
    }

    test('a failed call shows the permission-denied text from the code, not the server text', async ({
      page,
      context,
    }) => {
      await mockAll(context);
      await mock(context, '/holidays', null, 403);
      await page.goto('/#/holidays');
      await expect(page.locator('main')).toContainText('You do not have access to this screen.');
      await expect(page.locator('main')).not.toContainText('server text');
    });
  });
}

test.describe('a role that lacks a screen', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('hides the items, and a direct path shows permission-denied without calling the API', async ({
    page,
    context,
  }) => {
    await mock(context, '/auth/me', {
      user: {
        user_id: 'USR-2',
        hr_employee_no: '9002',
        short_name: 'Manager One',
        role_code: 'MANAGER',
      },
      must_change_password: false,
      capabilities: [{ perm: 'PERM-061', scope: 'all' }],
    });
    await mockAll(context);
    let audit = 0;
    await context.route(`${SHELL_API_ORIGIN}/api/v1/audit*`, async (route) => {
      audit += 1;
      await route.abort();
    });
    await page.goto('/#/audit');
    await expect(page.locator('main')).toContainText('You do not have access to this screen.');
    await expect(page.locator('nav[data-nav="sidebar"]').getByText('Audit log')).toHaveCount(0);
    await expect(page.locator('nav[data-nav="sidebar"]').getByText('Lookups')).toBeVisible();
    expect(audit).toBe(0);
  });
});
