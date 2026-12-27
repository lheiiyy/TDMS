import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Page, Route } from '@playwright/test';

// FS-39 PR 3: the import review screen for the two People kinds, the TDD team and the HR masterlist, at 375, 768
// and 1280 px: the kind list, the reconciliation block with the source checksum, possible duplicates, and the
// one-time temporary passwords after a TDD team commit (shown once, gone after "I have noted these" and after a
// reload). The API is mocked at the made-up origin of the production build (fixtures.ts); synthetic data only
// (D096, D097). Screenshots go to test-results/ unless FS39_UPDATE_SCREENS=1.
const UPDATE_SCREENS = process.env.FS39_UPDATE_SCREENS === '1';
const WIDTHS = [
  { width: 375, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];
const SECRET = 'Test-Only-Pw-0001';
const SHA = 'b'.repeat(64);
const stamp = {
  created_at: '2026-12-27T00:00:00.000000Z',
  updated_at: '2026-12-27T00:00:00.000000Z',
};
const counts = (valid: number, invalid: number, committed = 0) => ({
  pending: 0,
  valid,
  invalid,
  already_imported: 0,
  skipped: 0,
  committed,
});

async function mockApi(context: BrowserContext): Promise<{ commits: string[]; reads: number[] }> {
  const commits: string[] = [];
  const reads: number[] = [0];
  let tddStatus = 'verified';
  const answer = (route: Route, status: number, payload: unknown) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': route.request().headers().origin ?? '',
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type, x-tdms-csrf',
        'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
      },
      body: JSON.stringify(payload),
    });
  const batch = (id: string) => {
    const tdd = id === 'IMP-000001';
    const committed = tdd && tddStatus === 'recorded';
    return {
      id,
      kind: tdd ? 'tdd_team' : 'hr_employee',
      status: tdd ? tddStatus : 'validated',
      file_name: tdd ? 'synthetic-team.csv' : 'synthetic-masterlist.csv',
      row_count: tdd ? 2 : 5,
      uploaded_by: 'USR-U',
      submitted_by: tdd ? 'USR-S' : null,
      verified_by: tdd ? 'USR-V' : null,
      reject_reason: null,
      backup_id: null,
      row_version: committed ? 9 : 8,
      ...stamp,
      report: tdd
        ? {
            counts: counts(committed ? 0 : 2, 0, committed ? 2 : 0),
            rejected: [],
            can_submit: false,
          }
        : {
            counts: counts(2, 3),
            rejected: [
              { row_no: 3, errors: [{ field: 'mobile', code: 'POSSIBLE_DUPLICATE' }] },
              { row_no: 4, errors: [{ field: 'hr_employee_no', code: 'DUPLICATE' }] },
              { row_no: 5, errors: [{ field: 'last_name', code: 'REQUIRED' }] },
            ],
            can_submit: false,
            reconciliation: {
              source_rows: 5,
              created: 2,
              matched: 0,
              unchanged: 0,
              review: 2,
              rejected: 1,
              skipped: 0,
              pending: 0,
              source_sha256: SHA,
              reconciled: true,
            },
          },
    };
  };
  await context.route(
    (url) => url.origin === SHELL_API_ORIGIN && url.pathname.startsWith('/api/v1/'),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.slice('/api/v1'.length);
      if (request.method() === 'OPTIONS') return answer(route, 204, null);
      if (path === '/auth/me')
        return answer(route, 200, {
          ok: true,
          data: {
            user: {
              user_id: 'USR-T',
              hr_employee_no: 'TEST-0001',
              short_name: 'Test',
              role_code: 'admin',
            },
            must_change_password: false,
            capabilities: [{ perm: 'PERM-044', scope: 'all' }],
          },
          meta: {},
        });
      if (path === '/imports')
        return answer(route, 200, {
          ok: true,
          data: [batch('IMP-000001'), batch('IMP-000002')].map((b) => ({
            ...b,
            report: undefined,
          })),
          meta: { page: {} },
        });
      const seg = path.split('/');
      if (seg[3] === 'rows') return answer(route, 200, { ok: true, data: [], meta: { page: {} } });
      if (seg[3] === 'commit') {
        commits.push(seg[2]!);
        tddStatus = 'recorded';
        return answer(route, 200, {
          ok: true,
          data: {
            ...batch('IMP-000001'),
            temporary_passwords: [
              { legacy_ref: 'TEST-LEG-1', user_id: 'USR-0010', temporary_password: SECRET },
              { legacy_ref: 'TEST-LEG-2', user_id: 'USR-0011', temporary_password: `${SECRET}b` },
            ],
          },
          meta: {},
        });
      }
      reads[0] = (reads[0] ?? 0) + 1;
      return answer(route, 200, { ok: true, data: batch(seg[2]!), meta: {} });
    },
  );
  return { commits, reads };
}

const main = (page: Page) => page.locator('main');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}
const shot = async (
  page: Page,
  name: string,
  width: number,
  testInfo: { outputPath: (n: string) => string; project: { name: string } },
) => {
  if (testInfo.project.name !== 'chromium') return;
  await page.screenshot({
    path: UPDATE_SCREENS
      ? `../../docs/screens/fs-39/${name}-${String(width)}.png`
      : testInfo.outputPath(`${name}-${String(width)}.png`),
  });
};

for (const { width, height } of WIDTHS) {
  test.describe(`People imports at ${String(width)} px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light' });

    test('offers the TDD team and HR employees kinds', async ({ page, context }) => {
      await mockApi(context);
      await page.goto('/#/imports');
      await expect(page.getByLabel('Kind of import')).toBeVisible();
      const options = await page.getByLabel('Kind of import').locator('option').allInnerTexts();
      expect(options).toContain('TDD team');
      expect(options).toContain('HR employees');
      await noHorizontalScroll(page);
    });

    test('shows the reconciliation, the checksum and the possible duplicates of an HR masterlist', async ({
      page,
      context,
    }, testInfo) => {
      await mockApi(context);
      await page.goto('/#/imports');
      await page.getByLabel('Open import IMP-000002').click();
      await expect(main(page)).toContainText('Reconciliation');
      await expect(main(page)).toContainText('Reconciled: the counts add up');
      await expect(main(page)).toContainText(SHA);
      await expect(page.getByRole('list', { name: 'Possible duplicates' })).toContainText(
        'Row 3: mobile POSSIBLE_DUPLICATE',
      );
      await expect(page.getByRole('list', { name: 'Rejected rows' })).toContainText(
        'Row 5: last_name REQUIRED',
      );
      await noHorizontalScroll(page);
      await shot(page, 'imports-hr', width, testInfo);
    });

    test('shows the temporary passwords once after a TDD team commit', async ({
      page,
      context,
    }, testInfo) => {
      const api = await mockApi(context);
      await page.goto('/#/imports');
      await page.getByLabel('Open import IMP-000001').click();
      await button(page, 'Commit').click();
      await expect(main(page)).toContainText('Temporary passwords');
      await expect(main(page)).toContainText(SECRET);
      expect(api.commits).toEqual(['IMP-000001']);
      await noHorizontalScroll(page);
      await shot(page, 'imports-passwords', width, testInfo);
      // Dismissing clears them; a reload and a second visit never show them again.
      await button(page, 'I have noted these').click();
      await expect(main(page)).not.toContainText(SECRET);
      await page.reload();
      await page.getByLabel('Open import IMP-000001').click();
      await expect(main(page)).toContainText('Committed');
      await expect(main(page)).not.toContainText(SECRET);
      await expect(main(page)).not.toContainText('Temporary passwords');
      const stored = await page.evaluate(
        () =>
          JSON.stringify({ ...localStorage }) +
          JSON.stringify({ ...sessionStorage }) +
          location.href,
      );
      expect(stored).not.toContain(SECRET);
    });
  });
}
