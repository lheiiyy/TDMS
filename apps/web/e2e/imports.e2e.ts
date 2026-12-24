import { expect, test, SHELL_API_ORIGIN } from './fixtures';
import type { BrowserContext, Page, Route } from '@playwright/test';

// FS-31 PR 2: the import review screen at 360, 768 and 1280 px: upload a synthetic CSV, dry run, fix a row,
// skip a row, submit, verify, commit, run the same file again (nothing new), a stale-version conflict, and a role
// without the capability. The API is mocked at the made-up origin of the production build (see fixtures.ts);
// nothing real is called. Synthetic data only. Screenshots go to test-results/ unless FS31_UPDATE_SCREENS=1.
const UPDATE_SCREENS = process.env.FS31_UPDATE_SCREENS === '1';
const WIDTHS = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];
const CSV = [
  'ref,name,score',
  'P-001,Ana Synthetic,80',
  ',Ben Synthetic,75',
  'P-003,Cy Synthetic,abc',
].join('\n');

interface Row {
  id: string;
  row_no: number;
  values: Record<string, string>;
  row_status: string;
  errors: { field: string; code: string }[];
  decision: string | null;
  legacy_ref: string | null;
  row_version: number;
}
interface Batch {
  id: string;
  status: string;
  file_name: string | null;
  submitted_by: string | null;
  row_version: number;
  rows: Row[];
}
interface Sent {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown> | undefined;
}

const stamp = {
  created_at: '2026-12-21T00:00:00.000000Z',
  updated_at: '2026-12-21T00:00:00.000000Z',
};

function check(values: Record<string, string>, imported: Set<string>) {
  const errors: { field: string; code: string }[] = [];
  if ((values.ref ?? '').trim() === '') errors.push({ field: 'legacy_ref', code: 'REQUIRED' });
  if (!/^\d+$/.test(values.score ?? '')) errors.push({ field: 'score', code: 'FORMAT' });
  const status =
    errors.length > 0 ? 'invalid' : imported.has(values.ref ?? '') ? 'already_imported' : 'valid';
  return { errors, status };
}

async function mockApi(
  context: BrowserContext,
  options: {
    capabilities?: string[];
    conflictOnce?: boolean;
    roleCode?: string;
    noImporter?: boolean;
  } = {},
): Promise<{ sent: Sent[]; signInAs: (userId: string) => void }> {
  const sent: Sent[] = [];
  let me = 'USR-T';
  const batches: Batch[] = [];
  const imported = new Set<string>();
  let conflict = options.conflictOnce ?? false;
  const caps = options.capabilities ?? ['PERM-044'];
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
  const view = (b: Batch) => ({
    id: b.id,
    kind: 'history',
    status: b.status,
    file_name: b.file_name,
    row_count: b.rows.length,
    uploaded_by: 'USR-T',
    submitted_by: b.submitted_by,
    verified_by: null,
    reject_reason: null,
    backup_id: null,
    row_version: b.row_version,
    ...stamp,
  });
  const detail = (b: Batch) => {
    const counts = {
      pending: 0,
      valid: 0,
      invalid: 0,
      already_imported: 0,
      skipped: 0,
      committed: 0,
    };
    for (const r of b.rows) counts[r.row_status as keyof typeof counts] += 1;
    const total = b.rows.length;
    return {
      ...view(b),
      report: {
        counts,
        rejected: b.rows
          .filter((r) => r.row_status === 'invalid')
          .map((r) => ({ row_no: r.row_no, errors: r.errors })),
        can_submit:
          b.status === 'validated' && total > 0 && counts.pending === 0 && counts.invalid === 0,
      },
    };
  };
  await context.route(
    (url) => url.origin === SHELL_API_ORIGIN && url.pathname.startsWith('/api/v1/'),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.slice('/api/v1'.length);
      if (request.method() === 'OPTIONS') return answer(route, 204, null);
      if (path === '/auth/me') {
        return answer(route, 200, {
          ok: true,
          data: {
            user: {
              user_id: me,
              hr_employee_no: '9001',
              short_name: 'Test',
              role_code: options.roleCode ?? 'admin',
            },
            must_change_password: false,
            capabilities: caps.map((perm) => ({ perm, scope: 'all' })),
          },
          meta: {},
        });
      }
      const body = request.postDataJSON() as Record<string, unknown> | undefined;
      if (request.method() !== 'GET') sent.push({ method: request.method(), path, body });
      const seg = path.split('/');
      const batch = batches.find((b) => b.id === seg[2]);
      if (path === '/imports' && request.method() === 'GET')
        return answer(route, 200, { ok: true, data: batches.map(view), meta: { page: {} } });
      if (path === '/imports' && request.method() === 'POST' && options.noImporter) {
        return answer(route, 422, {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: 'x',
            fields: [{ path: 'kind', code: 'VALUE', message: 'x' }],
          },
          meta: {},
        });
      }
      if (path === '/imports' && request.method() === 'POST') {
        const created: Batch = {
          id: `IMP-00000${String(batches.length + 1)}`,
          status: 'uploaded',
          file_name: null,
          submitted_by: null,
          row_version: 1,
          rows: [],
        };
        batches.push(created);
        return answer(route, 201, { ok: true, data: detail(created), meta: {} });
      }
      if (!batch) return answer(route, 404, { ok: false, error: { code: 'NOT_FOUND' }, meta: {} });
      if (seg[3] === undefined)
        return answer(route, 200, { ok: true, data: detail(batch), meta: {} });
      if (seg[3] === 'rows' && request.method() === 'GET') {
        const wanted = url.searchParams.get('status') ?? '';
        const list = batch.rows.filter((r) => wanted === '' || r.row_status === wanted);
        return answer(route, 200, { ok: true, data: list, meta: { page: {} } });
      }
      if (seg[3] === 'rows' && request.method() === 'PATCH') {
        const row = batch.rows.find((r) => r.id === seg[4])!;
        if (conflict) {
          conflict = false;
          return answer(route, 409, {
            ok: false,
            error: { code: 'CONFLICT', message: 'x' },
            meta: {},
          });
        }
        const decision = String(body?.decision);
        row.decision = decision;
        row.row_version += 1;
        if (decision === 'skip') row.row_status = 'skipped';
        else {
          row.values = { ...row.values, ...(body?.values as Record<string, string>) };
          const c = check(row.values, imported);
          row.errors = c.errors;
          row.row_status = c.status;
          row.legacy_ref = row.values.ref ?? null;
        }
        batch.row_version += 1;
        return answer(route, 200, { ok: true, data: row, meta: {} });
      }
      if (seg[3] === 'upload') {
        const lines = String(body?.csv).split('\n');
        const head = lines[0]!.split(',');
        batch.file_name = String(body?.file_name);
        batch.rows = lines.slice(1).map((line, i) => {
          const cells = line.split(',');
          return {
            id: `IMR-${String(batch.id.slice(-1)).padStart(3, '0')}${String(i + 1).padStart(3, '0')}`,
            row_no: i + 1,
            values: Object.fromEntries(head.map((h, k) => [h, cells[k] ?? ''])),
            row_status: 'pending',
            errors: [],
            decision: null,
            legacy_ref: null,
            row_version: 1,
          };
        });
        batch.row_version += 1;
      } else if (seg[3] === 'validate') {
        for (const r of batch.rows) {
          if (r.row_status === 'skipped') continue;
          const c = check(r.values, imported);
          r.errors = c.errors;
          r.row_status = c.status;
          r.legacy_ref = r.values.ref ?? null;
        }
        batch.status = 'validated';
        batch.row_version += 1;
      } else if (seg[3] === 'submit') {
        batch.status = 'submitted';
        batch.submitted_by = me;
      } else if (seg[3] === 'reject') batch.status = 'rejected';
      else if (seg[3] === 'verify') batch.status = 'verified';
      else if (seg[3] === 'commit') {
        batch.status = 'recorded';
        for (const r of batch.rows)
          if (r.row_status === 'valid') {
            r.row_status = 'committed';
            imported.add(r.values.ref ?? '');
          }
      }
      if (seg[3] !== 'upload' && seg[3] !== 'validate') batch.row_version += 1;
      return answer(route, 200, { ok: true, data: detail(batch), meta: {} });
    },
  );
  return {
    sent,
    signInAs: (userId) => {
      me = userId;
    },
  };
}

const main = (page: Page) => page.locator('main');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function newImportWithFile(page: Page) {
  await button(page, 'New import').click();
  await expect(page.locator('h1')).toContainText('Import IMP-');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'synthetic.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await expect(main(page)).toContainText('synthetic.csv');
  await button(page, 'Run dry run').click();
  await expect(main(page)).toContainText('Validated');
}

for (const { width, height } of WIDTHS) {
  test.describe(`imports at ${String(width)} px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light' });

    test('uploads, dry runs, fixes, skips, submits, verifies, commits and finds nothing new on a re-run', async ({
      page,
      context,
    }, testInfo) => {
      const api = await mockApi(context);
      await page.goto('/#/imports');
      await expect(page.locator('h1')).toHaveText('Imports');
      await expect(main(page)).toContainText('There are no imports yet.');
      await newImportWithFile(page);
      // The review report: one valid row, two invalid rows with their codes, and submit is not offered yet.
      await expect(main(page)).toContainText('Row 2: legacy_ref REQUIRED');
      await expect(main(page)).toContainText('Row 3: score FORMAT');
      await expect(page.getByText('Choose CSV file')).toHaveCount(0);
      await expect(button(page, 'Submit for verification')).toHaveCount(0);
      await noHorizontalScroll(page);
      if (testInfo.project.name === 'chromium') {
        await page.screenshot({
          path: UPDATE_SCREENS
            ? `../../docs/screens/fs-31/review-${String(width)}.png`
            : testInfo.outputPath(`review-${String(width)}.png`),
        });
      }
      // Fix row 2, skip row 3.
      await page.getByLabel('Fix or skip row 2').click();
      await page.getByLabel('ref', { exact: true }).fill('P-002');
      await button(page, 'Save fix').click();
      await expect(main(page)).not.toContainText('Row 2: legacy_ref REQUIRED');
      await page.getByLabel('Fix or skip row 3').click();
      await button(page, 'Skip row').click();
      await expect(button(page, 'Submit for verification')).toBeVisible();
      await button(page, 'Submit for verification').click();
      await expect(page.locator('h1').locator('xpath=following-sibling::p[1]')).toContainText(
        'Submitted',
      );
      await expect(page.getByLabel('Fix or skip row 1')).toHaveCount(0);
      // The submitter cannot decide (RULE-010): the actions are hidden. A second person verifies and commits.
      await expect(button(page, 'Verify')).toHaveCount(0);
      await expect(button(page, 'Reject import')).toHaveCount(0);
      api.signInAs('USR-V');
      await page.reload();
      await page.getByLabel('Open import IMP-000001').click();
      await button(page, 'Verify').click();
      await expect(button(page, 'Commit')).toBeVisible();
      await button(page, 'Commit').click();
      await expect(page.locator('h1').locator('xpath=following-sibling::p[1]')).toContainText(
        'Committed',
      );
      await expect(button(page, 'Commit')).toHaveCount(0);
      expect(api.sent.map((s) => s.path)).toEqual([
        '/imports',
        '/imports/IMP-000001/upload',
        '/imports/IMP-000001/validate',
        '/imports/IMP-000001/rows/IMR-001002',
        '/imports/IMP-000001/rows/IMR-001003',
        '/imports/IMP-000001/submit',
        '/imports/IMP-000001/verify',
        '/imports/IMP-000001/commit',
      ]);
      // The same file again: the rows that were committed are reported as already imported, none is new.
      await button(page, 'Back to imports').click();
      await newImportWithFile(page);
      await expect(main(page)).toContainText('Already imported');
      const counts = await page.locator('dl').first().innerText();
      expect(counts.replace(/\s+/g, ' ')).toContain('Valid 0');
      await noHorizontalScroll(page);
    });

    test('a stale row answers a conflict and asks for a reload', async ({ page, context }) => {
      await mockApi(context, { conflictOnce: true });
      await page.goto('/#/imports');
      await newImportWithFile(page);
      await page.getByLabel('Fix or skip row 2').click();
      await button(page, 'Skip row').click();
      await expect(main(page)).toContainText('This import changed while you were working.');
      await expect(button(page, 'Reload')).toBeVisible();
      await button(page, 'Reload').click();
      await expect(button(page, 'Reload')).toHaveCount(0);
    });

    test('Cancel clears a stale conflict', async ({ page, context }) => {
      await mockApi(context, { conflictOnce: true });
      await page.goto('/#/imports');
      await newImportWithFile(page);
      await page.getByLabel('Fix or skip row 2').click();
      await button(page, 'Skip row').click();
      await expect(button(page, 'Reload')).toBeVisible();
      await button(page, 'Cancel').click();
      await page.getByLabel('Fix or skip row 2').click();
      await expect(button(page, 'Reload')).toHaveCount(0);
    });

    test('the uploader cannot decide, and a rejected import shows no reject form', async ({
      page,
      context,
    }) => {
      const api = await mockApi(context);
      await page.goto('/#/imports');
      await newImportWithFile(page);
      await expect(button(page, 'Reject import')).toHaveCount(0);
      api.signInAs('USR-V');
      await page.reload();
      await page.getByLabel('Open import IMP-000001').click();
      await button(page, 'Reject import').click();
      await page.getByLabel('Reason for rejecting').fill('Wrong file.');
      await button(page, 'Confirm reject').click();
      await expect(page.getByLabel('Reason for rejecting')).toHaveCount(0);
      await expect(button(page, 'Confirm reject')).toHaveCount(0);
      await expect(button(page, 'Reject import')).toHaveCount(0);
    });

    test('a person whose role may not decide this kind sees no verify, commit or reject', async ({
      page,
      context,
    }) => {
      const api = await mockApi(context, { roleCode: 'trainer' });
      await page.goto('/#/imports');
      await newImportWithFile(page);
      await page.getByLabel('Fix or skip row 2').click();
      await page.getByLabel('ref', { exact: true }).fill('P-002');
      await button(page, 'Save fix').click();
      await page.getByLabel('Fix or skip row 3').click();
      await button(page, 'Skip row').click();
      await button(page, 'Submit for verification').click();
      await expect(main(page)).toContainText('Submitted');
      api.signInAs('USR-V');
      await page.reload();
      await page.getByLabel('Open import IMP-000001').click();
      await expect(main(page)).toContainText('Submitted');
      await expect(button(page, 'Verify')).toHaveCount(0);
      await expect(button(page, 'Commit')).toHaveCount(0);
      await expect(button(page, 'Reject import')).toHaveCount(0);
    });

    test('a kind with no importer says so in plain text', async ({ page, context }, testInfo) => {
      await mockApi(context, { noImporter: true });
      await page.goto('/#/imports');
      await button(page, 'New import').click();
      await expect(main(page)).toContainText('No importer is installed for this kind.');
      await noHorizontalScroll(page);
      if (testInfo.project.name === 'chromium') {
        await page.screenshot({
          path: UPDATE_SCREENS
            ? `../../docs/screens/fs-32/no-importer-${String(width)}.png`
            : testInfo.outputPath(`no-importer-${String(width)}.png`),
        });
      }
    });

    test('a role without the capability sees the denied page', async ({ page, context }) => {
      await mockApi(context, { capabilities: ['PERM-061'] });
      await page.goto('/#/imports');
      await expect(main(page)).toContainText('You do not have access');
      await expect(button(page, 'New import')).toHaveCount(0);
    });
  });
}
