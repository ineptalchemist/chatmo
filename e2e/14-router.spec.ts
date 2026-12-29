// D41 persistent-shell router core (S1): app links/forms swap client-side via
// Astro's ClientRouter without a full reload (window marker survives), the
// Base viewport sync and composer/carousel scripts re-init after swaps,
// back/forward work, data-astro-reload forms stay full-document navigations,
// and a no-JS context keeps native navigation.
import { test, expect, type Page } from '@playwright/test';
import { ORIGIN, expectStoryComposerOpen, signIn } from './helpers';

type MarkerWindow = Window & { __chatmoRouterMarker?: string };

async function setWindowMarker(page: Page, value = 'kept'): Promise<void> {
  await page.evaluate((next) => {
    (window as MarkerWindow).__chatmoRouterMarker = next;
  }, value);
}

async function windowMarker(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (window as MarkerWindow).__chatmoRouterMarker);
}

test('client navigation swaps app pages without a full reload; back/forward and scripts re-init', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'alice');
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  await setWindowMarker(page);

  // Dock link swap to /messages: same window (marker survives), new screen.
  const dock = page.getByRole('navigation', { name: 'Main menu' });
  await dock.getByRole('link', { name: 'messages' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  expect(await windowMarker(page)).toBe('kept');

  // Base visualViewport sync re-runs on astro:page-load after the swap
  // replaced <html> attributes. Poll: the swapped DOM can become visible a
  // tick before astro:page-load re-publishes the style vars.
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.style.getPropertyValue('--app-height')),
    )
    .toMatch(/^\d+px$/);

  // Back/forward traverse through the router, still without reloading.
  await page.goBack();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  expect(await windowMarker(page)).toBe('kept');
  await page.goForward();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  expect(await windowMarker(page)).toBe('kept');

  // Swap back to /stories with the dock tab; the fresh composer root is
  // initialized (data-composer-ready) and the dock trigger resolves it.
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'stories' })
    .click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  expect(await windowMarker(page)).toBe('kept');
  await expect(page.locator('.story-carousel')).toHaveAttribute('data-carousel-ready', 'true');
  await expect(page.locator('.story-composer')).toHaveAttribute(
    'data-composer-ready',
    'true',
  );

  const chooser = page.locator('#story-chooser');
  await page.getByRole('button', { name: 'Share a story' }).click();
  await expect(chooser).toBeVisible();
  const chooserPromise = page.waitForEvent('filechooser');
  await chooser.getByText('choose from gallery').click();
  const fileChooser = await chooserPromise;
  expect(await fileChooser.element().getAttribute('id')).toBe('story-image');
  await expect(chooser).toBeHidden();
  await expectStoryComposerOpen(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.story-composer')).toBeHidden();

  // D46 in-place expansion on the already-mounted carousel: URL updates via
  // history.replaceState without a router swap, and collapsing restores the
  // rail URL while keeping the same window marker.
  await page.locator('.story-carousel__open').first().click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(page.locator('.story-carousel__card[data-active="true"]')).toBeVisible();
  expect(await windowMarker(page)).toBe('kept');
  await page.locator('.story-carousel__card[data-active="true"] [data-carousel-close]').click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  expect(await windowMarker(page)).toBe('kept');
});

test('data-astro-reload forms keep full-document navigation', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'alice');

  // Guardrail attributes live on the login/logout and story/comment forms;
  // inline message POSTs stay client-swapped.
  await page.goto('/stories');
  await expect(page.locator('#story-composer-form')).toHaveAttribute('data-astro-reload', '');
  await page.locator('.story-carousel__open').first().click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const selectedSlot = page
    .locator('.story-carousel__card[data-active="true"]')
    .locator('xpath=ancestor::li[1]');
  await expect(selectedSlot).toHaveAttribute('data-comments-loaded', 'true');
  await expect(page.locator('.story-carousel__chat-composer')).not.toHaveAttribute(
    'data-astro-reload',
  );

  // Sign out is a full document load: window marker is gone and the login
  // page renders the signed-out notice.
  await page.goto('/profile?tab=settings');
  await expect(page.locator('#profile-panel-settings')).toBeVisible();
  await expect(page.locator('form.settings-signout-form')).toHaveAttribute('data-astro-reload', '');
  await setWindowMarker(page);
  await page.getByRole('button', { name: /^sign out$/i }).click();
  await expect(page).toHaveURL(`${ORIGIN}/?signedout=1`);
  await expect(page.getByRole('heading', { name: 'come on in' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText("you've been signed out.");
  expect(await windowMarker(page)).toBeUndefined();
  await expect(page.locator('form[action="/login"]')).toHaveAttribute('data-astro-reload', '');
});

test('live story reply posts the D44 JSON boundary without a full-document reload', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'alice');
  await page.goto('/stories');
  await page.locator('.story-carousel__open').first().click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const toggle = page.locator('.story-carousel__comments-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await setWindowMarker(page, 'kept');
  const text = `router live comment ${Date.now()}`;
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().startsWith(`${ORIGIN}/stories`) &&
      response.request().method() === 'POST',
  );
  await page.locator('#morph-reply').fill(text);
  await page.locator('[data-morph-reply] button[type="submit"]').click();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  expect(response.request().headers()['x-chatmo-mutation']).toBe('1');
  await expect(
    page
      .locator('.story-carousel__card[data-active="true"] .story-carousel__chat-item p')
      .filter({ hasText: text }),
  ).toHaveCount(1);
  expect(await windowMarker(page)).toBe('kept');
});

test('no-JS navigation stays native', async ({ page, browser }) => {
  test.setTimeout(120_000);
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
  const dock = noJsPage.getByRole('navigation', { name: 'Main menu' });
  await expect(dock).toBeVisible();
  await dock.getByRole('link', { name: 'messages' }).click();
  await expect(noJsPage).toHaveURL(`${ORIGIN}/messages`);
  await expect(noJsPage.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
  await noJsPage
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'stories' })
    .click();
  await expect(noJsPage).toHaveURL(`${ORIGIN}/stories`);
  await expect(noJsPage.locator('.story-carousel')).toBeVisible();
  await expect(noJsPage.locator('.story-carousel__slot').first()).toBeVisible();
  await noJsContext.close();
});
