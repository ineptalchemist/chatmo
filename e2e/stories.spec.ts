import { test, expect, type Page } from '@playwright/test';

// Screenshot baselines are rendered in the Linux CI `screenshots` job, never
// locally: font rasterisation and system fonts differ by OS, so a NixOS
// baseline would not match CI. Anywhere else these specs skip and the rest of
// the e2e suite still runs. See playwright.config.ts for the baseline location.
const SCREENSHOT_ENV = process.env.CI === 'true' && process.platform === 'linux';

// /dev/stories is deterministic: fixed NOW, local fixture scenes and local
// fonts, no client script and no external requests. A solo `?screen=<key>`
// frame is exactly viewport-sized, so the screenshot is the whole page.
async function openScreen(
  page: Page,
  screen: string,
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia({ colorScheme });
  await page.goto(`/dev/stories?screen=${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
  );
  await expect(page.locator('.frame')).toBeVisible();
}

const SCREENSHOT_OPTIONS = { animations: 'disabled', caret: 'hide' } as const;

test.describe('stories mobile screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 390, height: 844 } });

  test('stories mobile rail (light)', async ({ page }) => {
    await openScreen(page, 'mobile-rail', 'light');
    await expect(page).toHaveScreenshot('stories-mobile-rail-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile rail (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-rail', 'dark');
    await expect(page).toHaveScreenshot('stories-mobile-rail-dark.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile composer (light)', async ({ page }) => {
    await openScreen(page, 'mobile-composer', 'light');
    await expect(page).toHaveScreenshot('stories-mobile-composer-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile composer (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-composer', 'dark');
    await expect(page).toHaveScreenshot('stories-mobile-composer-dark.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile chooser (light)', async ({ page }) => {
    await openScreen(page, 'mobile-chooser', 'light');
    await expect(page).toHaveScreenshot('stories-mobile-chooser-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile chooser (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-chooser', 'dark');
    await expect(page).toHaveScreenshot('stories-mobile-chooser-dark.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile expanded (light)', async ({ page }) => {
    await openScreen(page, 'mobile-expanded', 'light');
    await expect(page).toHaveScreenshot('stories-mobile-expanded-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile expanded (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-expanded', 'dark');
    await expect(page).toHaveScreenshot('stories-mobile-expanded-dark.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile expanded chat sheet (light)', async ({ page }) => {
    await openScreen(page, 'mobile-expanded-chat', 'light');
    await expect(page).toHaveScreenshot('stories-mobile-expanded-chat-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile expanded chat sheet (dark)', async ({ page }) => {
    await openScreen(page, 'mobile-expanded-chat', 'dark');
    await expect(page).toHaveScreenshot('stories-mobile-expanded-chat-dark.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile empty (light)', async ({ page }) => {
    await openScreen(page, 'empty', 'light');
    await expect(page).toHaveScreenshot('stories-mobile-empty-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories mobile empty (dark)', async ({ page }) => {
    await openScreen(page, 'empty', 'dark');
    await expect(page).toHaveScreenshot('stories-mobile-empty-dark.png', SCREENSHOT_OPTIONS);
  });
});

test.describe('stories desktop screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('stories desktop carousel (light)', async ({ page }) => {
    await openScreen(page, 'desktop-carousel', 'light');
    await expect(page).toHaveScreenshot('stories-desktop-carousel-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories desktop carousel (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-carousel', 'dark');
    await expect(page).toHaveScreenshot('stories-desktop-carousel-dark.png', SCREENSHOT_OPTIONS);
  });

  test('stories desktop composer (light)', async ({ page }) => {
    await openScreen(page, 'desktop-composer', 'light');
    await expect(page).toHaveScreenshot('stories-desktop-composer-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories desktop composer (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-composer', 'dark');
    await expect(page).toHaveScreenshot('stories-desktop-composer-dark.png', SCREENSHOT_OPTIONS);
  });

  test('stories desktop chooser (light)', async ({ page }) => {
    await openScreen(page, 'desktop-chooser', 'light');
    await expect(page).toHaveScreenshot('stories-desktop-chooser-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories desktop chooser (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-chooser', 'dark');
    await expect(page).toHaveScreenshot('stories-desktop-chooser-dark.png', SCREENSHOT_OPTIONS);
  });

  test('stories desktop expanded (light)', async ({ page }) => {
    await openScreen(page, 'desktop-expanded', 'light');
    await expect(page).toHaveScreenshot('stories-desktop-expanded-light.png', SCREENSHOT_OPTIONS);
  });

  test('stories desktop expanded (dark)', async ({ page }) => {
    await openScreen(page, 'desktop-expanded', 'dark');
    await expect(page).toHaveScreenshot('stories-desktop-expanded-dark.png', SCREENSHOT_OPTIONS);
  });
});
