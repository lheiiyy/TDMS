import { expect, test } from './fixtures';
import type { Locator, Page } from '@playwright/test';

// FS-15 acceptance: usable at 360, 768 and 1280 px; focus visible; no horizontal scroll;
// touch targets at least 44 by 44 px; screenshots.
//
// Screenshots go to test-results/ by default. Set FS15_UPDATE_SCREENS=1 to refresh the committed
// screenshots in docs/screens/fs-15/ instead.
const UPDATE_SCREENS = process.env.FS15_UPDATE_SCREENS === '1';

type NavName = 'bottom-bar' | 'rail' | 'sidebar';

const WIDTHS: { width: number; height: number; nav: NavName }[] = [
  { width: 360, height: 780, nav: 'bottom-bar' },
  { width: 768, height: 1024, nav: 'sidebar' },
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
      const name = `shell-${browserName}-${width}.png`;
      await page.screenshot({
        path: UPDATE_SCREENS
          ? `${testInfo.project.testDir}/../../../docs/screens/fs-15/${name}`
          : testInfo.outputPath(name),
      });
    });
  });
}

test.describe('sidebar and rail at 768 px (FS-15-EXACT2)', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test('the full 236 px sidebar is the default from 760 px', async ({ page }) => {
    await page.goto('/#/dashboard');
    await expect(nav(page, 'sidebar')).toBeVisible();
    await expect(nav(page, 'rail')).toHaveCount(0);
    expect((await nav(page, 'sidebar').boundingBox())!.width).toBeCloseTo(236, 0);
    await expect(nav(page, 'sidebar').getByText('Store visits')).toBeVisible();
    await page.setViewportSize({ width: 760, height: 900 });
    await expect(nav(page, 'sidebar')).toBeVisible();
    await page.setViewportSize({ width: 759, height: 900 });
    await expect(nav(page, 'sidebar')).toBeHidden();
    await expect(nav(page, 'bottom-bar')).toBeVisible();
  });

  test('the collapse button reaches the rail and the rail toggle expands back, by keyboard', async ({
    page,
  }) => {
    await page.goto('/#/dashboard');
    const collapse = nav(page, 'sidebar').locator('button[data-nav-toggle="sidebar"]');
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await tabUntil(page, isFocused, collapse);
    await page.keyboard.press('Enter');

    const rail = nav(page, 'rail');
    const toggle = rail.locator('button[aria-controls="rail-items"]');
    await expect(rail).toBeVisible();
    await expect(nav(page, 'sidebar')).toHaveCount(0);
    // A collapsed rail shows no label text; the icon link is named by aria-label and has a title.
    const link = rail.getByRole('link', { name: 'Store visits' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('title', 'Store visits');
    await expect(rail.getByText('Store visits')).toHaveCount(0);
    expect(((await link.textContent()) ?? '').trim()).toBe('');
    // Focus moved to the rail toggle, so the next key press can expand it again.
    await expect(toggle).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      768,
    );

    await page.keyboard.press('Space');
    await expect(nav(page, 'sidebar')).toBeVisible();
    await expect(nav(page, 'rail')).toHaveCount(0);
    await expect(collapse).toBeFocused();
  });

  test('the collapsed state is for this page session only: a reload shows the sidebar', async ({
    page,
  }) => {
    await page.goto('/#/dashboard');
    await nav(page, 'sidebar').locator('button[data-nav-toggle="sidebar"]').click();
    await expect(nav(page, 'rail')).toBeVisible();
    await page.reload();
    await expect(nav(page, 'sidebar')).toBeVisible();
  });

  test('every collapsed icon link has an accessible name and a title', async ({ page }) => {
    await page.goto('/#/dashboard');
    await nav(page, 'sidebar').locator('button[data-nav-toggle="sidebar"]').click();
    const links = nav(page, 'rail').locator('#rail-items a');
    await expect(links).toHaveCount(18);
    for (let i = 0; i < 18; i += 1) {
      const name = await links.nth(i).getAttribute('aria-label');
      expect(name, `link ${i}`).toBeTruthy();
      await expect(links.nth(i)).toHaveAttribute('title', name!);
    }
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

  test('every target in the sheet is at least 44 by 44 px', async ({ page }) => {
    await page.goto('/#/dashboard');
    await nav(page, 'bottom-bar').getByRole('button', { name: 'More' }).click();
    const sheet = page.getByRole('dialog', { name: 'All modules' });
    await expect(sheet).toBeVisible();
    const targets = sheet.locator('a, button');
    await expect(targets).toHaveCount(19);
    for (let i = 0; i < 19; i += 1) {
      const target = targets.nth(i);
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      expect(box, `target ${i}`).not.toBeNull();
      expect(box!.width, `target ${i} width`).toBeGreaterThanOrEqual(44);
      expect(box!.height, `target ${i} height`).toBeGreaterThanOrEqual(44);
    }
  });

  test('closes when the viewport grows to 768 px and moves focus to the main content', async ({
    page,
  }) => {
    await page.goto('/#/dashboard');
    const more = nav(page, 'bottom-bar').getByRole('button', { name: 'More' });
    await more.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'All modules' });
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true);

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(sheet).toBeHidden();
    await expect(page.locator('#more-sheet')).toHaveCount(0);
    // The More button is hidden at this width (out of the accessibility tree), so find it by CSS.
    const hiddenMore = nav(page, 'bottom-bar').locator('button[aria-controls="more-sheet"]');
    await expect(hiddenMore).toBeHidden();
    await expect(hiddenMore).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#main-content')).toBeFocused();
    const active = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return {
        tag: el?.tagName,
        id: el?.id,
        visible: !!el && el.checkVisibility() && el.getClientRects().length > 0,
      };
    });
    expect(active.tag).not.toBe('BODY');
    expect(active.id).toBe('main-content');
    expect(active.visible).toBe(true);

    // Back on a phone width the sheet stays closed until More is pressed again.
    await page.setViewportSize({ width: 360, height: 780 });
    await expect(page.locator('#more-sheet')).toHaveCount(0);
  });
});

test.describe('theme', () => {
  test('follows the system colour scheme', async ({ browser }) => {
    for (const [colorScheme, background] of [
      ['light', 'rgb(244, 245, 239)'],
      ['dark', 'rgb(26, 26, 18)'],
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
