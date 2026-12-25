// D35 stories dock and composer popup: mobile touch camera/gallery inputs,
// desktop fine-pointer popup, and the no-JS composer form fallback.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  PNG_BYTES,
  expectDocumentLocked,
  expectStoryComposerOpen,
  signIn,
} from './helpers';

test.describe('D35 stories dock and composer popup (mobile touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('mobile dock gallery/camera trigger native inputs and open the preview popup', async ({
    page,
  }) => {
    await signIn(page, 'alice');
    await page.goto('/stories');
    const dock = page.getByRole('navigation', { name: 'Stories navigation' });
    await expect(dock).toBeVisible();
    await expect(dock.getByText('friends')).toHaveCount(0);
    await expect(dock.getByRole('link', { name: 'gallery' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'chatmo stories' })).toHaveAttribute(
      'href',
      '/stories',
    );

    await expect(page.locator('#story-image-camera')).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );
    await expect(page.locator('#story-image-camera')).toHaveAttribute('capture', 'environment');
    await expect(page.locator('#story-image-library')).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );
    await expect(page.locator('#story-image-library')).not.toHaveAttribute('capture', /.*/);

    // The dock pill rebalances to 224x64 around gallery + the centered camera.
    const dockBox = await page.locator('.dock').boundingBox();
    expect(dockBox).not.toBeNull();
    if (dockBox) {
      expect(Math.round(dockBox.width)).toBe(224);
      expect(Math.round(dockBox.height)).toBe(64);
      expect(Math.round(dockBox.x + dockBox.width / 2)).toBe(195);
    }

    // On touch, the labels open the native camera/library inputs directly and
    // do not open the popup until a file is actually captured or picked.
    await page.evaluate(() => {
      const log: string[] = [];
      (window as unknown as { __composerInputClicks: string[] }).__composerInputClicks = log;
      document.querySelectorAll<HTMLInputElement>('.dock-file-input').forEach((input) => {
        input.addEventListener('click', (event) => {
          log.push(input.id);
          event.preventDefault();
        });
      });
    });
    const inputClicks = () =>
      page.evaluate(
        () => (window as unknown as { __composerInputClicks: string[] }).__composerInputClicks,
      );
    await dock.locator('label.dock-label').click();
    expect(await inputClicks()).toEqual(['story-image-library']);
    await expect(page.locator('.story-composer')).toBeHidden();

    await dock.locator('label.camera-button').click();
    expect(await inputClicks()).toEqual(['story-image-library', 'story-image-camera']);
    await expect(page.locator('.story-composer')).toBeHidden();

    // After a captured/picked photo the popup shows the preview, caption,
    // Post story and Cancel over the rail (no navigation).
    await page.locator('#story-image-camera').setInputFiles({
      name: 'capture.png',
      mimeType: 'image/png',
      buffer: PNG_BYTES,
    });
    await expectStoryComposerOpen(page);
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    const popup = page.locator('.story-composer[data-open="true"]');
    const preview = popup.locator('.composer-preview img');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute('src', /^blob:/);
    await expect(popup.locator('#story-caption')).toBeVisible();
    await expect(popup.getByRole('button', { name: 'Post story' })).toBeVisible();
    await expect(popup.getByRole('link', { name: 'Cancel' })).toBeVisible();
    await expect(popup.locator('.composer-file-field')).toBeHidden();
    await expectDocumentLocked(page, 'mobile composer popup');

    await popup.getByRole('link', { name: 'Cancel' }).click();
    await expect(page.locator('.story-composer')).toBeHidden();
    await expect(page.locator('.composer-preview')).toBeHidden();
    expect(
      await page.locator('#story-image-camera').evaluate((el) => (el as HTMLInputElement).files?.length),
    ).toBe(0);
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
  });
});

test('desktop dock camera and gallery open the composer popup with file selector and caption', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'alice');
  await page.goto('/stories');
  const dock = page.getByRole('navigation', { name: 'Stories navigation' });
  await expect(dock).toBeVisible();

  // Desktop (fine pointer) camera opens the popup and the normal file dialog
  // from the popup selector (capture is ignored).
  const cameraChooserPromise = page.waitForEvent('filechooser');
  await dock.locator('label.camera-button').click();
  const cameraChooser = await cameraChooserPromise;
  expect(await cameraChooser.element().getAttribute('id')).toBe('story-image');
  await expectStoryComposerOpen(page);
  const popup = page.locator('.story-composer[data-open="true"]');
  await expect(popup.locator('.composer-file-field')).toBeVisible();
  await expect(popup.locator('#story-image')).toBeVisible();
  await expect(popup.locator('#story-caption')).toBeVisible();
  await expect(popup.locator('.composer-preview')).toBeHidden();

  await popup.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.locator('.story-composer')).toBeHidden();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);

  // Gallery opens the same popup/file selector; picking a file from the popup
  // selector shows the preview.
  const galleryChooserPromise = page.waitForEvent('filechooser');
  await dock.locator('label.dock-label').click();
  const galleryChooser = await galleryChooserPromise;
  expect(await galleryChooser.element().getAttribute('id')).toBe('story-image');
  await expectStoryComposerOpen(page);
  await page.locator('#story-image').setInputFiles({
    name: 'chosen.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  const preview = page.locator('.story-composer[data-open="true"] .composer-preview img');
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute('src', /^blob:/);
  // Escape closes the popup and clears the preview/selection.
  await page.keyboard.press('Escape');
  await expect(page.locator('.story-composer')).toBeHidden();
  await expect(page.locator('.composer-preview')).toBeHidden();
});

test('no-JS fallback opens the composer popup form and posts a story natively', async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const storageState = await page.context().storageState();
  const noJsContext = await browser.newContext({
    storageState,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: true,
    baseURL: ORIGIN,
  });
  const noJsPage = await noJsContext.newPage();
  await noJsPage.goto('/stories');
  const fallback = noJsPage.getByRole('link', { name: 'Share a story' });
  await expect(fallback).toBeVisible();
  await expect(fallback).toHaveAttribute('href', '/stories?compose=1');
  await expect(noJsPage.locator('.story-composer')).toBeHidden();

  await fallback.click();
  await expect(noJsPage).toHaveURL(`${ORIGIN}/stories?compose=1`);
  await expect(noJsPage.locator('.story-composer')).toBeVisible();
  await expect(noJsPage.locator('.story-composer')).toHaveAttribute('data-open', 'true');
  await expect(noJsPage.locator('#story-image')).toBeVisible();
  const caption = `no js story ${Date.now()}`;
  await noJsPage.locator('#story-image').setInputFiles({
    name: 'story.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await noJsPage.locator('#story-caption').fill(caption);
  await noJsPage.getByRole('button', { name: 'Post story' }).click();
  await expect(noJsPage).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(
    noJsPage.locator('.expanded-slide--selected .story-card--expanded'),
  ).toContainText(caption);
  await noJsContext.close();
});
