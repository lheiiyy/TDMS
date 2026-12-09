import { expect, test } from '@playwright/test';

// FS-15-IDENT: the change-password screen shows the signed-in name and EMP- plus the stored digits.
// The API is mocked at /api/v1/auth/* on the dev server.
test.use({ baseURL: 'http://127.0.0.1:4174', viewport: { width: 360, height: 780 } });

test('the change-password screen shows the name and EMP- plus the digits', async ({ page }) => {
  await page.route('**/api/v1/auth/*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        data: {
          user: {
            user_id: 'USR-T1',
            hr_employee_no: '000108',
            short_name: 'Test User',
            role_code: 'ADMIN',
          },
          must_change_password: true,
        },
        meta: {},
      }),
    });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set your own password' })).toBeVisible();
  await expect(page.getByText('First sign-in')).toBeVisible();
  await expect(page.getByText('Signed in as')).toBeVisible();
  await expect(page.getByText('Test User', { exact: true })).toBeVisible();
  await expect(page.getByText('EMP-000108', { exact: true })).toBeVisible();
});
