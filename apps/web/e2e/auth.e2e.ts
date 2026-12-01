import { expect, test, type Page, type Request } from '@playwright/test';

// FS-16 acceptance in the browser: sign in, forced change and sign out, with the API mocked at
// /api/v1/auth/*. Runs against the Vite dev server (see playwright.config.ts), so the calls are
// same-origin like staging. Screenshots go to test-results/ by default; set FS16_UPDATE_SCREENS=1 to
// refresh the committed ones in docs/screens/fs-16/.
const UPDATE_SCREENS = process.env.FS16_UPDATE_SCREENS === '1';
const BASE = 'http://127.0.0.1:4174';
const SECRET_PASSWORD = 'Zx9-unique-secret-value';
const NEW_PASSWORD = 'Nw8-unique-new-value';

test.use({ baseURL: BASE });

const WIDTHS = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

const user = {
  user_id: 'USR-T1',
  hr_employee_no: '9001',
  short_name: 'Test User',
  role_code: 'ADMIN',
};
const ok = (data: unknown) => ({ ok: true, data, meta: {} });
const fail = (code: string, extra: Record<string, unknown> = {}) => ({
  ok: false,
  error: { code, message: 'developer text', ...extra },
  meta: {},
});

interface Reply {
  status: number;
  body: unknown;
}
type Handlers = Partial<Record<'me' | 'sign-in' | 'sign-out' | 'change-password', Reply>>;

/** Mocks /api/v1/auth/*; returns every request the page made to it. */
async function mockAuth(page: Page, handlers: Handlers): Promise<Request[]> {
  const seen: Request[] = [];
  await page.route('**/api/v1/auth/*', async (route) => {
    const request = route.request();
    seen.push(request);
    const name = new URL(request.url()).pathname.split('/').pop() as keyof Handlers;
    const reply = handlers[name] ?? { status: 404, body: fail('NOT_FOUND') };
    await route.fulfill({
      status: reply.status,
      contentType: 'application/json',
      body: JSON.stringify(reply.body),
    });
  });
  return seen;
}

const signedOut: Reply = { status: 401, body: fail('AUTH_REQUIRED') };
const signedIn: Reply = { status: 200, body: ok({ user, must_change_password: false }) };

async function noHorizontalScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

async function fillSignIn(page: Page, password = SECRET_PASSWORD) {
  await page.getByLabel('Employee ID').fill('9001');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function shot(
  page: Page,
  name: string,
  width: number,
  testInfo: { project: { name: string }; outputPath: (n: string) => string },
) {
  await page.screenshot({
    path: UPDATE_SCREENS
      ? `../../docs/screens/fs-16/${name}-${String(width)}.png`
      : testInfo.outputPath(`${name}-${testInfo.project.name}-${String(width)}.png`),
    fullPage: true,
  });
}

for (const { width, height } of WIDTHS) {
  test.describe(`at ${String(width)} px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light' });

    test('sign-in screen: labelled, 44 px targets, visible focus, no horizontal scroll', async ({
      page,
    }, testInfo) => {
      await mockAuth(page, { me: signedOut });
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await noHorizontalScroll(page);
      for (const control of [
        page.getByLabel('Employee ID'),
        page.getByLabel('Password', { exact: true }),
        page.getByRole('button', { name: /Show/ }),
        page.getByRole('button', { name: 'Sign in' }),
      ]) {
        const box = await control.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
      }
      expect(
        await page
          .getByLabel('Employee ID')
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(16);
      await page.keyboard.press('Tab');
      const outline = await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement as HTMLElement);
        return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
      });
      expect(outline.style).not.toBe('none');
      expect(outline.width).toBeGreaterThan(0);
      await shot(page, 'sign-in', width, testInfo);
    });

    test('sign in, then sign out', async ({ page }, testInfo) => {
      let signedInNow = false;
      const seen = await mockAuth(page, { me: signedOut });
      await page.route('**/api/v1/auth/sign-in', (route) => {
        signedInNow = true;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(signedIn.body),
        });
      });
      await page.route('**/api/v1/auth/sign-out', (route) => {
        signedInNow = false;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(ok({ signed_out: true })),
        });
      });
      await page.goto('/');
      await fillSignIn(page);
      await expect(page.getByText('Skip to main content')).toBeAttached();
      expect(signedInNow).toBe(true);
      await expect(page.locator('[data-account-name]:visible')).toBeVisible();
      await noHorizontalScroll(page);
      await shot(page, 'signed-in', width, testInfo);
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      expect(seen.length).toBeGreaterThan(0);
    });

    test('forced change: only the change screen, then the shell', async ({ page }, testInfo) => {
      await mockAuth(page, {
        me: signedOut,
        'sign-in': { status: 200, body: ok({ user, must_change_password: true }) },
        'change-password': {
          status: 200,
          body: ok({ changed: true, must_change_password: false }),
        },
      });
      await page.goto('/#/capar');
      await fillSignIn(page);
      await expect(page.getByRole('heading', { name: 'Change your password' })).toBeVisible();
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await noHorizontalScroll(page);
      await shot(page, 'change-password', width, testInfo);
      await page.getByLabel('Current password').fill(SECRET_PASSWORD);
      await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
      await page.getByLabel('Confirm new password').fill('Different-1-value');
      await page.getByRole('button', { name: 'Change password' }).click();
      await expect(page.getByText('do not match')).toBeVisible();
      await page.getByLabel('Confirm new password').fill(NEW_PASSWORD);
      await page.getByRole('button', { name: 'Change password' }).click();
      await expect(page.getByText('Skip to main content')).toBeAttached();
    });
  });
}

test.describe('requests and messages', () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test('sign-in sends the cookie and the CSRF header, and nothing secret leaks', async ({
    page,
    context,
  }) => {
    await context.addCookies([{ name: 'tdms_session', value: 'test-cookie', url: BASE }]);
    const seen = await mockAuth(page, {
      me: signedOut,
      'sign-in': { status: 200, body: ok({ user, must_change_password: false }) },
    });
    const logs: string[] = [];
    page.on('console', (message) => logs.push(message.text()));
    await page.goto('/');
    await fillSignIn(page);
    await expect(page.getByText('Skip to main content')).toBeAttached();
    const post = seen.find((request) => request.method() === 'POST');
    expect(post?.headers()['x-tdms-csrf']).toBe('1');
    expect(post?.headers().cookie).toContain('tdms_session=test-cookie');
    expect(post?.postDataJSON()).toEqual({ hr_employee_no: '9001', password: SECRET_PASSWORD });
    for (const request of seen) expect(request.url()).not.toContain(SECRET_PASSWORD);
    const stored = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]),
    );
    expect(stored).not.toContain(SECRET_PASSWORD);
    expect(logs.join('\n')).not.toContain(SECRET_PASSWORD);
  });

  test('a wrong password and a wrong ID give the same message', async ({ page }) => {
    await mockAuth(page, { me: signedOut, 'sign-in': { status: 401, body: fail('AUTH_FAILED') } });
    await page.goto('/');
    await fillSignIn(page);
    await expect(page.getByRole('alert')).toHaveText('The Employee ID or password is not correct.');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  });

  test('a locked account shows the retry time', async ({ page }) => {
    await mockAuth(page, {
      me: signedOut,
      'sign-in': { status: 429, body: fail('AUTH_LOCKED', { retry_after: 600 }) },
    });
    await page.goto('/');
    await fillSignIn(page);
    await expect(page.getByRole('alert')).toHaveText('Too many attempts. Try again in 10 minutes.');
  });

  test('an ended session at start shows the notice', async ({ page }) => {
    await mockAuth(page, { me: { status: 401, body: fail('SESSION_EXPIRED') } });
    await page.goto('/');
    await expect(page.getByRole('alert')).toHaveText('Your session has ended. Sign in again.');
  });

  test('403 (CSRF) and 409 are shown in plain words', async ({ page }) => {
    const handlers: Handlers = {
      me: signedOut,
      'sign-in': { status: 403, body: fail('FORBIDDEN') },
    };
    await mockAuth(page, handlers);
    await page.goto('/');
    await fillSignIn(page);
    await expect(page.getByRole('alert')).toHaveText('You are not allowed to do this.');

    handlers['sign-in'] = { status: 409, body: fail('CONFLICT') };
    await fillSignIn(page);
    await expect(page.getByRole('alert')).toHaveText(
      'This record was changed by someone else. Reload and try again.',
    );
  });

  test('a 401 on sign-out still returns to the sign-in screen', async ({ page }) => {
    await mockAuth(page, {
      me: signedIn,
      'sign-out': { status: 401, body: fail('SESSION_EXPIRED') },
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });

  test('a wrong current password keeps the person signed in', async ({ page }) => {
    await mockAuth(page, {
      me: { status: 200, body: ok({ user, must_change_password: true }) },
      'change-password': { status: 401, body: fail('AUTH_FAILED') },
    });
    await page.goto('/');
    await page.getByLabel('Current password').fill('Old-pass-1x');
    await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel('Confirm new password').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByRole('alert')).toHaveText('The Employee ID or password is not correct.');
    await expect(page.getByRole('heading', { name: 'Change your password' })).toBeVisible();
  });
});
