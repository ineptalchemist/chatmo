import { test, expect, type Page } from '@playwright/test';

// Screenshot baselines are rendered in the Linux CI `screenshots` job, never
// locally: font rasterisation and system fonts differ by OS, so a NixOS
// baseline would not match CI. Anywhere else these specs skip and the rest of
// the e2e suite still runs. See playwright.config.ts for the baseline location.
const SCREENSHOT_ENV = process.env.CI === 'true' && process.platform === 'linux';

// /dev/messages is deterministic: fixed NOW, local fixture cast, self-hosted
// fonts, no network and no avatar requests. A solo `?screen=<key>` frame is
// exactly viewport-sized, so the screenshot is the whole page.
async function openScreen(
  page: Page,
  screen: string,
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia({ colorScheme });
  await page.goto(`/dev/messages?screen=${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
  );
  await expect(page.locator('.frame')).toBeVisible();
  await expect(page.locator('.messages-topbar .profile-button')).toBeVisible();
}

const SCREENSHOT_OPTIONS = { animations: 'disabled', caret: 'hide' } as const;

test.describe('messages mobile screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 390, height: 844 } });

  test('messages mobile inbox (light)', async ({ page }) => {
    await openScreen(page, 'mobile-inbox', 'light');
    await expect(page).toHaveScreenshot('messages-mobile-inbox-light.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile inbox (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-inbox', 'dark');
    await expect(page).toHaveScreenshot('messages-mobile-inbox-dark.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile compose (light)', async ({ page }) => {
    await openScreen(page, 'mobile-compose', 'light');
    await expect(page).toHaveScreenshot('messages-mobile-compose-light.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile compose (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-compose', 'dark');
    await expect(page).toHaveScreenshot('messages-mobile-compose-dark.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile inbox empty (light)', async ({ page }) => {
    await openScreen(page, 'mobile-inbox-empty', 'light');
    await expect(page).toHaveScreenshot('messages-mobile-inbox-empty-light.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile inbox empty (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-inbox-empty', 'dark');
    await expect(page).toHaveScreenshot('messages-mobile-inbox-empty-dark.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile compose no mutuals (light)', async ({ page }) => {
    await openScreen(page, 'mobile-compose-no-mutuals', 'light');
    await expect(page).toHaveScreenshot('messages-mobile-compose-no-mutuals-light.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile compose no mutuals (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-compose-no-mutuals', 'dark');
    await expect(page).toHaveScreenshot('messages-mobile-compose-no-mutuals-dark.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile thread (light)', async ({ page }) => {
    await openScreen(page, 'mobile-thread', 'light');
    await expect(page).toHaveScreenshot('messages-mobile-thread-light.png', SCREENSHOT_OPTIONS);
  });

  test('messages mobile thread (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-thread', 'dark');
    await expect(page).toHaveScreenshot('messages-mobile-thread-dark.png', SCREENSHOT_OPTIONS);
  });
});

test.describe('messages desktop screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('messages desktop inbox (light)', async ({ page }) => {
    await openScreen(page, 'desktop-inbox', 'light');
    await expect(page).toHaveScreenshot('messages-desktop-inbox-light.png', SCREENSHOT_OPTIONS);
  });

  test('messages desktop inbox (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-inbox', 'dark');
    await expect(page).toHaveScreenshot('messages-desktop-inbox-dark.png', SCREENSHOT_OPTIONS);
  });

  test('messages desktop compose (light)', async ({ page }) => {
    await openScreen(page, 'desktop-compose', 'light');
    await expect(page).toHaveScreenshot('messages-desktop-compose-light.png', SCREENSHOT_OPTIONS);
  });

  test('messages desktop compose (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-compose', 'dark');
    await expect(page).toHaveScreenshot('messages-desktop-compose-dark.png', SCREENSHOT_OPTIONS);
  });

  test('messages desktop thread (light)', async ({ page }) => {
    await openScreen(page, 'desktop-thread', 'light');
    await expect(page).toHaveScreenshot('messages-desktop-thread-light.png', SCREENSHOT_OPTIONS);
  });

  test('messages desktop thread (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-thread', 'dark');
    await expect(page).toHaveScreenshot('messages-desktop-thread-dark.png', SCREENSHOT_OPTIONS);
  });
});
