// D41 S3 persistent shared top bar: the `.app-topbar` node survives the
// ClientRouter swap across /stories -> /messages -> /profile -> /stories
// (marked node + window marker, per-page metric classes synced from the URL),
// its ProfileButton aria-current follows location.pathname on swaps and
// back/forward, and swaps to the expanded story bar and /messages/<peer>
// thread show their native top bars (no matching persist key, no stale
// profile button); returning restores the persisted bar.
import { test, expect, type Page } from '@playwright/test';
import { ORIGIN, fixtureMembers, openProfileFriends, profileFriendRow, signIn } from './helpers';

type MarkerWindow = Window & { __chatmoTopbarWin?: string };

interface TopbarNode extends HTMLElement {
  __chatmoPersistedTopbar?: boolean;
}

async function markTopbarNode(page: Page): Promise<void> {
  await page.evaluate(() => {
    const bar = document.querySelector('.app-topbar') as TopbarNode | null;
    if (!bar) throw new Error('no .app-topbar to mark');
    bar.__chatmoPersistedTopbar = true;
    (window as MarkerWindow).__chatmoTopbarWin = 'kept';
  });
}

async function topbarNodeMarked(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      Boolean(
        (document.querySelector('.app-topbar') as TopbarNode | null)
          ?.__chatmoPersistedTopbar,
      ),
  );
}

async function windowMarker(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (window as MarkerWindow).__chatmoTopbarWin);
}

async function expectTopbar(
  page: Page,
  variant: 'stories' | 'messages' | 'profile',
): Promise<void> {
  const bar = page.locator('.app-topbar');
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveAttribute('data-topbar-variant', variant);
  await expect(bar).toHaveClass(new RegExp(`app-topbar--${variant}`));
  const profileLink = bar.locator('.profile-button');
  await expect(profileLink).toHaveCount(1);
  if (variant === 'profile') {
    await expect(profileLink).toHaveAttribute('aria-current', 'page');
  } else {
    await expect(profileLink).not.toHaveAttribute('aria-current', /.*/);
  }
}

test.describe('D41 S3 persisted top bar (mobile touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('top bar DOM identity across /stories -> /messages -> /profile -> /stories, aria-current sync and back/forward', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await signIn(page, 'alice');
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await expectTopbar(page, 'stories');
    // The page-owned ACTIVE NOW row sits beside the persisted shared bar.
    await expect(page.locator('.active-row')).toHaveCount(1);
    await markTopbarNode(page);

    // Swap to the /messages inbox: the same marked header node moves into the
    // messages shell, gains the messages metric modifier and loses current.
    await page
      .getByRole('navigation', { name: 'Main menu' })
      .getByRole('link', { name: 'messages' })
      .click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'messages');
    await expect(page.locator('.active-row')).toHaveCount(0);

    // Profile button navigates to /profile; the persisted bar becomes the
    // profile variant and its button reports aria-current="page".
    await page.locator('.app-topbar .profile-button').click();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
    await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'profile');
    await expect(page.locator('.active-row')).toHaveCount(0);

    // Wordmark returns to /stories: still the same node, stories metrics,
    // aria-current cleared and the page-owned active row is fresh.
    await page.locator('.app-topbar .wordmark').click();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'stories');
    await expect(page.locator('.active-row')).toHaveCount(1);

    // Back/forward traverse through the router with the same persisted node;
    // aria-current and the metric modifier follow the restored URL each time.
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
    await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'profile');

    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'messages');

    await page.goForward();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
    await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'profile');

    await page.goForward();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'stories');
  });

  test('expanded story keeps the persisted top bar behind the card; /messages/<peer> keeps its native top bar', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const members = fixtureMembers();
    await signIn(page, 'alice');
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('[data-stories-stage]')).toBeVisible();
    await expectTopbar(page, 'stories');
    await markTopbarNode(page);

    // D46: clicking a story expands the carousel in place on the same page;
    // the persisted top bar stays visible and is overlapped by the card.
    const firstCard = page.locator('.story-carousel__open').first();
    await expect(firstCard).toBeVisible();
    await firstCard.click();
    await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
    await expect(page.locator('.story-carousel__card[data-active="true"]')).toBeVisible();
    await expect(page.locator('.app-topbar')).toHaveCount(1);
    await expect(page.locator('.app-topbar')).toBeVisible();
    await expect(page.locator('.app-topbar')).toHaveCSS('opacity', '1');
    expect(await topbarNodeMarked(page)).toBe(true);
    expect(await windowMarker(page)).toBe('kept');

    // Collapsing returns to the rail URL with the same persisted bar.
    await page.locator('.story-carousel__card[data-active="true"] [data-carousel-close]').click();
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    await expect(page.locator('.app-topbar')).toBeVisible();
    await expectTopbar(page, 'stories');
    await expect(page.locator('.active-row')).toHaveCount(1);
    expect(await topbarNodeMarked(page)).toBe(true);

    // The restored bar itself persists on the next swap.
    await page
      .getByRole('navigation', { name: 'Main menu' })
      .getByRole('link', { name: 'messages' })
      .click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'messages');

    // Through /profile to a /messages/<peer> thread: the thread renders its
    // own native MessagesTopBar (no shared .app-topbar node, not the marked
    // persisted header, no aria-current).
    await page.locator('.app-topbar .profile-button').click();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
    await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
    await expectTopbar(page, 'profile');
    expect(await topbarNodeMarked(page)).toBe(true);

    await page.locator('[data-profile-tabs] [data-profile-tab="friends"]').click();
    await expect(page.locator('#profile-panel-friends')).toBeVisible();
    const carolRow = profileFriendRow(page, 'mutual', members.carol.did);
    await expect(carolRow).toBeVisible();
    await carolRow.getByRole('link', { name: 'Message Carol' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/messages/${members.carol.did}`);
    await expect(page.locator('[data-thread-stage]')).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    await expect(page.locator('.app-topbar')).toHaveCount(0);
    await expect(page.locator('.messages-topbar')).toHaveCount(1);
    await expect(page.locator('.messages-topbar .profile-button')).toBeVisible();
    await expect(page.locator('.messages-topbar .profile-button')).not.toHaveAttribute(
      'aria-current',
      /.*/,
    );
    await expect(page.locator('[data-astro-transition-persist="topbar"]')).toHaveCount(0);

    // Returning to the inbox restores the shared bar; it persists again into
    // /profile with aria-current="page".
    await page.locator('.back-link').click();
    await expect(page).toHaveURL(`${ORIGIN}/messages`);
    await expect(page.locator('[data-messages-stage]')).toBeVisible();
    await expectTopbar(page, 'messages');
    await markTopbarNode(page);
    await page.locator('.app-topbar .profile-button').click();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
    await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
    expect(await windowMarker(page)).toBe('kept');
    expect(await topbarNodeMarked(page)).toBe(true);
    await expectTopbar(page, 'profile');
  });
});
