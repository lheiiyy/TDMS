import { test as base, expect } from '@playwright/test';

// The shell checks run against a production build whose API base URL is this made-up origin
// (see playwright.config.ts). Every page gets a signed-in session through a mocked GET /auth/me, so
// the FS-15 shell checks still see the shell. The auth checks (auth.e2e.ts) use their own mocks.
export const SHELL_API_ORIGIN = 'https://tdms-test.invalid';

export const test = base.extend<{ shellSession: undefined }>({
  shellSession: [
    async ({ context }, use) => {
      await context.route(`${SHELL_API_ORIGIN}/api/v1/auth/me`, async (route) => {
        const origin = route.request().headers().origin ?? '';
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: {
            'access-control-allow-origin': origin,
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify({
            ok: true,
            data: {
              user: {
                user_id: 'USR-TEST',
                hr_employee_no: '9001',
                short_name: 'Test User',
                role_code: 'ADMIN',
              },
              must_change_password: false,
            },
            meta: {},
          }),
        });
      });
      await use(undefined);
    },
    { auto: true },
  ],
});

export { expect };
