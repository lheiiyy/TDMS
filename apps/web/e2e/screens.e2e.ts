import { expect, test, type Page } from '@playwright/test';

// FS-15-FIX screenshots: every restyled screen at 360, 768 and 1280 px, light and dark, in
// Chromium only (WebKit still runs every behaviour check). They go to test-results/ by default;
// set FS15FIX_UPDATE_SCREENS=1 to refresh the committed ones in docs/screens/fs-15-exact/
// (FS-15-EXACT; docs/screens/fs-15-fix/ keeps the FS-15-FIX set).
// The API is mocked at /api/v1/auth/* on the dev server (same origin).
const UPDATE = process.env.FS15FIX_UPDATE_SCREENS === '1';
const BASE = 'http://127.0.0.1:4174';
const WIDTHS = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];
const SCHEMES = ['light', 'dark'] as const;

const user = {
  user_id: 'USR-T1',
  hr_employee_no: '9001',
  short_name: 'Test User',
  role_code: 'ADMIN',
};
const ok = (data: unknown) => ({ ok: true, data, meta: {} });

type Me = 'signed-in' | 'signed-out' | 'must-change' | 'bad-gateway' | 'hang';

async function mockMe(page: Page, me: Me) {
  await page.route('**/api/v1/auth/*', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    if (name !== 'me') return route.fulfill({ status: 404, body: '{}' });
    if (me === 'hang') return new Promise<void>(() => undefined);
    if (me === 'bad-gateway') return route.fulfill({ status: 502, body: 'Bad Gateway' });
    if (me === 'signed-out') {
      return route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: false,
          error: { code: 'AUTH_REQUIRED', message: 'x' },
          meta: {},
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(ok({ user, must_change_password: me === 'must-change' })),
    });
  });
}

test.describe('FS-15-FIX screenshots', () => {
  test.use({ baseURL: BASE });
  test.skip(({ browserName }) => browserName !== 'chromium', 'screenshots are Chromium only');

  for (const colorScheme of SCHEMES) {
    for (const { width, height } of WIDTHS) {
      test.describe(`${colorScheme} at ${String(width)} px`, () => {
        test.use({ viewport: { width, height }, colorScheme });

        const shot = async (
          page: Page,
          name: string,
          testInfo: { outputPath: (n: string) => string },
        ) => {
          const file = `${name}-${colorScheme}-${String(width)}.png`;
          await page.screenshot({
            path: UPDATE ? `../../docs/screens/fs-15-exact/${file}` : testInfo.outputPath(file),
            fullPage: true,
          });
        };

        test('sign-in', async ({ page }, testInfo) => {
          await mockMe(page, 'signed-out');
          await page.goto('/');
          await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
          await shot(page, 'sign-in', testInfo);
        });

        test('change-password', async ({ page }, testInfo) => {
          await mockMe(page, 'must-change');
          await page.goto('/');
          await expect(page.getByRole('heading', { name: 'Set your own password' })).toBeVisible();
          await shot(page, 'change-password', testInfo);
        });

        test('shell', async ({ page }, testInfo) => {
          await mockMe(page, 'signed-in');
          await page.goto('/#/dashboard');
          await expect(page.locator('h1')).toHaveText('Dashboard');
          await shot(page, 'shell', testInfo);
        });

        test('loading', async ({ page }, testInfo) => {
          await mockMe(page, 'hang');
          await page.goto('/');
          await expect(page.getByText('Loading')).toBeVisible();
          await shot(page, 'loading', testInfo);
        });

        test('retry', async ({ page }, testInfo) => {
          await mockMe(page, 'bad-gateway');
          await page.goto('/');
          await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({
            timeout: 15_000,
          });
          await shot(page, 'retry', testInfo);
        });

        if (width === 360) {
          test('more-sheet', async ({ page }, testInfo) => {
            await mockMe(page, 'signed-in');
            await page.goto('/#/dashboard');
            await page.getByRole('button', { name: 'More' }).click();
            await expect(page.getByRole('dialog', { name: 'All modules' })).toBeVisible();
            // Move the pointer away so no hover state shows in the screenshot.
            await page.mouse.move(0, 0);
            await shot(page, 'more-sheet', testInfo);
          });
        }
      });
    }
  }
});
