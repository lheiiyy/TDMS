import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';

// FS-40-SETTINGSEED: the Settings edit and set-value forms at 375, 768 and 1280 px. The API is mocked at the
// made-up origin of the production build (see fixtures.ts); nothing real is called. Screenshots go to
// docs/screenshots/ (Chromium only).
const WIDTHS = [
  { width: 375, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

const HEADERS = (origin: string) => ({
  'access-control-allow-origin': origin,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'content-type, x-tdms-csrf',
  'access-control-allow-methods': 'GET, PUT, POST, OPTIONS',
});

const ROWS = [
  {
    key: 'CFG-093',
    value_type: 'integer',
    group: 'backup',
    in_force: {
      id: 'SET-000007',
      setting_key: 'CFG-093',
      value: '14',
      value_type: 'integer',
      group: 'backup',
      effective_from: '2026-12-12',
      reason: null,
    },
  },
  { key: 'CFG-105', value_type: 'integer', group: 'delegations', in_force: null },
];

type Version = NonNullable<(typeof ROWS)[number]['in_force']>;

async function mockSettings(
  context: BrowserContext,
  put: (body: string) => { status: number; code?: string },
  /** Versions saved with a future date, newest first: in the history of the key, not in the list. */
  pending: () => Version[] = () => [],
) {
  const bodies: string[] = [];
  await context.route(`${SHELL_API_ORIGIN}/api/v1/settings**`, async (route) => {
    const request = route.request();
    const origin = request.headers().origin ?? '';
    if (request.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: HEADERS(origin) });
    if (request.method() === 'PUT') {
      const body = request.postData() ?? '';
      bodies.push(body);
      const reply = put(body);
      return route.fulfill({
        status: reply.status,
        contentType: 'application/json',
        headers: HEADERS(origin),
        body: JSON.stringify(
          reply.status === 200
            ? {
                ok: true,
                data: {
                  ...ROWS[1]!.in_force,
                  id: 'SET-000009',
                  setting_key: 'CFG-105',
                  value: '30',
                  effective_from: '2026-12-30',
                },
                meta: {},
              }
            : { ok: false, error: { code: reply.code, message: 'server text' }, meta: {} },
        ),
      });
    }
    const key = new URL(request.url()).pathname.split('/settings/')[1];
    const row = ROWS.find((r) => r.key === key);
    const detail = row && {
      ...row,
      history: [
        ...pending().filter((v) => v.setting_key === key),
        ...(row.in_force === null ? [] : [row.in_force]),
      ],
    };
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: HEADERS(origin),
      body: JSON.stringify({ ok: true, data: detail ?? ROWS, meta: { page: {} } }),
    });
  });
  return bodies;
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const { width, height } of WIDTHS) {
  test.describe(`Settings edit at ${String(width)} px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light' });

    test('set a value for a key that is not set, and change a set value', async ({
      page,
      context,
    }, info) => {
      const bodies = await mockSettings(context, () => ({ status: 200 }));
      await page.goto('/#/settings');
      await expect(page.locator('main')).toContainText('Not set');
      await expect(page.locator('main')).not.toContainText('View only');

      await page.getByRole('button', { name: 'Set value of CFG-105' }).click();
      const form = page.getByRole('form', { name: 'Set a value for CFG-105' });
      await expect(form).toBeVisible();
      await form.getByLabel('Value').fill('30');
      await noHorizontalScroll(page);
      if (info.project.name === 'chromium')
        await page.screenshot({
          path: `../../docs/screenshots/fs-40-settingseed-${String(width)}.png`,
          fullPage: true,
        });
      await form.getByRole('button', { name: 'Save value' }).click();
      await expect(page.getByText('Saved CFG-105.')).toBeVisible();
      expect(bodies).toHaveLength(1);
      const sent = JSON.parse(bodies[0]!) as Record<string, unknown>;
      expect(Object.keys(sent).sort()).toEqual(['effective_from', 'supersedes_id', 'value']);
      expect(sent.value).toBe('30');
      expect(sent.supersedes_id).toBeNull();

      await page.getByRole('button', { name: 'Change value of CFG-093' }).click();
      const change = page.getByRole('form', { name: 'Change CFG-093' });
      await expect(change.getByLabel('Value')).toHaveValue('14');
      await change.getByLabel('Value').fill('10');
      await change.getByRole('button', { name: 'Save value' }).click();
      await expect(page.getByText('Saved CFG-093.')).toBeVisible();
      expect((JSON.parse(bodies[1]!) as Record<string, unknown>).supersedes_id).toBe('SET-000007');
    });

    for (const { key, open, form: title } of [
      { key: 'CFG-093', open: 'Change value of CFG-093', form: 'Change CFG-093' },
      { key: 'CFG-105', open: 'Set value of CFG-105', form: 'Set a value for CFG-105' },
    ])
      test(`${key} with a pending future version can be edited again and again`, async ({
        page,
        context,
      }) => {
        const saved: Version[] = [];
        const headId = () => saved[0]?.id ?? ROWS.find((r) => r.key === key)?.in_force?.id ?? null;
        // Like the API: a body that does not supersede the newest version is a CONFLICT.
        const bodies = await mockSettings(
          context,
          (text) => {
            const body = JSON.parse(text) as Record<string, string | null>;
            if (body.supersedes_id !== headId()) return { status: 409, code: 'CONFLICT' };
            saved.unshift({
              ...ROWS[0]!.in_force!,
              id: `SET-00010${String(saved.length)}`,
              setting_key: key,
              value: body.value!,
              effective_from: body.effective_from!,
            });
            return { status: 200 };
          },
          () => saved,
        );
        await page.goto('/#/settings');
        const form = page.getByRole('form', { name: title });
        const dates = ['2099-01-05', '2099-01-06', '2099-01-07'];
        for (const [i, date] of dates.entries()) {
          await page.getByRole('button', { name: open }).click();
          if (i === 0) await form.getByLabel('Effective from').fill(date);
          else {
            await expect(form).toContainText(
              `Pending value: ${String(19 + i)}, from ${dates[i - 1]!}.`,
            );
            await expect(form.getByLabel('Value')).toHaveValue(String(19 + i));
            await expect(form.getByLabel('Effective from')).toHaveValue(date);
          }
          await form.getByLabel('Value').fill(String(20 + i));
          await form.getByRole('button', { name: 'Save value' }).click();
          await expect(form).toBeHidden();
          await expect(page.getByText(`Saved ${key}.`)).toBeVisible();
        }
        expect(bodies).toHaveLength(3);
        expect(saved.map((v) => v.value)).toEqual(['22', '21', '20']);
        await noHorizontalScroll(page);
      });

    test('a CONFLICT is shown in plain English with a Reload button, not the server text', async ({
      page,
      context,
    }) => {
      await mockSettings(context, () => ({ status: 409, code: 'CONFLICT' }));
      await page.goto('/#/settings');
      await page.getByRole('button', { name: 'Change value of CFG-093' }).click();
      const form = page.getByRole('form', { name: 'Change CFG-093' });
      await form.getByLabel('Value').fill('10');
      await form.getByRole('button', { name: 'Save value' }).click();
      const alert = form.getByRole('alert');
      await expect(alert).toContainText('changed by someone else');
      await expect(alert).not.toContainText('server text');
      await expect(page.getByRole('button', { name: 'Reload', exact: true })).toBeVisible();
      await noHorizontalScroll(page);
    });
  });
}
