// D41 S2 persistent dock: the shared `.story-dock` node survives the
// ClientRouter swap between /stories and the /messages inbox (same DOM node,
// chooser state carried over until closed), the active tab re-syncs from
// location.pathname on astro:page-load including back/forward, an open camera
// chooser is closed by navigation, and the persisted dock's chooser feeds the
// /messages inbox composer (posting stays a full-document navigation via the
// composer form's data-astro-reload).
import { test, expect, type Page } from '@playwright/test';
import { ORIGIN, PNG_BYTES, expectStoryComposerOpen, signIn } from './helpers';

type MarkerWindow = Window & { __chatmoDockWin?: string };

interface DockNode extends HTMLElement {
  __chatmoPersistedDock?: boolean;
}

async function markDockNode(page: Page): Promise<void> {
  await page.evaluate(() => {
    const dock = document.querySelector('.story-dock') as DockNode | null;
    if (!dock) throw new Error('no .story-dock to mark');
    dock.__chatmoPersistedDock = true;
    (window as MarkerWindow).__chatmoDockWin = 'kept';
  });
}

async function dockNodeMarked(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      Boolean(
        (document.querySelector('.story-dock') as DockNode | null)
          ?.__chatmoPersistedDock,
      ),
  );
}

async function windowMarker(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (window as MarkerWindow).__chatmoDockWin);
}

// aria-current on exactly one tab (server markup keeps it for no-JS; the
// persisted dock is re-synced from location.pathname on astro:page-load).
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

test.describe('D41 S2 persisted dock (mobile touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('dock DOM identity across /stories <-> /messages, active-tab sync, back/forward, chooser closed by navigation', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await signIn(page, 'alice');
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await expectActiveTab(page, 'stories');
    await markDockNode(page);

    // Dock link swap to /messages: the same marked node is still in the
    // document (persisted, not re-rendered) and the window marker survives.
    const dock = page.getByRole('navigation', { name: 'Main menu' });
    await dock.getByRole('link', { name: 'messages' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await dockNodeMarked(page)).toBe(true);
    // Persisted content is not refreshed: the runtime re-synced the active
    // tab from location.pathname (messages current, stories cleared).
    await expectActiveTab(page, 'messages');

    // An open camera chooser is closed by the navigation instead of riding
    // into the next page; the dock node itself is still the marked one.
    await dock.getByRole('button', { name: 'Share a story' }).click();
    const chooser = page.locator('#story-chooser');
    await expect(chooser).toBeVisible();
    await dock.getByRole('link', { name: 'stories' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await expect(chooser).toBeHidden();
    expect(await windowMarker(page)).toBe('kept');
    expect(await dockNodeMarked(page)).toBe(true);
    await expectActiveTab(page, 'stories');

    // Back/forward traverse through the router; the persisted dock's
    // aria-current follows the restored URL each time.
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await dockNodeMarked(page)).toBe(true);
    await expectActiveTab(page, 'messages');
    await page.goForward();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await dockNodeMarked(page)).toBe(true);
    await expectActiveTab(page, 'stories');
  });

  test('persisted dock chooser opens the /messages composer; posting stays full-document', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await signIn(page, 'alice');
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await markDockNode(page);

    // Swap to /messages: the new page's composer root is initialized closed
    // (data-composer-ready) and targets /stories with the fragment-redirect
    // full-load guard.
    const dock = page.getByRole('navigation', { name: 'Main menu' });
    await dock.getByRole('link', { name: 'messages' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await dockNodeMarked(page)).toBe(true);
    const composer = page.locator('.story-composer');
    await expect(composer).toHaveAttribute('data-composer-ready', 'true');
    await expect(composer).toBeHidden();
    await expect(page.locator('#story-composer-form')).toHaveAttribute(
      'action',
      '/stories',
    );
    await expect(page.locator('#story-composer-form')).toHaveAttribute(
      'data-astro-reload',
      '',
    );
    await expect(page.locator('#story-composer-form')).toHaveAttribute(
      'enctype',
      'multipart/form-data',
    );

    // The persisted dock's chooser rows target the new page's composer root:
    // picking from the persisted library input opens the composer popup with
    // the preview (and closes the chooser).
    await dock.getByRole('button', { name: 'Share a story' }).click();
    const chooser = page.locator('#story-chooser');
    await expect(chooser).toBeVisible();
    await page.locator('#story-image-library').setInputFiles({
      name: 'story.png',
      mimeType: 'image/png',
      buffer: PNG_BYTES,
    });
    await expectStoryComposerOpen(page);
    await expect(chooser).toBeHidden();
    const popup = page.locator('.story-composer[data-open="true"]');
    const preview = popup.locator('.composer-preview img');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute('src', /^blob:/);
    await expect(popup.locator('#story-caption')).toBeVisible();

    // Posting goes to /stories as a full-document navigation (data-astro-reload):
    // the URL lands on the expanded carousel with its fragment and the whole
    // document is new (window marker and dock node mark are gone).
    await popup.locator('#story-caption').fill('from the messages tab');
    await popup.getByRole('button', { name: 'Post story' }).click();
    await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
    await expect(page.locator('.expanded-slide--selected')).toBeVisible();
    expect(await windowMarker(page)).toBeUndefined();
    expect(await dockNodeMarked(page)).toBe(false);
  });
});
