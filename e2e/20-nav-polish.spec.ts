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
import { ORIGIN, fixtureMembers, openProfileFriends, profileFriendRow, signIn } from './helpers';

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

test('buffered navigation is visible within one paint without shifting, then supersedes cleanly', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories');
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  await expect(page.locator('#main')).not.toHaveAttribute('aria-busy');
  await setWindowMarker(page);

  let messagesRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/messages' && request.resourceType() === 'fetch') {
      messagesRequests += 1;
    }
  });
  await delayResponse(page, '**/messages', 800);
  await delayResponse(page, '**/profile', 800);

  const dock = page.getByRole('navigation', { name: 'Main menu' });
  const messagesTab = dock.getByRole('link', { name: 'messages' });
  const profileButton = page.locator('.app-topbar .profile-button');
  const messagesBox = await messagesTab.boundingBox();
  const mainBox = await page.locator('#main').boundingBox();
  expect(messagesBox).not.toBeNull();
  expect(mainBox).not.toBeNull();

  await messagesTab.click();
  const pendingPaint = await page.evaluate(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const main = document.getElementById('main');
    const control = document.querySelector<HTMLAnchorElement>(
      '.dock a[href="/messages"]',
    );
    const rect = (element: Element | null) => {
      if (!(element instanceof Element)) return null;
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    return {
      busy: main?.getAttribute('aria-busy'),
      pending: control?.getAttribute('data-nav-pending'),
      ariaDisabled: control?.getAttribute('aria-disabled'),
      controlBox: rect(control),
      mainBox: rect(main),
      focused: document.activeElement === control,
    };
  });
  expect(pendingPaint).toMatchObject({
    busy: 'true',
    pending: 'true',
    ariaDisabled: 'true',
    focused: true,
    controlBox: messagesBox,
    mainBox,
  });

  // `aria-disabled` makes Playwright consider this control disabled, so
  // force one real pointer activation to prove the capture guard suppresses
  // the router rather than relying on Playwright's actionability check.
  await messagesTab.click({ force: true });
  await page.waitForTimeout(100);
  expect(messagesRequests).toBe(1);
  await expect(messagesTab).toHaveAttribute('data-nav-pending', 'true');

  // A different persisted control supersedes and aborts the prior fetch: the
  // first control loses pending state before the new one gains it.
  await profileButton.click();
  await expect(messagesTab).not.toHaveAttribute('data-nav-pending');
  await expect(messagesTab).not.toHaveAttribute('aria-disabled');
  await expect(profileButton).toHaveAttribute('data-nav-pending', 'true');
  await expect(profileButton).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'true');
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await expect(profileButton).not.toHaveAttribute('data-nav-pending');
  await expect(profileButton).not.toHaveAttribute('aria-disabled');
  await expect(page.locator('#main')).not.toHaveAttribute('aria-busy');
  expect(await windowMarker(page)).toBe('kept');

  await page.unroute('**/messages');
  await page.unroute('**/profile');
});

test('focus lands in the new content after a non-persisted swap', async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/profile');
  await expect(page.locator('.profile-hub')).toBeVisible();

  // The "edit home" owner link is page content (not persisted chrome), so the
  // ClientRouter swap drops focus on body and swap polish lands it on the new
  // screen's #main target.
  await page.locator('.profile-owner-links a[href="/profile/home"]').click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.locator('.home-editor-stage')).toBeVisible();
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

  // Back (also non-persisted) lands on the restored screen too.
  await page.goBack();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.locator('.profile-hub')).toBeVisible();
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
  await openProfileFriends(page);
  const carolRow = profileFriendRow(page, 'mutual', members.carol.did);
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

    await delayResponse(page, '**/messages', 800);
    const dock = page.getByRole('navigation', { name: 'Main menu' });
    const messagesTab = dock.getByRole('link', { name: 'messages' });
    await messagesTab.click();
    const pending = await page.evaluate(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const main = document.getElementById('main');
      const control = document.querySelector<HTMLElement>('.dock a[href="/messages"]');
      return {
        animation: getComputedStyle(main as Element, '::before').animationName,
        busy: main?.getAttribute('aria-busy'),
        pending: control?.getAttribute('data-nav-pending'),
        ariaDisabled: control?.getAttribute('aria-disabled'),
        active: document.activeElement === control,
      };
    });
    expect(pending).toEqual({
      animation: 'none',
      busy: 'true',
      pending: 'true',
      ariaDisabled: 'true',
      active: true,
    });
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    await expect(page.locator('#main')).not.toHaveAttribute('aria-busy');
    await expect(messagesTab).not.toHaveAttribute('data-nav-pending');
    await expect(messagesTab).not.toHaveAttribute('aria-disabled');

    await page.unroute('**/messages');
    await dock.getByRole('link', { name: 'stories' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
  });
});

test('an aborted router fetch clears visible pending state instead of sticking', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories');
  await expect(page.locator('[data-stories-stage]')).toBeVisible();

  const messagesTab = page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'messages' });
  let failedFetches = 0;
  await page.route('**/messages', async (route) => {
    if (route.request().resourceType() === 'fetch') {
      failedFetches += 1;
      await new Promise((resolve) => setTimeout(resolve, 100));
      await route.abort('failed');
      return;
    }
    // Astro falls back from its failed internal fetch to a native document
    // navigation, which should arrive with all router-only state absent.
    await route.continue();
  });

  await messagesTab.click({ noWaitAfter: true });
  await expect(messagesTab).toHaveAttribute('data-nav-pending', 'true');
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => failedFetches).toBeGreaterThan(0);
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  await expect(page.locator('#main')).not.toHaveAttribute('aria-busy');
  await expect(page.locator('[data-nav-pending="true"]')).toHaveCount(0);
  await expect(page.locator('[aria-disabled="true"][data-nav-pending]')).toHaveCount(0);
  await page.unroute('**/messages');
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
  await expect(noJsPage.locator('.story-carousel')).toBeVisible();
  await expect(noJsPage.locator('.story-carousel__slot').first()).toBeVisible();
  await noJsContext.close();
});
