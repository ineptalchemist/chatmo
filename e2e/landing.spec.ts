import { test, expect, type Page } from '@playwright/test';

// Screenshot baselines are rendered in the Linux CI `screenshots` job, never
// locally: font rasterisation and system fonts differ by OS, so a NixOS
// baseline would not match CI. Anywhere else these specs skip and the rest of
// the e2e suite still runs. See playwright.config.ts for the baseline location.
const SCREENSHOT_ENV = process.env.CI === 'true' && process.platform === 'linux';

// /dev/landing is deterministic: local postcard SVGs, self-hosted fonts, no
// network, no auth. A solo `?screen=<key>` frame is exactly viewport-sized, so
// the screenshot is the whole page.
async function openScreen(
  page: Page,
  screen: string,
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia({ colorScheme });
  await page.goto(`/dev/landing?screen=${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
  );
  await expect(page.locator('.frame')).toBeVisible();
  await expect(page.locator('#sign-in-title')).toBeVisible();
}

const SCREENSHOT_OPTIONS = { animations: 'disabled', caret: 'hide' } as const;

test.describe('landing mobile screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 390, height: 844 } });

  test('landing mobile (light)', async ({ page }) => {
    await openScreen(page, 'mobile-landing', 'light');
    await expect(page).toHaveScreenshot('landing-mobile-light.png', SCREENSHOT_OPTIONS);
  });

  test('landing mobile (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-landing', 'dark');
    await expect(page).toHaveScreenshot('landing-mobile-dark.png', SCREENSHOT_OPTIONS);
  });
});

test.describe('landing desktop screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('landing desktop (light)', async ({ page }) => {
    await openScreen(page, 'desktop-landing', 'light');
    await expect(page).toHaveScreenshot('landing-desktop-light.png', SCREENSHOT_OPTIONS);
  });

  test('landing desktop (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-landing', 'dark');
    await expect(page).toHaveScreenshot('landing-desktop-dark.png', SCREENSHOT_OPTIONS);
  });
});
