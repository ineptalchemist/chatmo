import { test, expect, type Page } from '@playwright/test';

// Screenshot baselines are rendered in the Linux CI `screenshots` job, never
// locally: font rasterisation and system fonts differ by OS, so a NixOS
// baseline would not match CI. Anywhere else these specs skip and the rest of
// the e2e suite still runs. See playwright.config.ts for the baseline location.
const SCREENSHOT_ENV = process.env.CI === 'true' && process.platform === 'linux';

// /dev/home is deterministic: fixed fixture cast, self-hosted fonts, local
// scene assets, no network and no avatar requests. A solo `?screen=<key>` frame
// is exactly viewport-sized, so the screenshot is the whole page.
async function openScreen(
  page: Page,
  screen: string,
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia({ colorScheme });
  await page.goto(`/dev/home?screen=${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
  );
  await expect(page.locator('.frame')).toBeVisible();
  await expect(page.locator('.topbar .profile-button')).toBeVisible();
  await expect(page.locator('.home-view .home-identity__name')).toBeVisible();
}

const SCREENSHOT_OPTIONS = { animations: 'disabled', caret: 'hide' } as const;

async function openBuilderScreen(
  page: Page,
  screen: string,
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia({ colorScheme });
  await page.goto(`/dev/home?screen=${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
  );
  await expect(page.locator('.frame')).toBeVisible();
  await expect(page.locator('.topbar .profile-button')).toBeVisible();
  await expect(page.locator('.profile-editor__title')).toHaveText('Your profile');
  await expect(page.locator('.home-editor__title')).toBeVisible();
  await expect(page.locator('.home-editor__title')).toHaveText('edit home');
}

test.describe('home mobile screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 390, height: 844 } });

  test('home mobile with content (light)', async ({ page }) => {
    await openScreen(page, 'mobile-home', 'light');
    await expect(page).toHaveScreenshot('home-mobile-home-light.png', SCREENSHOT_OPTIONS);
  });

  test('home mobile with content (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-home', 'dark');
    await expect(page).toHaveScreenshot('home-mobile-home-dark.png', SCREENSHOT_OPTIONS);
  });

  test('home mobile no home (light)', async ({ page }) => {
    await openScreen(page, 'no-home', 'light');
    await expect(page).toHaveScreenshot('home-mobile-no-home-light.png', SCREENSHOT_OPTIONS);
  });

  test('home mobile no home (dark)', async ({ page }) => {
    await openScreen(page, 'no-home', 'dark');
    await expect(page).toHaveScreenshot('home-mobile-no-home-dark.png', SCREENSHOT_OPTIONS);
  });

  test('home mobile builder (light)', async ({ page }) => {
    await openBuilderScreen(page, 'builder-mobile', 'light');
    await expect(page).toHaveScreenshot('home-mobile-builder-light.png', SCREENSHOT_OPTIONS);
  });

  test('home mobile builder (dark)', async ({ page }) => {
    await openBuilderScreen(page, 'builder-mobile', 'dark');
    await expect(page).toHaveScreenshot('home-mobile-builder-dark.png', SCREENSHOT_OPTIONS);
  });
});

test.describe('home desktop screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('home desktop with content (light)', async ({ page }) => {
    await openScreen(page, 'desktop-home', 'light');
    await expect(page).toHaveScreenshot('home-desktop-home-light.png', SCREENSHOT_OPTIONS);
  });

  test('home desktop with content (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-home', 'dark');
    await expect(page).toHaveScreenshot('home-desktop-home-dark.png', SCREENSHOT_OPTIONS);
  });

  test('home desktop builder (light)', async ({ page }) => {
    await openBuilderScreen(page, 'builder-desktop', 'light');
    await expect(page).toHaveScreenshot('home-desktop-builder-light.png', SCREENSHOT_OPTIONS);
  });

  test('home desktop builder (dark)', async ({ page }) => {
    await openBuilderScreen(page, 'builder-desktop', 'dark');
    await expect(page).toHaveScreenshot('home-desktop-builder-dark.png', SCREENSHOT_OPTIONS);
  });
});
