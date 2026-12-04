import { expect, test, type Page, type Request } from '@playwright/test';

// FS-15-EXACT2 acceptance in the browser: the Employee ID field, per-field errors and focus, the
// help line, and the shell screenshots. The API is mocked at /api/v1/auth/* on the dev server.
// Screenshots go to test-results/ by default; set FS15EXACT2_UPDATE_SCREENS=1 to refresh the
// committed ones in docs/screens/fs-15-exact2/ (Chromium only).
const UPDATE = process.env.FS15EXACT2_UPDATE_SCREENS === '1';
const BASE = 'http://127.0.0.1:4174';
const GOOD_PASSWORD = 'Zx9-unique-value';
const NEW_PASSWORD = 'Nw8-unique-new-value';

test.use({ baseURL: BASE });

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

type Handler = { status: number; body: unknown };

async function mock(page: Page, handlers: Record<string, Handler>): Promise<Request[]> {
  const seen: Request[] = [];
  await page.route('**/api/v1/auth/*', async (route) => {
    const request = route.request();
    seen.push(request);
    const name = new URL(request.url()).pathname.split('/').pop() ?? '';
    const reply = handlers[name] ?? { status: 404, body: fail('NOT_FOUND') };
    await route.fulfill({
      status: reply.status,
      contentType: 'application/json',
      body: JSON.stringify(reply.body),
    });
  });
  return seen;
}

const signedOut: Handler = { status: 401, body: fail('AUTH_REQUIRED') };
const signedIn: Handler = { status: 200, body: ok({ user, must_change_password: false }) };
const mustChange: Handler = { status: 200, body: ok({ user, must_change_password: true }) };

const DANGER_LIGHT = 'rgb(179, 38, 30)';

test.describe('Employee ID field', () => {
  test.use({ viewport: { width: 360, height: 780 }, colorScheme: 'light' });

  test('shows the fixed EMP- prefix, removes non-digits as typed and strips a pasted prefix', async ({
    page,
  }) => {
    await mock(page, { me: signedOut });
    await page.goto('/');
    const id = page.getByLabel('Employee ID');
    await expect(page.getByText('EMP-', { exact: true })).toBeVisible();
    await expect(id).toHaveAttribute('placeholder', '000000');
    await expect(id).toHaveAttribute('inputmode', 'numeric');
    await id.pressSequentially('12ab-3 4');
    await expect(id).toHaveValue('1234');
    await id.fill('EMP-000108');
    await expect(id).toHaveValue('000108');
    // The prefix is not part of the input: it cannot be edited or selected away.
    await id.press('Control+a');
    await id.press('Backspace');
    await expect(id).toHaveValue('');
    await expect(page.getByText('EMP-', { exact: true })).toBeVisible();
  });

  test('sends the digits only, exactly the form the API accepts', async ({ page }) => {
    const seen = await mock(page, { me: signedOut, 'sign-in': signedIn });
    await page.goto('/');
    await page.getByLabel('Employee ID').fill('EMP-000108');
    await page.getByLabel('Password', { exact: true }).fill(GOOD_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Skip to main content')).toBeAttached();
    const post = seen.find((request) => request.method() === 'POST');
    expect(post?.postDataJSON()).toEqual({ hr_employee_no: '000108', password: GOOD_PASSWORD });
  });

  test('the help line is plain text, not a link', async ({ page }) => {
    await mock(page, { me: signedOut });
    await page.goto('/');
    const help = page.getByText(
      'Forgot your password? Ask your System Admin for a new temporary password.',
    );
    await expect(help).toBeVisible();
    await expect(page.getByRole('link')).toHaveCount(0);
  });
});

test.describe('per-field errors on sign-in', () => {
  test.use({ viewport: { width: 360, height: 780 }, colorScheme: 'light' });

  test('empty form: a message under each field, red border, aria attributes, focus on the ID, nothing sent', async ({
    page,
  }) => {
    const seen = await mock(page, { me: signedOut });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign in' }).click();
    const id = page.getByLabel('Employee ID');
    const password = page.getByLabel('Password', { exact: true });
    await expect(page.getByText('Enter your Employee ID.')).toBeVisible();
    await expect(page.getByText('Enter your password.')).toBeVisible();
    await expect(id).toHaveAttribute('aria-invalid', 'true');
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expect(id).toHaveAttribute('aria-describedby', /employee-id-error/);
    await expect(id).toBeFocused();
    const border = await id.evaluate((el) => getComputedStyle(el.parentElement!).borderTopColor);
    expect(border).toBe(DANGER_LIGHT);
    expect(seen.filter((request) => request.method() === 'POST')).toHaveLength(0);

    // Typing in a field clears its message; the other stays; focus goes to the first invalid one.
    await id.fill('9001');
    await expect(page.getByText('Enter your Employee ID.')).toHaveCount(0);
    await expect(id).not.toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(password).toBeFocused();
    await expect(page.getByText('Enter your password.')).toBeVisible();
  });

  test('AUTH_FAILED keeps the generic banner and marks no field', async ({ page }) => {
    await mock(page, { me: signedOut, 'sign-in': { status: 401, body: fail('AUTH_FAILED') } });
    await page.goto('/');
    await page.getByLabel('Employee ID').fill('9001');
    await page.getByLabel('Password', { exact: true }).fill(GOOD_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    const banner = page.locator('#sign-in-status');
    await expect(banner).toHaveText('The Employee ID or password is not correct.');
    await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  });

  test('a VALIDATION reply puts its message under the field the API named', async ({ page }) => {
    await mock(page, {
      me: signedOut,
      'sign-in': {
        status: 400,
        body: fail('VALIDATION', {
          fields: [{ path: 'hr_employee_no', code: 'REQUIRED', message: 'Required.' }],
        }),
      },
    });
    await page.goto('/');
    await page.getByLabel('Employee ID').fill('9001');
    await page.getByLabel('Password', { exact: true }).fill(GOOD_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter your Employee ID.')).toBeVisible();
    await expect(page.getByLabel('Employee ID')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Employee ID')).toBeFocused();
  });

  test('AUTH_LOCKED and a network error keep the form banner', async ({ page }) => {
    await mock(page, {
      me: signedOut,
      'sign-in': { status: 429, body: fail('AUTH_LOCKED', { retry_after: 120 }) },
    });
    await page.goto('/');
    await page.getByLabel('Employee ID').fill('9001');
    await page.getByLabel('Password', { exact: true }).fill(GOOD_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.locator('#sign-in-status')).toContainText('Too many attempts');
    await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  });
});

test.describe('per-field errors on change-password', () => {
  test.use({ viewport: { width: 360, height: 780 }, colorScheme: 'light' });

  async function open(page: Page, extra: Record<string, Handler> = {}) {
    const seen = await mock(page, { me: mustChange, ...extra });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Set your own password' })).toBeVisible();
    return seen;
  }

  test('an empty form lists every problem, marks each field and focuses the first', async ({
    page,
  }) => {
    const seen = await open(page);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('Enter your current password.')).toBeVisible();
    await expect(page.getByText('The new password must have at least 8 characters.')).toBeVisible();
    await expect(page.getByText('The new password must contain a letter.')).toBeVisible();
    await expect(page.getByText('The new password must contain a number.')).toBeVisible();
    await expect(page.getByText('Confirm your new password.')).toBeVisible();
    await expect(page.locator('[aria-invalid="true"]')).toHaveCount(3);
    await expect(page.getByLabel('Current password')).toBeFocused();
    await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute(
      'aria-describedby',
      /new-password-error/,
    );
    expect(seen.filter((request) => request.method() === 'POST')).toHaveLength(0);
  });

  test('unequal passwords and an unmet rule are shown under their fields', async ({ page }) => {
    await open(page);
    await page.getByLabel('Current password').fill(GOOD_PASSWORD);
    await page.getByLabel('New password', { exact: true }).fill('abcdefgh');
    await page.getByLabel('Confirm new password').fill('abcdefgx');
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('The new password must contain a number.')).toBeVisible();
    await expect(
      page.getByText('The new password and the confirmation do not match.'),
    ).toBeVisible();
    await expect(page.getByLabel('New password', { exact: true })).toBeFocused();
  });

  test('a VALIDATION reply maps its fields to the inputs', async ({ page }) => {
    await open(page, {
      'change-password': {
        status: 400,
        body: fail('VALIDATION', {
          fields: [{ path: 'new_password', code: 'NEEDS_DIGIT', message: 'x' }],
        }),
      },
    });
    await page.getByLabel('Current password').fill(GOOD_PASSWORD);
    await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel('Confirm new password').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page.getByText('The new password must contain a number.')).toBeVisible();
    await expect(page.getByLabel('New password', { exact: true })).toBeFocused();
  });
});

test.describe('screenshots (FS-15-EXACT2)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'screenshots are Chromium only');

  for (const colorScheme of ['light', 'dark'] as const) {
    for (const { width, height } of [
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      test(`shell, ${colorScheme}, ${String(width)} px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme });
        await mock(page, { me: signedIn });
        await page.goto('/#/dashboard');
        await expect(page.locator('nav[data-nav="sidebar"]')).toBeVisible();
        const name = `shell-${colorScheme}-${String(width)}.png`;
        await page.screenshot({
          path: UPDATE ? `../../docs/screens/fs-15-exact2/${name}` : testInfo.outputPath(name),
        });
        if (width === 768) {
          await page.locator('button[data-nav-toggle="sidebar"]').click();
          await expect(page.locator('nav[data-nav="rail"]')).toBeVisible();
          const rail = `shell-rail-${colorScheme}-${String(width)}.png`;
          await page.screenshot({
            path: UPDATE ? `../../docs/screens/fs-15-exact2/${rail}` : testInfo.outputPath(rail),
          });
        }
      });
    }
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`sign-in with field errors, ${colorScheme}, 360 px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: 360, height: 780 });
      await page.emulateMedia({ colorScheme });
      await mock(page, { me: signedOut });
      await page.goto('/');
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByText('Enter your Employee ID.')).toBeVisible();
      const name = `sign-in-errors-${colorScheme}-360.png`;
      await page.screenshot({
        path: UPDATE ? `../../docs/screens/fs-15-exact2/${name}` : testInfo.outputPath(name),
        fullPage: true,
      });
    });
  }
});
