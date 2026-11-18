import { expect, test, type Locator, type Page } from '@playwright/test';

// FS-15 acceptance: usable at 360, 768 and 1280 px; focus visible; no horizontal scroll;
// touch targets at least 44 by 44 px; screenshots in docs/screens/fs-15/.

type NavName = 'bottom-bar' | 'rail' | 'sidebar';

const WIDTHS: { width: number; height: number; nav: NavName }[] = [
  { width: 360, height: 780, nav: 'bottom-bar' },
  { width: 768, height: 1024, nav: 'rail' },
  { width: 1280, height: 800, nav: 'sidebar' },
];

const ALL_NAVS: NavName[] = ['bottom-bar', 'rail', 'sidebar'];

function nav(page: Page, name: NavName): Locator {
  return page.locator(`nav[data-nav="${name}"]`);
}

async function focusedOutline(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const style = getComputedStyle(el);
    return {
      text: (el.textContent ?? '').trim(),
      href: el.getAttribute('href'),
      tag: el.tagName,
      outlineStyle: style.outlineStyle,
      outlineWidth: parseFloat(style.outlineWidth),
    };
  });
}

async function tabUntil(page: Page, matches: (el: Locator) => Promise<boolean>, target: Locator) {
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    if (await matches(target)) return;
  }
  throw new Error('Tab did not reach the target');
}

const isFocused = (el: Locator) => el.evaluate((node) => node === document.activeElement);

for (const { width, height, nav: expected } of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light' });

    test.beforeEach(async ({ page }) => {
      await page.goto('/#/dashboard');
      await expect(page.locator('h1')).toHaveText('Dashboard');
    });

    test('shows only the navigation for this width', async ({ page }) => {
      for (const name of ALL_NAVS) {
        if (name === expected) await expect(nav(page, name)).toBeVisible();
        else await expect(nav(page, name)).toBeHidden();
      }
      await expect(page.locator('main')).toHaveCount(1);
      await expect(page.getByText('This module is not built yet.')).toBeVisible();
    });

    test('has no horizontal scroll', async ({ page }) => {
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
    });

    test('Tab reaches the skip link, then the first nav item, with a visible focus ring', async ({
      page,
    }) => {
      await page.keyboard.press('Tab');
      const skip = await focusedOutline(page);
      expect(skip.text).toBe('Skip to main content');
      expect(skip.outlineStyle).not.toBe('none');
      expect(skip.outlineWidth).toBeGreaterThanOrEqual(2);
      await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeVisible();

      const first = nav(page, expected).locator('a').first();
      await tabUntil(page, isFocused, first);
      const item = await focusedOutline(page);
      expect(item.href).toBe('#/dashboard');
      expect(item.outlineStyle).not.toBe('none');
      expect(item.outlineWidth).toBeGreaterThanOrEqual(2);
    });

    test('the skip link moves focus to main and keeps the route', async ({ page }) => {
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('main-content');
      expect(await page.evaluate(() => window.location.hash)).toBe('#/dashboard');
    });

    test('every navigation target is at least 44 by 44 px', async ({ page }) => {
      const targets = nav(page, expected).locator('a, button');
      const count = await targets.count();
      expect(count).toBeGreaterThan(0);
      for (let i = 0; i < count; i += 1) {
        const box = await targets.nth(i).boundingBox();
        expect(box, `target ${i}`).not.toBeNull();
        expect(box!.width, `target ${i} width`).toBeGreaterThanOrEqual(44);
        expect(box!.height, `target ${i} height`).toBeGreaterThanOrEqual(44);
      }
    });

    test('a nav item opens its placeholder page and is marked current', async ({ page }) => {
      const link = nav(page, expected).locator('a[href="#/capar"]');
      await link.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#\/capar$/);
      await expect(page.locator('h1')).toHaveText('CAPAR');
      await expect(link).toHaveAttribute('aria-current', 'page');
    });

    test('screenshot', async ({ page, browserName }, testInfo) => {
      await page.screenshot({
        path: `${testInfo.project.testDir}/../../../docs/screens/fs-15/shell-${browserName}-${width}.png`,
      });
    });
  });
}

test.describe('rail at 768 px', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test('the toggle expands and collapses the labels by keyboard', async ({ page }) => {
    await page.goto('/#/dashboard');
    const rail = nav(page, 'rail');
    const toggle = rail.locator('button[aria-controls="rail-items"]');
    // A collapsed rail keeps the label for screen readers only (sr-only: a 1 px clipped box).
    const labelWidth = async () => (await rail.getByText('Store visits').boundingBox())!.width;
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await labelWidth()).toBeLessThanOrEqual(1);
    const collapsed = (await rail.boundingBox())!.width;

    await tabUntil(page, isFocused, toggle);
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await labelWidth()).toBeGreaterThan(20);
    expect((await rail.boundingBox())!.width).toBeGreaterThan(collapsed);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      768,
    );

    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await labelWidth()).toBeLessThanOrEqual(1);
  });
});

test.describe('More sheet at 360 px', () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test('opens by keyboard, closes on Escape and returns focus to More', async ({ page }) => {
    await page.goto('/#/dashboard');
    const more = nav(page, 'bottom-bar').getByRole('button', { name: 'More' });
    await tabUntil(page, isFocused, more);
    await page.keyboard.press('Enter');

    const sheet = page.getByRole('dialog', { name: 'All modules' });
    await expect(sheet).toBeVisible();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(await sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    await expect(sheet.locator('a')).toHaveCount(18);

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
  });

  test('a module in the sheet opens by keyboard', async ({ page }) => {
    await page.goto('/#/dashboard');
    const more = nav(page, 'bottom-bar').getByRole('button', { name: 'More' });
    await more.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'All modules' });
    await tabUntil(page, isFocused, sheet.locator('a[href="#/library"]'));
    await page.keyboard.press('Enter');
    await expect(page.locator('h1')).toHaveText('Library');
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();
  });
});

test.describe('theme', () => {
  test('follows the system colour scheme', async ({ browser }) => {
    for (const [colorScheme, background] of [
      ['light', 'rgb(255, 255, 255)'],
      ['dark', 'rgb(15, 23, 42)'],
    ] as const) {
      const context = await browser.newContext({ colorScheme });
      const page = await context.newPage();
      await page.goto('/#/dashboard');
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
        background,
      );
      await context.close();
    }
  });
});

test.describe('overflow', () => {
  test('has no horizontal scroll from 320 to 1920 px', async ({ page }) => {
    await page.goto('/#/store-health');
    for (const width of [320, 360, 414, 600, 767, 768, 900, 1023, 1024, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth, `at ${width} px`).toBeLessThanOrEqual(width);
    }
  });
});
