// D40 main-menu dock on /stories: the two-tab nav, the native camera chooser
// popover feeding the composer popup, the desktop file dialog and the no-JS
// composer form fallback. The /messages inbox dock and thread no-dock live in
// e2e/12-messages.spec.ts.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  PNG_BYTES,
  expectDocumentLocked,
  expectStoryComposerOpen,
  signIn,
} from './helpers';

test.describe('D40 main-menu dock and camera chooser (mobile touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('mobile dock tab bar, camera chooser popover and the preview popup', async ({ page }) => {
    await signIn(page, 'alice');
    await page.goto('/stories');
    const dock = page.getByRole('navigation', { name: 'Main menu' });
    await expect(dock).toBeVisible();

    // Two tabs, no D35 labels or hint copy; stories is the active tab.
    await expect(dock.getByRole('link', { name: 'stories' })).toHaveAttribute('href', '/stories');
    await expect(dock.getByRole('link', { name: 'messages' })).toHaveAttribute(
      'href',
      '/messages',
    );
    await expect(dock.getByRole('link', { name: 'stories' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(dock.getByRole('link', { name: 'messages' })).not.toHaveAttribute(
      'aria-current',
      /.*/,
    );
    await expect(dock.getByText('friends')).toHaveCount(0);
    await expect(dock.getByText('gallery')).toHaveCount(0);
    await expect(page.getByText('tap to share')).toHaveCount(0);
    await expect(page.getByText('click to share')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'chatmo stories' })).toHaveAttribute(
      'href',
      '/stories',
    );

    // D40 rem/fluid geometry: 248x64 pill centered at 390 (min(15.5rem,
    // 100vw - 2rem) at a 16px root).
    const dockBox = await page.locator('.dock').boundingBox();
    expect(dockBox).not.toBeNull();
    if (dockBox) {
      expect(Math.round(dockBox.width)).toBe(248);
      expect(Math.round(dockBox.height)).toBe(64);
      expect(Math.round(dockBox.x + dockBox.width / 2)).toBe(195);
    }

    // The camera button is a native popover trigger for the chooser card.
    const cameraButton = dock.getByRole('button', { name: 'Share a story' });
    await expect(cameraButton).toHaveAttribute('popovertarget', 'story-chooser');
    const chooser = page.locator('#story-chooser');
    await expect(chooser).toBeHidden();
    await cameraButton.click();
    await expect(chooser).toBeVisible();
    await expect(chooser.getByText('take a photo')).toBeVisible();
    await expect(chooser.getByText('choose from gallery')).toBeVisible();

    // Native file inputs: capture on the camera row, plain library row, both
    // JPEG/PNG/WebP only and both wired to the composer form.
    await expect(page.locator('#story-image-camera')).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );
    await expect(page.locator('#story-image-camera')).toHaveAttribute('capture', 'environment');
    await expect(page.locator('#story-image-camera')).toHaveAttribute(
      'form',
      'story-composer-form',
    );
    await expect(page.locator('#story-image-library')).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );
    await expect(page.locator('#story-image-library')).not.toHaveAttribute('capture', /.*/);

    // On touch, the chooser rows open the native camera/library inputs
    // directly and do not open the popup until a file is captured or picked.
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
    await chooser.getByText('choose from gallery').click();
    expect(await inputClicks()).toEqual(['story-image-library']);
    await expect(page.locator('.story-composer')).toBeHidden();

    await chooser.getByText('take a photo').click();
    expect(await inputClicks()).toEqual(['story-image-library', 'story-image-camera']);
    await expect(page.locator('.story-composer')).toBeHidden();

    // The popovertarget button toggles the chooser closed again (native).
    await cameraButton.click();
    await expect(chooser).toBeHidden();

    // After a captured/picked photo the chooser closes and the popup shows
    // the preview, caption, Post story and Cancel over the rail.
    await page.locator('#story-image-camera').setInputFiles({
      name: 'capture.png',
      mimeType: 'image/png',
      buffer: PNG_BYTES,
    });
    await expectStoryComposerOpen(page);
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(chooser).toBeHidden();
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

test('desktop dock camera opens the chooser; both rows open the composer popup with the file dialog', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'alice');
  await page.goto('/stories');
  const dock = page.getByRole('navigation', { name: 'Main menu' });
  await expect(dock).toBeVisible();
  const chooser = page.locator('#story-chooser');

  // Desktop (fine pointer): the camera button opens the chooser popover; the
  // `take a photo` row opens the composer popup and the popup's normal file
  // dialog (capture is ignored on fine pointers).
  await dock.getByRole('button', { name: 'Share a story' }).click();
  await expect(chooser).toBeVisible();
  const cameraChooserPromise = page.waitForEvent('filechooser');
  await chooser.getByText('take a photo').click();
  const cameraChooser = await cameraChooserPromise;
  expect(await cameraChooser.element().getAttribute('id')).toBe('story-image');
  await expect(chooser).toBeHidden();
  await expectStoryComposerOpen(page);
  const popup = page.locator('.story-composer[data-open="true"]');
  await expect(popup.locator('.composer-file-field')).toBeVisible();
  await expect(popup.locator('#story-image')).toBeVisible();
  await expect(popup.locator('#story-caption')).toBeVisible();
  await expect(popup.locator('.composer-preview')).toBeHidden();

  await popup.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.locator('.story-composer')).toBeHidden();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);

  // `choose from gallery` opens the same popup/file selector; picking a file
  // from the popup selector shows the preview.
  await dock.getByRole('button', { name: 'Share a story' }).click();
  await expect(chooser).toBeVisible();
  const galleryChooserPromise = page.waitForEvent('filechooser');
  await chooser.getByText('choose from gallery').click();
  const galleryChooser = await galleryChooserPromise;
  expect(await galleryChooser.element().getAttribute('id')).toBe('story-image');
  await expect(chooser).toBeHidden();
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
