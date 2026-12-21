import { test, expect, type Page } from '@playwright/test';

// Screenshot baselines are rendered in the Linux CI `screenshots` job, never
// locally: font rasterisation and system fonts differ by OS, so a NixOS
// baseline would not match CI. Anywhere else these specs skip and the rest of
// the e2e suite still runs. See playwright.config.ts for the baseline location.
const SCREENSHOT_ENV = process.env.CI === 'true' && process.platform === 'linux';

// Gallery sections are clipped by aria-labelledby; the gallery uses fixed
// dates and has no external assets, so only the viewport and color scheme
// need pinning.
async function openGallery(page: Page): Promise<void> {
  await page.goto('/dev/gallery');
  await expect(page.getByRole('heading', { level: 1, name: 'Dev gallery' })).toBeVisible();
}

function section(page: Page, headingId: string) {
  return page.locator(`section[aria-labelledby="${headingId}"]`);
}

const SCREENSHOT_OPTIONS = { animations: 'disabled', caret: 'hide' } as const;

test.describe('gallery screenshots', () => {
  test.skip(!SCREENSHOT_ENV, 'screenshots use Linux CI baselines');
  test.use({ viewport: { width: 1024, height: 1200 }, colorScheme: 'light' });

  test('design tokens (light)', async ({ page }) => {
    await openGallery(page);
    await expect(section(page, 'tokens-heading')).toHaveScreenshot(
      'tokens-light.png',
      SCREENSHOT_OPTIONS,
    );
  });

  test('empty states (light)', async ({ page }) => {
    await openGallery(page);
    await expect(section(page, 'empty-heading')).toHaveScreenshot(
      'empty-states-light.png',
      SCREENSHOT_OPTIONS,
    );
  });

  test('post cards (light)', async ({ page }) => {
    await openGallery(page);
    await expect(section(page, 'post-heading')).toHaveScreenshot(
      'post-cards-light.png',
      SCREENSHOT_OPTIONS,
    );
  });

  test('member list (light)', async ({ page }) => {
    await openGallery(page);
    await expect(section(page, 'members-heading')).toHaveScreenshot(
      'member-list-light.png',
      SCREENSHOT_OPTIONS,
    );
  });

  test('story ring (dark)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openGallery(page);
    await expect(section(page, 'ring-heading')).toHaveScreenshot(
      'story-ring-dark.png',
      SCREENSHOT_OPTIONS,
    );
  });
});
