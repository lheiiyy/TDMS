import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Locator, Page, Route } from '@playwright/test';

// FS-27b: the buttons of the Admin screens (Load more, Apply filters, Open, History, Items, Try again)
// and the access refresh (on window focus, at most every 30 s, and after a 403). The API is mocked at
// the made-up origin of the production build (see fixtures.ts); nothing real is called.

interface Reply {
  readonly status?: number;
  readonly code?: string;
  readonly data?: unknown;
  readonly nextCursor?: string;
}

async function fulfill(route: Route, reply: Reply) {
  const status = reply.status ?? 200;
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers: {
      'access-control-allow-origin': route.request().headers().origin ?? '',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type, x-tdms-csrf',
    },
    body: JSON.stringify(
      status === 200
        ? {
            ok: true,
            data: reply.data,
            meta: { page: reply.nextCursor ? { next_cursor: reply.nextCursor } : {} },
          }
        : { ok: false, error: { code: reply.code, message: 'server text' }, meta: {} },
    ),
  });
}

const DENIED: Reply = { status: 403, code: 'FORBIDDEN' };
const BROKEN: Reply = { status: 500, code: 'INTERNAL' };
const DENIED_TEXT = 'You do not have access to this screen.';

/** Mocks one path; `answer` gets the query and the number of the call (1, 2, ...). */
async function mock(
  context: BrowserContext,
  path: string,
  answer: (query: URLSearchParams, call: number) => Reply | Promise<Reply>,
): Promise<URLSearchParams[]> {
  const calls: URLSearchParams[] = [];
  await context.route(
    (url) => url.origin === SHELL_API_ORIGIN && url.pathname === `/api/v1${path}`,
    async (route) => {
      if (route.request().method() === 'OPTIONS') return fulfill(route, { data: null });
      const query = new URL(route.request().url()).searchParams;
      calls.push(query);
      return fulfill(route, await answer(query, calls.length));
    },
  );
  return calls;
}

const ALL = ['PERM-110', 'PERM-112', 'PERM-113', 'PERM-118', 'PERM-061'];

function session(id: string, name: string, perms: readonly string[], mustChange = false): Reply {
  return {
    data: {
      user: { user_id: id, hr_employee_no: '9001', short_name: name, role_code: 'admin' },
      must_change_password: mustChange,
      capabilities: perms.map((perm) => ({ perm, scope: 'all' })),
    },
  };
}
const PERSON_A = session('USR-A', 'Person Alpha', ALL);
const PERSON_B = session('USR-B', 'Person Bravo', ['PERM-061']);

function userRow(n: number) {
  return {
    id: `USR-${String(n)}`,
    hr_employee_no: String(1000 + n),
    short_name: `User ${String(n)}`,
    role_code: 'senior',
    status: 'active',
    execom_officer: false,
    must_change_password: false,
    last_login_at: null,
    created_at: '2026-01-01T00:00:00.000000Z',
    updated_at: '2026-01-02T00:00:00.000000Z',
    row_version: 1,
  };
}
const userRows = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => userRow(from + index));

const settingRows = Array.from({ length: 30 }, (_, n) => ({
  key: `key.${String(n)}`,
  value_type: 'int',
  group: 'g',
  in_force: null,
}));
const settingDetail = (key: string) => ({
  key,
  value_type: 'int',
  group: 'g',
  in_force: null,
  history: Array.from({ length: 20 }, (_, n) => ({
    id: `s${String(n)}`,
    setting_key: key,
    value: String(n),
    value_type: 'int',
    group: 'g',
    effective_from: '2026-01-01',
    reason: 'Saved version',
  })),
});
const lookupRows = Array.from({ length: 30 }, (_, n) => ({
  category: `category_${String(n)}`,
  items: 1,
}));
const lookupItem = {
  id: 'l1',
  category: 'category_29',
  value: 'mall',
  label: 'Mall',
  sort_order: 1,
  is_system: false,
  is_active: true,
};

const mainArea = (page: Page) => page.locator('main');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const account = (page: Page) => page.locator('header').first();

/** The panel has the focus and its top is on screen, below the sticky header. */
async function expectOpened(page: Page, panel: Locator) {
  await expect(panel).toBeFocused();
  await expect
    .poll(async () => {
      const top = (await panel.boundingBox())?.y ?? -1;
      const header = await account(page).boundingBox();
      const height = page.viewportSize()?.height ?? 0;
      return top >= (header?.height ?? 0) && top < height - 100;
    })
    .toBe(true);
}

for (const viewport of [
  { width: 360, height: 780 },
  { width: 1280, height: 800 },
]) {
  test.describe(`opening a row at ${String(viewport.width)} px`, () => {
    test.use({ viewport });

    test('Users: Open shows the detail in view with the focus; Close gives the focus back', async ({
      page,
      context,
    }) => {
      await mock(context, '/admin/users', () => ({ data: userRows(1, 25) }));
      await page.goto('/#/users');
      await button(page, 'Open User 25').click();
      const panel = page.getByRole('group', { name: 'Detail of User 25' });
      await expectOpened(page, panel);
      await expect(panel).toContainText('1025');
      // The same button again brings the panel back into view.
      await button(page, 'Open User 25').click();
      await expectOpened(page, panel);
      await button(page, 'Close detail').click();
      await expect(panel).toHaveCount(0);
      await expect(button(page, 'Open User 25')).toBeFocused();
    });

    test('Settings: History shows the versions in view with the focus', async ({
      page,
      context,
    }) => {
      await mock(context, '/settings', () => ({ data: settingRows }));
      await mock(context, '/settings/key.0', () => ({ data: settingDetail('key.0') }));
      await page.goto('/#/settings');
      await button(page, 'Show history of key.0').click();
      const panel = page.getByRole('group', { name: 'History of key.0' });
      await expect(panel).toContainText('Saved version');
      await expectOpened(page, panel);
    });

    test('Lookups: Items shows the items in view with the focus', async ({ page, context }) => {
      await mock(context, '/lookups', () => ({ data: lookupRows }));
      await mock(context, '/lookups/category_0', () => ({ data: [lookupItem] }));
      await page.goto('/#/lookups');
      await button(page, 'Show items of category_0').click();
      const panel = page.getByRole('group', { name: 'Items of category_0' });
      await expect(panel).toContainText('Mall');
      await expectOpened(page, panel);
    });
  });
}

test.describe('a panel that fails to load', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  const PANELS = [
    {
      name: 'History',
      path: '#/settings',
      list: ['/settings', settingRows] as const,
      detail: ['/settings/key.0', settingDetail('key.0')] as const,
      open: 'Show history of key.0',
      panel: 'History of key.0',
      failed: 'The history could not be loaded.',
      text: 'Saved version',
    },
    {
      name: 'Items',
      path: '#/lookups',
      list: ['/lookups', lookupRows] as const,
      detail: ['/lookups/category_0', [lookupItem]] as const,
      open: 'Show items of category_0',
      panel: 'Items of category_0',
      failed: 'The items could not be loaded.',
      text: 'Mall',
    },
  ];
  for (const item of PANELS) {
    test(`${item.name}: Try again loads it and keeps the focus in the panel`, async ({
      page,
      context,
    }) => {
      await mock(context, item.list[0], () => ({ data: item.list[1] }));
      const calls = await mock(context, item.detail[0], (_query, call) =>
        call === 1 ? BROKEN : { data: item.detail[1] },
      );
      await page.goto(`/${item.path}`);
      await button(page, item.open).click();
      const panel = page.getByRole('group', { name: item.panel });
      await expect(panel.getByRole('alert')).toContainText(item.failed);
      await panel.getByRole('button', { name: 'Try again' }).click();
      await expect(panel).toContainText(item.text);
      await expect(panel).toBeFocused();
      expect(calls).toHaveLength(2);
    });

    test(`${item.name}: a 403 shows permission-denied, no retry, and reads the access again`, async ({
      page,
      context,
    }) => {
      const me = await mock(context, '/auth/me', () => PERSON_A);
      await mock(context, item.list[0], () => ({ data: item.list[1] }));
      await mock(context, item.detail[0], () => DENIED);
      await page.goto(`/${item.path}`);
      await button(page, item.open).click();
      const panel = page.getByRole('group', { name: item.panel });
      await expect(panel).toContainText(DENIED_TEXT);
      await expect(panel).not.toContainText('server text');
      await expect(panel.getByRole('button', { name: 'Try again' })).toHaveCount(0);
      await expect.poll(() => me.length).toBe(2);
    });
  }
});

test.describe('paging and filters', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Load more sends the cursor and adds the next page', async ({ page, context }) => {
    const calls = await mock(context, '/admin/users', (query) =>
      query.get('cursor') === 'next-1'
        ? { data: userRows(3, 4) }
        : { data: userRows(1, 2), nextCursor: 'next-1' },
    );
    await page.goto('/#/users');
    await button(page, 'Load more').click();
    await expect(button(page, 'Open User 4')).toBeVisible();
    await expect(button(page, 'Open User 1')).toBeVisible();
    await expect(button(page, 'Load more')).toHaveCount(0);
    expect(calls.map((query) => query.get('cursor'))).toEqual([null, 'next-1']);
  });

  test('a failed Load more keeps the rows and can be pressed again', async ({ page, context }) => {
    await mock(context, '/admin/users', (_query, call) =>
      call === 1
        ? { data: userRows(1, 2), nextCursor: 'next-1' }
        : call === 2
          ? BROKEN
          : { data: userRows(3, 3) },
    );
    await page.goto('/#/users');
    await button(page, 'Load more').click();
    await expect(mainArea(page)).toContainText('The next page could not be loaded.');
    await expect(button(page, 'Open User 1')).toBeVisible();
    await button(page, 'Load more').click();
    await expect(button(page, 'Open User 3')).toBeVisible();
  });

  test('a 403 on Load more reads the access again and shows permission-denied', async ({
    page,
    context,
  }) => {
    const me = await mock(context, '/auth/me', (_query, call) =>
      call === 1 ? PERSON_A : session('USR-A', 'Person Alpha', ['PERM-061']),
    );
    await mock(context, '/admin/users', (query) =>
      query.has('cursor') ? DENIED : { data: userRows(1, 2), nextCursor: 'next-1' },
    );
    await page.goto('/#/users');
    await button(page, 'Load more').click();
    await expect(mainArea(page)).toContainText(DENIED_TEXT);
    await expect(mainArea(page)).not.toContainText('User 1');
    const sidebar = page.locator('nav[data-nav="sidebar"]');
    await expect(sidebar.getByText('Audit log')).toHaveCount(0);
    await expect(sidebar.getByText('Lookups')).toBeVisible();
    expect(me).toHaveLength(2);
  });

  test('Apply filters sends whole days of Philippine time as UTC, also with Load more', async ({
    page,
    context,
  }) => {
    const row = {
      id: 'A1',
      action: 'AUTH.SIGNED_IN',
      entity: 'user',
      record_id: 'USR-1',
      user_id: 'USR-1',
      hr_employee_no: '1001',
      reason: null,
      created_at: '2026-12-01T08:30:00.000001Z',
    };
    const calls = await mock(context, '/audit', (query) =>
      query.has('cursor')
        ? { data: [{ ...row, id: 'A2', record_id: 'USR-2' }] }
        : { data: [row], nextCursor: 'next-1' },
    );
    await page.goto('/#/audit');
    await expect(mainArea(page)).toContainText('AUTH.SIGNED_IN');
    await page.getByLabel('Entity').fill('user');
    await page.getByLabel('From').fill('2026-12-01');
    await page.getByLabel('To (').fill('2026-12-02');
    await button(page, 'Apply filters').click();
    await expect.poll(() => calls.length).toBe(2);
    await button(page, 'Load more').click();
    await expect(mainArea(page)).toContainText('USR-2');
    const sent = {
      limit: '25',
      entity: 'user',
      from: '2026-11-30T16:00:00.000Z',
      to: '2026-12-02T15:59:59.999Z',
    };
    expect(calls.map((query) => Object.fromEntries(query))).toEqual([
      { limit: '25' },
      sent,
      { ...sent, cursor: 'next-1' },
    ]);
  });

  test('a wrong filter shows its message, takes the focus and sends nothing', async ({
    page,
    context,
  }) => {
    const calls = await mock(context, '/audit', () => ({ data: [] }));
    await page.goto('/#/audit');
    await expect(mainArea(page)).toContainText('No audit entries match these filters.');
    const from = page.getByLabel('From');
    await from.fill('2026-02-30');
    await page.getByLabel('Action').fill('lower');
    await button(page, 'Apply filters').click();
    await expect(from).toHaveAccessibleDescription('Enter a valid date as yyyy-mm-dd.');
    await expect(from).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Action')).toBeFocused();
    await button(page, 'Clear').click();
    await expect(from).not.toHaveAttribute('aria-invalid', 'true');
    // Clear applies no filter at all, which is what was already shown, so still only the first call.
    expect(calls).toHaveLength(1);
  });
});

test.describe('access refresh', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  const focusWindow = (page: Page) =>
    page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
    });
  const sidebar = (page: Page) => page.locator('nav[data-nav="sidebar"]');

  /** Opens Holidays with a clock the test moves; a focus is ignored until 30 s have passed. */
  async function open(page: Page, context: BrowserContext) {
    await page.clock.install({ time: new Date('2026-12-23T00:00:00Z') });
    const holidays = await mock(context, '/holidays', () => ({
      data: [{ id: 'h1', date: '2026-12-25', name: 'Christmas', scope: null, is_active: true }],
    }));
    await page.goto('/#/holidays');
    await expect(mainArea(page)).toContainText('Christmas');
    await page.clock.pauseAt(new Date('2026-12-23T01:00:00Z'));
    // An hour passed, so this focus refreshes and the 30 s count from now, with the clock stopped.
    await focusWindow(page);
    return holidays;
  }

  test('a focus reads the access again, at most every 30 seconds', async ({ page, context }) => {
    let perms = ALL;
    const me = await mock(context, '/auth/me', () => session('USR-A', 'Person Alpha', perms));
    await open(page, context);
    await expect.poll(() => me.length).toBe(2);
    await expect(sidebar(page).getByText('Audit log')).toBeVisible();

    perms = ['PERM-061'];
    await page.clock.runFor(29_000);
    await focusWindow(page);
    await focusWindow(page);
    await page.clock.runFor(900);
    expect(me).toHaveLength(2);
    await expect(sidebar(page).getByText('Audit log')).toBeVisible();

    await page.clock.runFor(200);
    await focusWindow(page);
    await expect(sidebar(page).getByText('Audit log')).toHaveCount(0);
    await focusWindow(page);
    expect(me).toHaveLength(3);
    await expect(mainArea(page)).toContainText('Christmas');
  });

  test('a refresh that names another person replaces the whole session', async ({
    page,
    context,
  }) => {
    await mock(context, '/auth/me', (_query, call) => (call === 1 ? PERSON_A : PERSON_B));
    const holidays = await open(page, context);
    await expect(account(page)).toContainText('Person Bravo');
    await expect(page.locator('body')).not.toContainText('Person Alpha');
    await expect(sidebar(page).getByText('Audit log')).toHaveCount(0);
    await expect(sidebar(page).getByText('Holidays')).toBeVisible();
    await expect(mainArea(page)).toContainText('Christmas');
    // The open screen is loaded again for the new person; no row of the first one is kept.
    expect(holidays).toHaveLength(2);
  });

  test('a refresh that asks for a password change shows that screen', async ({ page, context }) => {
    await mock(context, '/auth/me', (_query, call) =>
      call === 1 ? PERSON_A : session('USR-A', 'Person Alpha', ALL, true),
    );
    await open(page, context);
    await expect(page.getByLabel('Current password', { exact: true })).toBeVisible();
    await expect(mainArea(page)).not.toContainText('Christmas');
  });

  test('a refresh that finds no session returns to sign-in; a failed one keeps the access', async ({
    page,
    context,
  }) => {
    const me = await mock(context, '/auth/me', (_query, call) =>
      call === 1 ? PERSON_A : call === 2 ? BROKEN : { status: 401, code: 'SESSION_EXPIRED' },
    );
    await open(page, context);
    await expect.poll(() => me.length).toBe(2);
    await page.clock.runFor(30_000);
    await expect(sidebar(page).getByText('Audit log')).toBeVisible();
    await focusWindow(page);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(mainArea(page)).toContainText('Your session has ended. Sign in again.');
  });

  for (const late of [PERSON_A, { status: 401, code: 'SESSION_EXPIRED' }] as const) {
    test(`a slow ${'status' in late ? '401' : 'reply'} of an earlier session does not touch the new one`, async ({
      page,
      context,
    }) => {
      let release: (reply: Reply) => void = () => undefined;
      const held = new Promise<Reply>((resolve) => {
        release = resolve;
      });
      const me = await mock(context, '/auth/me', (_query, call) => (call === 1 ? PERSON_A : held));
      await mock(context, '/auth/sign-out', () => ({ data: { signed_out: true } }));
      await mock(context, '/auth/sign-in', () => PERSON_B);
      await open(page, context);
      await expect.poll(() => me.length).toBe(2);
      await button(page, 'Sign out').click();
      await page.getByLabel('Employee ID').fill('9002');
      await page.getByLabel('Password', { exact: true }).fill('made-up-pass-1');
      await button(page, 'Sign in').click();
      await expect(account(page)).toContainText('Person Bravo');

      const landed = page.waitForResponse((response) => response.url().endsWith('/auth/me'));
      release(late);
      await (await landed).finished();
      // Let the page handle the reply before looking.
      await page.evaluate(() => new Promise<void>((done) => queueMicrotask(done)));
      await page.clock.runFor(100);
      await expect(account(page)).toContainText('Person Bravo');
      await expect(sidebar(page).getByText('Audit log')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('Person Alpha');
    });
  }

  test('a 403 on a screen reads the access again at once and drops the hidden items', async ({
    page,
    context,
  }) => {
    const me = await mock(context, '/auth/me', (_query, call) =>
      call === 1 ? PERSON_A : session('USR-A', 'Person Alpha', ['PERM-061']),
    );
    await mock(context, '/audit', () => DENIED);
    await page.goto('/#/audit');
    await expect(mainArea(page)).toContainText(DENIED_TEXT);
    await expect(sidebar(page).getByText('Audit log')).toHaveCount(0);
    expect(me).toHaveLength(2);
  });
});
