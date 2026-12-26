import { test, expect, type Page } from '@playwright/test';

// Screenshot baselines are rendered in the Linux CI `screenshots` job, never
// locally: font rasterisation and system fonts differ by OS, so a NixOS
// baseline would not match CI. Anywhere else these specs skip and the rest of
// the e2e suite still runs. See playwright.config.ts for the baseline location.
const SCREENSHOT_ENV = process.env.CI === 'true' && process.platform === 'linux';

// /dev/profile is deterministic: fixed fixture cast, self-hosted fonts, no
// network and no avatar requests. A solo `?screen=<key>` frame is exactly
// viewport-sized, so the screenshot is the whole page.
async function openScreen(
  page: Page,
  screen: string,
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia({ colorScheme });
  await page.goto(`/dev/profile?screen=${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
  );
  await expect(page.locator('.frame')).toBeVisible();
  await expect(page.locator('.topbar .profile-button')).toBeVisible();
  await expect(page.locator('.friends-layout .identity__name')).toBeVisible();
}

const SCREENSHOT_OPTIONS = { animations: 'disabled', caret: 'hide' } as const;

test.describe('profile mobile screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 390, height: 844 } });

  test('profile mobile populated (light)', async ({ page }) => {
    await openScreen(page, 'mobile-populated', 'light');
    await expect(page).toHaveScreenshot('profile-mobile-populated-light.png', SCREENSHOT_OPTIONS);
  });

  test('profile mobile populated (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-populated', 'dark');
    await expect(page).toHaveScreenshot('profile-mobile-populated-dark.png', SCREENSHOT_OPTIONS);
  });

  test('profile mobile empty (light)', async ({ page }) => {
    await openScreen(page, 'mobile-empty', 'light');
    await expect(page).toHaveScreenshot('profile-mobile-empty-light.png', SCREENSHOT_OPTIONS);
  });

  test('profile mobile empty (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-empty', 'dark');
    await expect(page).toHaveScreenshot('profile-mobile-empty-dark.png', SCREENSHOT_OPTIONS);
  });
});

test.describe('profile desktop screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('profile desktop populated (light)', async ({ page }) => {
    await openScreen(page, 'desktop-populated', 'light');
    await expect(page).toHaveScreenshot('profile-desktop-populated-light.png', SCREENSHOT_OPTIONS);
  });

  test('profile desktop populated (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-populated', 'dark');
    await expect(page).toHaveScreenshot('profile-desktop-populated-dark.png', SCREENSHOT_OPTIONS);
  });

  test('profile desktop empty (light)', async ({ page }) => {
    await openScreen(page, 'desktop-empty', 'light');
    await expect(page).toHaveScreenshot('profile-desktop-empty-light.png', SCREENSHOT_OPTIONS);
  });

  test('profile desktop empty (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-empty', 'dark');
    await expect(page).toHaveScreenshot('profile-desktop-empty-dark.png', SCREENSHOT_OPTIONS);
  });
});
