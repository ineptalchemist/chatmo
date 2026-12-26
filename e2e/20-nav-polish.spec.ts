// D41 S4 nav polish (#150): the pending state is aria semantics only —
// a buffered client navigation marks the outgoing `#main` aria-busy and the
// swap clears it (including when a newer navigation supersedes the pending
// one); after a swap whose activated control was not in persisted chrome,
// keyboard/SR focus lands on the new `#main` (tabindex="-1", preventScroll,
// no ring) while persisted dock/top-bar controls keep focus; Astro's hidden
// route announcer says the new (distinct) page title; reduced-motion swaps
// still work; and no-JS navigation stays native with the served markup
// unchanged (no router-only attribute, main remains tabindex="-1").
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { ORIGIN, fixtureMembers, signIn } from './helpers';

type MarkerWindow = Window & { __chatmoSwapPolishMarker?: string };

async function setWindowMarker(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as MarkerWindow).__chatmoSwapPolishMarker = 'kept';
  });
}

async function windowMarker(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (window as MarkerWindow).__chatmoSwapPolishMarker);
}

// Fulfil the response after a delay so the router's fetch is still buffering
// (the old screen stays mounted) when the pending assertion runs.
async function delayResponse(page: Page, urlPattern: string, ms: number): Promise<void> {
  await page.route(urlPattern, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue();
  });
}

test('buffered navigation marks #main aria-busy and clears it after the swap', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories');
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  await expect(page.locator('#main')).not.toHaveAttribute('aria-busy');
  await setWindowMarker(page);

  await delayResponse(page, '**/messages', 800);
  const dock = page.getByRole('navigation', { name: 'Main menu' });
  await dock.getByRole('link', { name: 'messages' }).click();
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'true');
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  await expect(page.locator('#main')).not.toHaveAttribute('aria-busy');
  expect(await windowMarker(page)).toBe('kept');
  await page.unroute('**/messages');

  // Supersede path: a newer navigation aborts the pending one, and the swap
  // that finally lands clears the pending state again.
  await delayResponse(page, '**/profile', 800);
  await page.locator('.app-topbar .profile-button').click();
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'true');
  await page.locator('.app-topbar .wordmark').click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  await expect(page.locator('#main')).not.toHaveAttribute('aria-busy');
  expect(await windowMarker(page)).toBe('kept');
  await page.unroute('**/profile');
});

test('focus lands in the new content after a non-persisted swap', async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories');
  await expect(page.locator('[data-stories-stage]')).toBeVisible();

  // The story-card link is not inside a persisted node, so the swap drops
  // focus on body and the runtime lands it on the new screen's content.
  await page.locator('a.story-card').first().click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(page.locator('.expanded-carousel')).toHaveAttribute('data-enhanced', 'true');
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id ?? ''))
    .toBe('main');
  await expect(page.locator('#main')).toHaveAttribute('tabindex', '-1');
  // Pixel-neutral landing: no visible focus ring on the swap target.
  const outline = await page.evaluate(() => {
    const main = document.getElementById('main');
    return main ? getComputedStyle(main).outlineStyle : null;
  });
  expect(outline).toBe('none');

  // Back/forward (also non-persisted) land on the restored screen too.
  await page.goBack();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id ?? ''))
    .toBe('main');
});

test('a dock tab swap keeps focus on the persisted dock control', async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories');
  await expect(page.locator('[data-stories-stage]')).toBeVisible();

  const messagesTab = page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'messages' });
  await messagesTab.click();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  // The activated dock tab lives in the persisted node, survives the swap
  // and keeps focus: the runtime must not steal it onto #main.
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.activeElement instanceof HTMLAnchorElement
          ? (document.activeElement.getAttribute('href') ?? '')
          : '',
      ),
    )
    .toBe('/messages');
});

test('the route announcer says the new page title after client swaps', async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories');
  await expect(page.locator('[data-stories-stage]')).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'messages' })
    .click();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  await expect(page.locator('.astro-route-announcer')).toHaveText('chatmo — messages');
  expect(await page.title()).toBe('chatmo — messages');

  // The thread's streamed data-astro-rerun script refines the title so the
  // announcer names the conversation, distinct from the inbox title. The
  // Message link lives on the profile hub (the inbox lists threads).
  await page.locator('.app-topbar .profile-button').click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  const members = fixtureMembers();
  const carolRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${members.carol.did}"]`) });
  await expect(carolRow).toBeVisible();
  await carolRow.getByRole('link', { name: 'Message Carol' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/messages/${members.carol.did}`);
  await expect(page.locator('[data-thread-stage]')).toBeVisible();
  const threadTitle = await page.title();
  expect(threadTitle).toMatch(/^chatmo — chat with /);
  expect(threadTitle).not.toBe('chatmo — messages');
  await expect(page.locator('.astro-route-announcer')).toHaveText(threadTitle);

  // Every app page carries a distinct, useful title for the announcer.
  await page.goto(`${ORIGIN}/profile`);
  expect(await page.title()).toBe('chatmo — profile');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('client swaps still work with prefers-reduced-motion: reduce', async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page, 'alice');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stories');
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await setWindowMarker(page);

    const dock = page.getByRole('navigation', { name: 'Main menu' });
    await dock.getByRole('link', { name: 'messages' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    await expect(page.locator('#main')).not.toHaveAttribute('aria-busy');

    await dock.getByRole('link', { name: 'stories' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
  });
});

test('no-JS navigation stays native and the served markup stays router-free', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'alice');
  const storageState = await page.context().storageState();
  const noJsContext: BrowserContext = await browser.newContext({
    storageState,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: true,
    baseURL: ORIGIN,
  });
  const noJsPage = await noJsContext.newPage();
  await noJsPage.goto('/stories');
  // Served markup is unchanged: no router-only pending attribute, and the
  // focus target keeps its static tabindex from Base.
  await expect(noJsPage.locator('#main')).not.toHaveAttribute('aria-busy');
  await expect(noJsPage.locator('#main')).toHaveAttribute('tabindex', '-1');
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
  await expect(noJsPage.getByRole('region', { name: 'Active stories' })).toBeVisible();
  await noJsContext.close();
});
