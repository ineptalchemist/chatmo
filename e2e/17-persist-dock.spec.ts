// D41 S2/D43 persistent dock: only the `<nav class="dock">` pill (two tab
// links + centre button) survives the ClientRouter swap between /stories and
// the /messages inbox; the `.story-dock` wrapper and page-owned
// `[data-dock-popover]` siblings are replaced (camera chooser on /stories,
// compose recipient popover on the inbox). The active tab and centre mode
// (popovertarget, aria-label, data-centre-mode) re-sync from
// location.pathname on swaps and back/forward, an open chooser closes on
// navigation, and the /messages inbox no longer carries the D41 S2 static
// StoryComposer/camera chooser.
import { test, expect, type Page } from '@playwright/test';
import { ORIGIN, PNG_BYTES, expectStoryComposerOpen, fixtureMembers, signIn } from './helpers';

type MarkerWindow = Window & { __chatmoDockWin?: string };

interface NavNode extends HTMLElement {
  __chatmoPersistedNav?: boolean;
}

interface PopoverNode extends HTMLElement {
  __chatmoPopoverMark?: boolean;
}

async function markDockNav(page: Page): Promise<void> {
  await page.evaluate(() => {
    const nav = document.querySelector('nav.dock') as NavNode | null;
    if (!nav) throw new Error('no nav.dock to mark');
    nav.__chatmoPersistedNav = true;
    (window as MarkerWindow).__chatmoDockWin = 'kept';
  });
}

async function dockNavMarked(page: Page): Promise<boolean> {
  return page.evaluate(
    () => Boolean((document.querySelector('nav.dock') as NavNode | null)?.__chatmoPersistedNav),
  );
}

async function markPopover(page: Page, kind: 'camera' | 'compose'): Promise<void> {
  await page.evaluate((selector) => {
    const popover = document.querySelector(selector) as PopoverNode | null;
    if (!popover) throw new Error(`no popover to mark: ${selector}`);
    popover.__chatmoPopoverMark = true;
  }, `[data-dock-popover="${kind}"]`);
}

async function popoverMarked(page: Page, kind: 'camera' | 'compose'): Promise<boolean> {
  return page.evaluate(
    (selector) =>
      Boolean((document.querySelector(selector) as PopoverNode | null)?.__chatmoPopoverMark),
    `[data-dock-popover="${kind}"]`,
  );
}

async function windowMarker(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (window as MarkerWindow).__chatmoDockWin);
}

async function expectDockMode(page: Page, mode: 'camera' | 'compose'): Promise<void> {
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

// aria-current on exactly one tab (server markup carries the initial tab; the
// persisted nav is re-synced from location.pathname on swaps/page-load).
async function expectActiveTab(
  page: Page,
  name: 'stories' | 'messages',
): Promise<void> {
  const dock = page.getByRole('navigation', { name: 'Main menu' });
  const stories = dock.getByRole('link', { name: 'stories' });
  const messages = dock.getByRole('link', { name: 'messages' });
  if (name === 'stories') {
    await expect(stories).toHaveAttribute('aria-current', 'page');
    await expect(messages).not.toHaveAttribute('aria-current', /.*/);
  } else {
    await expect(messages).toHaveAttribute('aria-current', 'page');
    await expect(stories).not.toHaveAttribute('aria-current', /.*/);
  }
}

test.describe('D41 S2/D43 persisted nav dock (mobile touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('nav DOM identity across /stories <-> /messages, centre mode sync, page-owned popovers replaced, back/forward', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const members = fixtureMembers();
    await signIn(page, 'alice');
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await expectActiveTab(page, 'stories');
    await expectDockMode(page, 'camera');
    await expect(page.locator('[data-dock-popover="camera"]')).toHaveCount(1);
    await expect(page.locator('[data-dock-popover="compose"]')).toHaveCount(0);
    await markDockNav(page);

    // An open camera chooser on /stories is closed by navigation instead of
    // riding into the inbox; the swapped-out page-owned camera popover is gone.
    const dock = page.getByRole('navigation', { name: 'Main menu' });
    const chooser = page.locator('#story-chooser');
    await dock.getByRole('button', { name: 'Share a story' }).click();
    await expect(chooser).toBeVisible();
    await markPopover(page, 'camera');

    // Swap to /messages: the same marked nav survives, the active tab and the
    // centre mode re-sync, and the page owns a fresh compose popover.
    await dock.getByRole('link', { name: 'messages' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await dockNavMarked(page)).toBe(true);
    await expectActiveTab(page, 'messages');
    await expectDockMode(page, 'compose');
    await expect(page.locator('[data-dock-popover="compose"]')).toHaveCount(1);
    await expect(page.locator('[data-dock-popover="camera"]')).toHaveCount(0);
    await expect(chooser).toHaveCount(0);
    await expect(
      page.locator(`[data-dock-popover="compose"] a.recipient-row[href="/messages/${members.carol.did}?compose=1"]`),
    ).toHaveCount(1);

    // The page-owned compose popover is fresh on every render (never carried
    // in the persisted node), while the nav keeps its identity; swapping back
    // restores the camera chooser and composer on /stories.
    await markPopover(page, 'compose');
    await dock.getByRole('link', { name: 'stories' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await expectDockMode(page, 'camera');
    await expect(page.locator('[data-dock-popover="camera"]')).toHaveCount(1);
    await expect(page.locator('[data-dock-popover="compose"]')).toHaveCount(0);
    await expect(page.locator('#story-chooser')).toBeHidden();
    expect(await dockNavMarked(page)).toBe(true);
    await dock.getByRole('link', { name: 'messages' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await dockNavMarked(page)).toBe(true);
    expect(await popoverMarked(page, 'compose')).toBe(false);
    await expect(page.locator('[data-dock-popover="compose"]')).toHaveCount(1);
    await expect(page.locator('[data-dock-popover="camera"]')).toHaveCount(0);

    // Back/forward traverse through the router; the persisted nav's tab and
    // centre mode follow the restored URL each time.
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await dockNavMarked(page)).toBe(true);
    await expectActiveTab(page, 'stories');
    await expectDockMode(page, 'camera');
    await page.goForward();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await dockNavMarked(page)).toBe(true);
    await expectActiveTab(page, 'messages');
    await expectDockMode(page, 'compose');
  });

  test('retired inbox composer: /messages has no story composer or camera chooser; the persisted nav opens the recipient popover', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const members = fixtureMembers();
    await signIn(page, 'alice');
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await markDockNav(page);

    const dock = page.getByRole('navigation', { name: 'Main menu' });
    await dock.getByRole('link', { name: 'messages' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await dockNavMarked(page)).toBe(true);

    // D43: no static StoryComposer root and no camera chooser on the inbox.
    await expect(page.locator('.story-composer')).toHaveCount(0);
    await expect(page.locator('#story-chooser')).toHaveCount(0);
    await expect(page.locator('#story-composer-form')).toHaveCount(0);
    await expect(page.locator('.dock-file-input')).toHaveCount(0);
    await expect(page.locator('[data-dock-popover="camera"]')).toHaveCount(0);

    // The persisted nav's centre now opens the recipient popover, whose rows
    // link into the compose handoff.
    await expectDockMode(page, 'compose');
    const centre = dock.getByRole('button', { name: 'New message' });
    await expect(centre).toHaveAttribute('popovertarget', 'compose-chooser');
    await centre.click();
    const composePopover = page.locator('#compose-chooser');
    await expect(composePopover).toBeVisible();
    const carolRow = composePopover.locator(
      `a.recipient-row[href="/messages/${members.carol.did}?compose=1"]`,
    );
    await expect(carolRow).toBeVisible();
    await expect(carolRow).toContainText('Carol');
    await expect(carolRow).toContainText('@carol.test');

    // Escape closes the native popover and returns focus to the centre.
    await page.keyboard.press('Escape');
    await expect(composePopover).toBeHidden();
    await expect(centre).toBeFocused();

    // Swapping back to /stories restores the camera chooser and composer;
    // the persisted nav now opens the camera chooser and feeds the popup.
    await dock.getByRole('link', { name: 'stories' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    expect(await dockNavMarked(page)).toBe(true);
    await expectDockMode(page, 'camera');
    await expect(page.locator('[data-dock-popover="compose"]')).toHaveCount(0);
    await expect(page.locator('.story-composer')).toHaveAttribute('data-composer-ready', 'true');
    const camera = dock.getByRole('button', { name: 'Share a story' });
    await expect(camera).toHaveAttribute('popovertarget', 'story-chooser');
    await camera.click();
    const chooser = page.locator('#story-chooser');
    await expect(chooser).toBeVisible();
    await page.locator('#story-image-library').setInputFiles({
      name: 'story.png',
      mimeType: 'image/png',
      buffer: PNG_BYTES,
    });
    await expectStoryComposerOpen(page);
    await expect(chooser).toBeHidden();
  });
});
