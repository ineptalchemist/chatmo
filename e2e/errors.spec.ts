import { test, expect, type Page } from '@playwright/test';

// Screenshot baselines are rendered in the Linux CI `screenshots` job, never
// locally: font rasterisation and system fonts differ by OS, so a NixOS
// baseline would not match CI. Anywhere else these specs skip and the rest of
// the e2e suite still runs. See playwright.config.ts for the baseline location.
const SCREENSHOT_ENV = process.env.CI === 'true' && process.platform === 'linux';

// /dev/errors is deterministic: fixed ErrorScreen copy, self-hosted fonts, no
// network, no auth. A solo `?screen=<key>` frame is exactly viewport-sized, so
// the screenshot is the whole page.
async function openScreen(
  page: Page,
  screen: string,
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia({ colorScheme });
  await page.goto(`/dev/errors?screen=${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
  );
  await expect(page.locator('.frame')).toBeVisible();
  await expect(page.locator('.error-card')).toBeVisible();
}

const SCREENSHOT_OPTIONS = { animations: 'disabled', caret: 'hide' } as const;

test.describe('errors mobile screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 390, height: 844 } });

  test('errors mobile 404 (light)', async ({ page }) => {
    await openScreen(page, 'mobile-404', 'light');
    await expect(page).toHaveScreenshot('errors-mobile-404-light.png', SCREENSHOT_OPTIONS);
  });

  test('errors mobile 404 (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-404', 'dark');
    await expect(page).toHaveScreenshot('errors-mobile-404-dark.png', SCREENSHOT_OPTIONS);
  });

  test('errors mobile 500 (light)', async ({ page }) => {
    await openScreen(page, 'mobile-500', 'light');
    await expect(page).toHaveScreenshot('errors-mobile-500-light.png', SCREENSHOT_OPTIONS);
  });

  test('errors mobile 500 (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-500', 'dark');
    await expect(page).toHaveScreenshot('errors-mobile-500-dark.png', SCREENSHOT_OPTIONS);
  });
});

test.describe('errors desktop screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('errors desktop 404 (light)', async ({ page }) => {
    await openScreen(page, 'desktop-404', 'light');
    await expect(page).toHaveScreenshot('errors-desktop-404-light.png', SCREENSHOT_OPTIONS);
  });

  test('errors desktop 404 (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-404', 'dark');
    await expect(page).toHaveScreenshot('errors-desktop-404-dark.png', SCREENSHOT_OPTIONS);
  });

  test('errors desktop 500 (light)', async ({ page }) => {
    await openScreen(page, 'desktop-500', 'light');
    await expect(page).toHaveScreenshot('errors-desktop-500-light.png', SCREENSHOT_OPTIONS);
  });

  test('errors desktop 500 (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-500', 'dark');
    await expect(page).toHaveScreenshot('errors-desktop-500-dark.png', SCREENSHOT_OPTIONS);
  });
});
