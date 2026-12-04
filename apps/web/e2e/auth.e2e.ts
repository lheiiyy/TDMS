import { expect, test, type Page, type Request, type Route } from '@playwright/test';

// FS-16 acceptance in the browser: sign in, forced change and sign out, with the API mocked at
// /api/v1/auth/*. Runs against the Vite dev server (see playwright.config.ts), so the calls are
// same-origin like staging. Screenshots go to test-results/ by default; set FS16_UPDATE_SCREENS=1 to
// refresh the committed ones in docs/screens/fs-16/.
const UPDATE_SCREENS = process.env.FS16_UPDATE_SCREENS === '1';
// FS-16-FIX: set FS16FIX_UPDATE_SCREENS=1 to refresh the retry-screen shots in docs/screens/fs-16-fix/.
const UPDATE_FIX_SCREENS = process.env.FS16FIX_UPDATE_SCREENS === '1';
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
      await expect(page.getByRole('heading', { name: 'Set your own password' })).toBeVisible();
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
    browserName,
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
    const postHeaders = await post?.allHeaders();
    expect(postHeaders?.['x-tdms-csrf']).toBe('1');
    // WebKit does not expose Cookie on a request that page.route fulfils (the real-server check below
    // proves WebKit does send it), so this header is asserted on the mocked request in Chromium only.
    if (browserName === 'chromium') {
      expect(postHeaders?.cookie).toContain('tdms_session=test-cookie');
    }
    expect(post?.postDataJSON()).toEqual({ hr_employee_no: '9001', password: SECRET_PASSWORD });
    for (const request of seen) expect(request.url()).not.toContain(SECRET_PASSWORD);
    const stored = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]),
    );
    expect(stored).not.toContain(SECRET_PASSWORD);
    expect(logs.join('\n')).not.toContain(SECRET_PASSWORD);
  });

  test('sign-in reaches a real server with the cookie and the CSRF header', async ({
    page,
    context,
  }) => {
    // Only /me is mocked; the sign-in call is proxied to the local echo server (no page.route).
    await context.addCookies([{ name: 'tdms_session', value: 'test-cookie', url: BASE }]);
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify(fail('AUTH_REQUIRED')),
      }),
    );
    await page.goto('/');
    const reply = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/sign-in'));
    await fillSignIn(page);
    const body = await (await reply).json();
    expect(body.meta).toEqual({ cookie_seen: true, csrf_header: '1', method: 'POST' });
    await expect(page.getByText('Skip to main content')).toBeAttached();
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
    await expect(page.getByRole('heading', { name: 'Set your own password' })).toBeVisible();
  });
});

// FS-16-FIX: a sleeping server. The time limits come from setTimeout in the page, so the page clock
// (page.clock) drives them; the mocked routes hold their reply until the test releases it, or never
// answer, so the client's own abort is what ends the call. The dev server runs React StrictMode,
// which starts the start-up check twice (the first one is dropped), so the tests count the me calls
// made after a point in time rather than from zero.
const ME_TIMEOUT_MS = 90_000;
const REQUEST_TIMEOUT_MS = 30_000;
const STARTING_MESSAGE_DELAY_MS = 5_000;
const RETRY_DELAY_MS = 3_000;
const STARTING = 'The server is starting. This can take up to a minute.';
const UNREACHABLE = 'The server could not be reached. Try again in a moment.';
const TIMEOUT_TEXT = 'The request took too long. Check your connection and try again.';

type Answer = (route: Route) => Promise<void>;
const json =
  (reply: Reply): Answer =>
  (route) =>
    route.fulfill({
      status: reply.status,
      contentType: 'application/json',
      body: JSON.stringify(reply.body),
    });
/** Never answers: the page's own time limit has to end the call. */
const hang: Answer = () => new Promise<void>(() => undefined);
const gatewayPage: Answer = (route) =>
  route.fulfill({
    status: 502,
    contentType: 'text/html',
    body: '<html><body>502 Bad Gateway</body></html>',
  });

/** Routes one auth call to whatever `answer.current` is when the call arrives; counts the calls. */
async function routeCall(page: Page, name: string, first: Answer) {
  const state = { current: first, count: 0 };
  await page.route(`**/api/v1/auth/${name}`, async (route) => {
    state.count += 1;
    await state.current(route);
  });
  return state;
}

for (const { width, height } of WIDTHS) {
  test.describe(`slow server at ${String(width)} px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light' });

    test('a timed-out me is retried once, then the retry screen; Try again signs in', async ({
      page,
    }, testInfo) => {
      await page.clock.install();
      const me = await routeCall(page, 'me', hang);
      await page.goto('/');
      await expect(page.getByText('Loading')).toBeVisible();
      await expect.poll(() => me.count).toBeGreaterThan(0);

      await page.clock.runFor(ME_TIMEOUT_MS);
      await expect(page.getByText('Loading')).toBeVisible();
      await expect(page.getByText(UNREACHABLE)).toHaveCount(0);
      const beforeRetry = me.count;

      await page.clock.runFor(RETRY_DELAY_MS);
      await expect.poll(() => me.count).toBe(beforeRetry + 1);
      await expect(page.getByText(UNREACHABLE)).toHaveCount(0);

      await page.clock.runFor(REQUEST_TIMEOUT_MS);
      await expect(page.getByRole('alert')).toHaveText(UNREACHABLE);
      await expect(page.getByRole('heading', { name: 'Sign in' })).toHaveCount(0);
      await expect(page.getByText('Skip to main content')).toHaveCount(0);
      // Exactly one automatic retry: no further call, however long the screen stays.
      await page.clock.runFor(ME_TIMEOUT_MS);
      expect(me.count).toBe(beforeRetry + 1);

      const button = page.getByRole('button', { name: 'Try again' });
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(43.5);
      await noHorizontalScroll(page);
      await page.screenshot({
        path: UPDATE_FIX_SCREENS
          ? `../../docs/screens/fs-16-fix/retry-${String(width)}.png`
          : testInfo.outputPath(`retry-${testInfo.project.name}-${String(width)}.png`),
        fullPage: true,
      });

      me.current = json(signedIn);
      await button.click();
      await expect(page.getByText('Skip to main content')).toBeAttached();
      await expect(page.locator('[data-account-name]:visible')).toHaveText('Test User');
    });
  });
}

test.describe('slow server: messages and writes', () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test('a slow me shows Loading, then the starting message, then the app', async ({ page }) => {
    await page.clock.install();
    const held: Route[] = [];
    const me = await routeCall(page, 'me', (route) => {
      held.push(route);
      return Promise.resolve();
    });
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('Loading');
    await expect(page.getByText(STARTING)).toHaveCount(0);
    await expect.poll(() => me.count).toBeGreaterThan(0);

    await page.clock.runFor(STARTING_MESSAGE_DELAY_MS);
    await expect(page.getByRole('status')).toContainText(STARTING);
    await expect(page.getByRole('status')).toHaveAttribute('aria-live', 'polite');

    for (const route of held) await json(signedIn)(route);
    await expect(page.getByText('Skip to main content')).toBeAttached();
  });

  test('a 502 gateway page at start is retried, never signed out, then signs in', async ({
    page,
  }) => {
    await page.clock.install();
    const me = await routeCall(page, 'me', gatewayPage);
    await page.goto('/');
    await expect.poll(() => me.count).toBeGreaterThan(0);
    await expect(page.getByText('Loading')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toHaveCount(0);
    const before = me.count;

    me.current = json(signedIn);
    await page.clock.runFor(RETRY_DELAY_MS);
    await expect(page.getByText('Skip to main content')).toBeAttached();
    expect(me.count).toBe(before + 1);
  });

  test('a sign-in timeout shows the write message and sends no second request', async ({
    page,
  }) => {
    await page.clock.install();
    await routeCall(page, 'me', json(signedOut));
    const signIn = await routeCall(page, 'sign-in', hang);
    await page.goto('/');
    await fillSignIn(page);
    await expect(page.getByRole('button', { name: 'Signing in' })).toBeDisabled();
    await expect.poll(() => signIn.count).toBe(1);

    await page.clock.runFor(STARTING_MESSAGE_DELAY_MS);
    await expect(page.getByRole('status')).toHaveText(STARTING);

    await page.clock.runFor(REQUEST_TIMEOUT_MS - STARTING_MESSAGE_DELAY_MS);
    await expect(page.getByRole('alert')).toHaveText(TIMEOUT_TEXT);
    await expect(page.getByRole('status')).toHaveText('');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
    await page.clock.runFor(ME_TIMEOUT_MS);
    expect(signIn.count).toBe(1);
  });

  test('a sign-out timeout keeps the person signed in and says so', async ({ page }) => {
    await page.clock.install();
    await routeCall(page, 'me', json(signedIn));
    const signOut = await routeCall(page, 'sign-out', hang);
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect.poll(() => signOut.count).toBe(1);
    await page.clock.runFor(REQUEST_TIMEOUT_MS);
    await expect(page.getByRole('alert')).toHaveText(TIMEOUT_TEXT);
    await expect(page.getByText('Skip to main content')).toBeAttached();
    await expect(page.locator('[data-account-name]:visible')).toHaveText('Test User');
    expect(signOut.count).toBe(1);
  });
});
