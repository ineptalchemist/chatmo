// D43/D46 compose-message from the messages tab: the persisted `<nav class="dock">`
// centre swaps camera <-> compose across swaps/back-forward while the
// page-owned recipient popover is replaced per render (fresh after a mutual
// change); the empty inbox `new message` CTA and the centre both open the
// searchable recipient popover. Choosing an existing conversation expands that
// card in place and focuses the morph composer; a mutual with no thread (or
// no-JS) still follows `/messages/<did>?compose=1` to the native thread, which
// lands at latest with `#message-text` focused, the compose marker stripped
// (no extra history entry) and scroll memory overridden. A non-mutual/error
// peer ignores the marker; reduced-motion swaps stay clean and the native
// popover/autofocus work without JavaScript.
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { ORIGIN, fixtureMembers, openProfileFriends, profileFriendRow, signIn } from './helpers';

type MarkerWindow = Window & { __chatmoComposeMarker?: string };

interface NavNode extends HTMLElement {
  __chatmoPersistedNav?: boolean;
}

interface PopoverNode extends HTMLElement {
  __chatmoPopoverMark?: boolean;
}

async function markNav(page: Page): Promise<void> {
  await page.evaluate(() => {
    const nav = document.querySelector('nav.dock') as NavNode | null;
    if (!nav) throw new Error('no nav.dock');
    nav.__chatmoPersistedNav = true;
    (window as MarkerWindow).__chatmoComposeMarker = 'kept';
  });
}

async function navMarked(page: Page): Promise<boolean> {
  return page.evaluate(
    () => Boolean((document.querySelector('nav.dock') as NavNode | null)?.__chatmoPersistedNav),
  );
}

async function marker(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (window as MarkerWindow).__chatmoComposeMarker);
}

async function markComposePopover(page: Page): Promise<void> {
  await page.evaluate(() => {
    const popover = document.querySelector(
      '[data-dock-popover="compose"]',
    ) as PopoverNode | null;
    if (!popover) throw new Error('no compose popover');
    popover.__chatmoPopoverMark = true;
  });
}

async function composePopoverMarked(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      Boolean(
        (document.querySelector('[data-dock-popover="compose"]') as PopoverNode | null)
          ?.__chatmoPopoverMark,
      ),
  );
}

async function expectCentreMode(page: Page, mode: 'camera' | 'compose'): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  const button = nav.getByRole('button', {
    name: mode === 'camera' ? 'Share a story' : 'New message',
  });
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(button).toHaveAttribute(
    'popovertarget',
    mode === 'camera' ? 'story-chooser' : 'compose-chooser',
  );
  await expect(button).toHaveAttribute('data-centre-mode', mode);
  await expect(nav.locator('.dock-centre-icon')).toHaveAttribute('data-centre-mode', mode);
}

async function scrollTop(page: Page): Promise<number> {
  return page.locator('.thread-scroll').evaluate((el) => (el as HTMLElement).scrollTop);
}

async function scrollMax(page: Page): Promise<number> {
  return page
    .locator('.thread-scroll')
    .evaluate((el) => (el as HTMLElement).scrollHeight - (el as HTMLElement).clientHeight);
}

// This spec is self-contained for targeted runs: unless the earlier scroll
// memory spec (13) already created the overflowing Carol -> Bob thread, have
// Carol send the six probe messages so the compose landing can be measured.
const THREAD_PROBE = 'compose landing probe with a long body to make the log overflow: '.repeat(
  8,
);

async function ensureCarolThread(page: Page): Promise<void> {
  const members = fixtureMembers();
  await page.goto(`/messages/${members.bob.did}`);
  if ((await page.locator('[data-thread-stage="empty"]').count()) === 0) return;
  for (let i = 0; i < 6; i += 1) {
    await page.locator('#message-text').fill(`${i + 1}: ${THREAD_PROBE}`);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(
      page.locator('.message-text').filter({ hasText: `${i + 1}: compose landing probe` }),
    ).toBeVisible();
  }
}

test('persisted nav identity, centre mode sync, replaced page-owned compose popover, back/forward', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const members = fixtureMembers();
  await signIn(page, 'carol');
  await ensureCarolThread(page);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  await expectCentreMode(page, 'camera');
  await expect(page.locator('[data-dock-popover="camera"]')).toHaveCount(1);
  await expect(page.locator('[data-dock-popover="compose"]')).toHaveCount(0);
  await markNav(page);

  const dock = page.getByRole('navigation', { name: 'Main menu' });
  await dock.getByRole('link', { name: 'messages' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  expect(await marker(page)).toBe('kept');
  expect(await navMarked(page)).toBe(true);
  await expectCentreMode(page, 'compose');
  await expect(page.locator('[data-dock-popover="camera"]')).toHaveCount(0);
  const composePopover = page.locator('[data-dock-popover="compose"]');
  await expect(composePopover).toHaveCount(1);
  // Carol's existing thread (Bob) sorts before the remaining mutual (Alice).
  const composeButton = dock.getByRole('button', { name: 'New message' });
  await composeButton.click();
  await expect(composePopover).toBeVisible();
  const rows = composePopover.locator('a.recipient-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute(
    'href',
    `/messages/${members.bob.did}?compose=1`,
  );
  await expect(rows.nth(1)).toHaveAttribute(
    'href',
    `/messages/${members.alice.did}?compose=1`,
  );
  await expect(rows.nth(0)).toContainText('Bob');
  await expect(rows.nth(1)).toContainText('Alice');
  await page.keyboard.press('Escape');
  await expect(composePopover).toBeHidden();

  // The popover is page-owned: swapping away and back replaces its DOM node
  // while the persisted nav survives.
  await markComposePopover(page);
  await dock.getByRole('link', { name: 'stories' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  expect(await navMarked(page)).toBe(true);
  await expectCentreMode(page, 'camera');
  await dock.getByRole('link', { name: 'messages' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  expect(await navMarked(page)).toBe(true);
  expect(await marker(page)).toBe('kept');
  expect(await composePopoverMarked(page)).toBe(false);
  await expectCentreMode(page, 'compose');
  await expect(page.locator('[data-dock-popover="compose"] a.recipient-row')).toHaveCount(2);

  // Back/forward resync both the active tab and the centre mode.
  await page.goBack();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(page.locator('[data-stories-stage]')).toBeVisible();
  expect(await navMarked(page)).toBe(true);
  await expectCentreMode(page, 'camera');
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'stories' }),
  ).toHaveAttribute('aria-current', 'page');
  await page.goForward();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  expect(await navMarked(page)).toBe(true);
  await expectCentreMode(page, 'compose');
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'messages' }),
  ).toHaveAttribute('aria-current', 'page');
});

test('empty inbox CTA and compose handoff: landing focus, marker strip keeping other params/hash, no history entry', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const members = fixtureMembers();
  await signIn(page, 'alice');
  const carolDid = members.carol.did;
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();
  const newMessage = page.getByRole('button', { name: 'new message', exact: true });
  await expect(newMessage).toHaveAttribute('popovertarget', 'compose-chooser');
  await newMessage.click();
  const composePopover = page.locator('#compose-chooser');
  await expect(composePopover).toBeVisible();
  const carolRow = composePopover.locator(
    `a.recipient-row[href="/messages/${carolDid}?compose=1"]`,
  );
  await expect(carolRow).toBeVisible();
  await carolRow.click();
  await expect(page).toHaveURL(`${ORIGIN}/messages/${carolDid}`);
  await expect(page.locator('[data-thread-stage="empty"]')).toBeVisible();
  await expect(page.locator('#message-text')).toBeFocused();

  // The marker strip used replaceState (no extra history entry): back lands on
  // the inbox rather than another copy of the thread URL.
  await page.goBack();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();

  // Full load: drop only `compose`, keeping other query params and the hash,
  // and focus the composer (autofocus attribute for the no-JS render).
  await page.goto(`/messages/${carolDid}?compose=1&keep=1#thread`);
  await expect(page).toHaveURL(`${ORIGIN}/messages/${carolDid}?keep=1#thread`);
  await expect(page.locator('[data-thread-stage="empty"]')).toBeVisible();
  await expect(page.locator('#message-text')).toBeFocused();
  // A reload no longer carries the marker and does not re-focus the composer.
  await page.reload();
  await expect(page).toHaveURL(`${ORIGIN}/messages/${carolDid}?keep=1#thread`);
  await expect(page.locator('[data-thread-stage="empty"]')).toBeVisible();
  await expect(page.locator('#message-text')).not.toBeFocused();
});

test('compose handoff lands at the newest message over scroll memory', async ({ page }) => {
  test.setTimeout(240_000);
  const members = fixtureMembers();
  const bobDid = members.bob.did;
  const threadPath = `/messages/${bobDid}`;
  const scrollKey = `chatmo-scroll:${threadPath}`;
  await signIn(page, 'carol');
  await ensureCarolThread(page);

  // The seeded Carol->Bob probe thread overflows; save a top-ish scroll offset
  // for the canonical thread URL in scroll memory.
  await page.goto(threadPath);
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  const max = await scrollMax(page);
  expect(max).toBeGreaterThan(60);
  await page.locator('.thread-scroll').evaluate((el) => {
    (el as HTMLElement).scrollTop = 40;
  });
  await expect
    .poll(() => page.evaluate((key) => sessionStorage.getItem(key), scrollKey))
    .toEqual(expect.stringContaining('.thread-scroll'));

  // From the inbox compose popover, choose Bob: the existing conversation
  // expands in place, the morph composer takes focus and the embedded chat
  // log lands at its newest message.
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage="ready"]')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  await nav.getByRole('button', { name: 'New message' }).click();
  const composePopover = page.locator('#compose-chooser');
  await expect(composePopover).toBeVisible();
  await composePopover
    .locator(`a.recipient-row[href="/messages/${bobDid}?compose=1"]`)
    .click();
  await expect(page).toHaveURL(`${ORIGIN}/messages`);
  await expect(page.locator('.messages-hub[data-state="expanded"]')).toBeVisible();
  await expect(page.locator('.friend-item[data-active="true"]')).toContainText('Bob');
  await expect(page.locator('#morph-message')).toBeFocused();
  const chatScroll = page.locator('.friend-item[data-active="true"] [data-chat-scroll]');
  await expect
    .poll(() =>
      chatScroll.evaluate(
        (element) =>
          element.scrollHeight - element.clientHeight - element.scrollTop,
      ),
    )
    .toBeLessThanOrEqual(1);

  // The native thread route still owns the one-shot ?compose=1 landing:
  // latest scroll + composer focus + marker strip + ignores scroll memory.
  await page.goto(`${threadPath}?compose=1`);
  await expect(page).toHaveURL(`${ORIGIN}${threadPath}`);
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  await expect(page.locator('#message-text')).toBeFocused();
  await expect
    .poll(() => scrollTop(page))
    .toBeGreaterThanOrEqual(max - 2);
  expect(await scrollTop(page)).toBeGreaterThan(40);
  // Give scroll memory's restore window a beat: the bottom landing stays.
  await page.waitForTimeout(350);
  await expect
    .poll(() => scrollTop(page))
    .toBeGreaterThanOrEqual(max - 2);

  await page.reload();
  await expect(page).toHaveURL(`${ORIGIN}${threadPath}`);
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  await expect(page.locator('#message-text')).not.toBeFocused();
});

test('non-mutual and malformed peers ignore ?compose=1 and keep the marker', async ({ page }) => {
  test.setTimeout(180_000);
  const members = fixtureMembers();
  const bobDid = members.bob.did;
  await signIn(page, 'dave');
  await page.goto(`/messages/${bobDid}?compose=1`);
  await expect(page).toHaveURL(`${ORIGIN}/messages/${bobDid}?compose=1`);
  await expect(page.locator('[data-thread-stage="error"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'conversation unavailable' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('that person is no longer in your circle.');
  await expect(page.locator('.message-row')).toHaveCount(0);
  await expect(page.locator('#message-text')).toHaveCount(0);

  await page.goto('/messages/not-a-did?compose=1');
  await expect(page).toHaveURL(`${ORIGIN}/messages/not-a-did?compose=1`);
  await expect(page.locator('[data-thread-stage="error"]')).toBeVisible();
  await expect(page.locator('#message-text')).toHaveCount(0);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('swaps still sync the persisted nav centre mode without the icon morph', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await signIn(page, 'carol');
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await markNav(page);
    await expectCentreMode(page, 'camera');
    const dock = page.getByRole('navigation', { name: 'Main menu' });
    await dock.getByRole('link', { name: 'messages' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await navMarked(page)).toBe(true);
    await expectCentreMode(page, 'compose');
    await dock.getByRole('link', { name: 'stories' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    expect(await navMarked(page)).toBe(true);
    await expectCentreMode(page, 'camera');
  });
});

test('no-JS: the native popover opens and the compose handoff focuses the composer', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const members = fixtureMembers();
  const bobDid = members.bob.did;
  await signIn(page, 'carol');
  const storageState = await page.context().storageState();
  const noJsContext: BrowserContext = await browser.newContext({
    storageState,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: true,
    baseURL: ORIGIN,
  });
  const noJsPage = await noJsContext.newPage();
  await noJsPage.goto('/messages');
  await expect(noJsPage.locator('[data-messages-stage="ready"]')).toBeVisible();
  const composePopover = noJsPage.locator('#compose-chooser');
  await expect(composePopover).toBeHidden();
  const centre = noJsPage
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('button', { name: 'New message' });
  await expect(centre).toHaveAttribute('popovertarget', 'compose-chooser');
  await centre.click();
  await expect(composePopover).toBeVisible();
  const bobRow = composePopover.locator(
    `a.recipient-row[href="/messages/${bobDid}?compose=1"]`,
  );
  await expect(bobRow).toBeVisible();
  await bobRow.click();
  await expect(noJsPage).toHaveURL(`${ORIGIN}/messages/${bobDid}?compose=1`);
  await expect(noJsPage.locator('[data-thread-stage="thread"]')).toBeVisible();
  const input = noJsPage.locator('#message-text');
  await expect(input).toHaveAttribute('autofocus', '');
  await expect(input).toBeFocused();
  await noJsContext.close();
});

test('recipient popover is fresh after a mutual state change (no-mutuals copy)', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const members = fixtureMembers();
  const carolDid = members.carol.did;
  await signIn(page, 'alice');
  await page.goto('/messages');
  // Retry-safe (the unfriend below is one-way): on a retry Alice already has
  // no mutuals, so assert the settled no-mutuals state directly.
  const alreadyNoMutuals =
    (await page.locator('[data-messages-stage="no-mutuals"]').count()) > 0;
  if (!alreadyNoMutuals) {
    await expect(page.locator('[data-messages-stage="empty"]')).toBeVisible();
    const centre = page
      .getByRole('navigation', { name: 'Main menu' })
      .getByRole('button', { name: 'New message' });
    await centre.click();
    const composePopover = page.locator('#compose-chooser');
    await expect(composePopover).toBeVisible();
    await expect(
      composePopover.locator(`a.recipient-row[href="/messages/${carolDid}?compose=1"]`),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(composePopover).toBeHidden();
    await markComposePopover(page);

    // Unfriend Carol: the next inbox render must replace the page-owned popover
    // with fresh rows (no-mutuals) while the persisted nav survives.
    await openProfileFriends(page);
    const carolRow = profileFriendRow(page, 'mutual', carolDid);
    await expect(carolRow).toBeVisible();
    await carolRow.getByRole('button', { name: 'Remove Carol' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
    await expect(profileFriendRow(page, 'mutual', carolDid)).toHaveCount(0);
    await page.goto('/messages');
  }
  await expect(page.locator('[data-messages-stage="no-mutuals"]')).toBeVisible();
  if (!alreadyNoMutuals) {
    expect(await composePopoverMarked(page)).toBe(false);
  }
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('button', { name: 'New message' })
    .click();
  const freshPopover = page.locator('#compose-chooser');
  await expect(freshPopover).toBeVisible();
  await expect(freshPopover.getByText('your circle is empty')).toBeVisible();
  await expect(freshPopover.getByText('invite a friend to start messaging.')).toBeVisible();
  await expect(freshPopover.getByRole('link', { name: 'invite friends' })).toHaveAttribute(
    'href',
    '/profile',
  );
  await expect(freshPopover.locator('a.recipient-row')).toHaveCount(0);
  await expect(
    freshPopover.locator(`a.recipient-row[href="/messages/${carolDid}?compose=1"]`),
  ).toHaveCount(0);
});
