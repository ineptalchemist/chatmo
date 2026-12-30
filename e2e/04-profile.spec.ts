// Profile hub and friends flows: login/error/friends geometry and safe-area
// chrome (incl. Dave's pending invite and Bob's decline), the D35 profile
// button, the invite landing and friend-action validation copy.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  fixtureMembers,
  openProfileFriends,
  openProfileSettings,
  profileFriendRow,
  signIn,
  signOut,
} from './helpers';

test('friends, login and error screens keep geometry, inner scroll and safe-area chrome', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const px = (value: string) => Number.parseFloat(value);
  const innerScroller = async (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        overflowY: cs.overflowY,
        overscrollBehavior: cs.overscrollBehavior,
        paddingTop: cs.paddingTop,
        paddingRight: cs.paddingRight,
        paddingBottom: cs.paddingBottom,
        paddingLeft: cs.paddingLeft,
        scrollPaddingBottom: cs.scrollPaddingBottom,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
      };
    });
  const locked = () =>
    page.evaluate(() => ({
      doc: document.documentElement.scrollHeight,
      body: document.body.scrollHeight,
      inner: window.innerHeight,
    }));

  // Login: 390x844 approved geometry, internal scroll and safe padding.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const loginPage = await innerScroller('.page');
  expect(loginPage.overflowY).toBe('auto');
  expect(loginPage.overscrollBehavior).toBe('contain');
  expect(px(loginPage.paddingTop)).toBeCloseTo(22, 1);
  expect(px(loginPage.paddingRight)).toBeCloseTo(20, 1);
  expect(px(loginPage.paddingBottom)).toBeCloseTo(50, 1);
  expect(px(loginPage.paddingLeft)).toBeCloseTo(20, 1);
  let box = await page.locator('.showcase-viewport').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(20);
    expect(Math.round(box.y)).toBe(100);
    expect(Math.round(box.width)).toBe(350);
    expect(Math.round(box.height)).toBe(340);
  }
  box = await page.locator('.signin-card').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(20);
    expect(Math.round(box.y)).toBe(660);
    expect(Math.round(box.width)).toBe(350);
  }
  // The 390x844 frame content exceeds the shell by a few pixels: it scrolls
  // inside .page, not the document.
  expect(loginPage.scrollHeight).toBeGreaterThan(loginPage.clientHeight);
  expect(await page.locator('.page').evaluate((el) => (el.scrollTop = el.scrollHeight))).toBeGreaterThan(0);
  expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });
  await expect(page.locator('#handle')).toHaveAttribute('autocomplete', 'username');
  await expect(page.locator('#handle')).toHaveAttribute('autocapitalize', 'none');
  await expect(page.locator('#handle')).toHaveAttribute('autocorrect', 'off');
  await expect(page.locator('#handle')).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('#handle')).toHaveAttribute('enterkeyhint', 'go');

  // Login alerts/notices and short viewports stay inside the shell.
  for (const path of ['/?error=signin', '/?signedout=1']) {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 375, height: 667 },
      { width: 360, height: 640 },
      { width: 320, height: 568 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(page.locator('.sign-in__alert, .sign-in__notice')).toBeVisible();
      const scroller = await innerScroller('.page');
      expect(scroller.overflowY).toBe('auto');
      expect(scroller.overscrollBehavior).toBe('contain');
      expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
      expect(await locked()).toEqual({
        doc: viewport.height,
        body: viewport.height,
        inner: viewport.height,
      });
    }
  }

  // Desktop login 1440x900 geometry is unchanged.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const desktopLoginPage = await innerScroller('.page');
  expect(px(desktopLoginPage.paddingTop)).toBeCloseTo(22, 1);
  expect(px(desktopLoginPage.paddingLeft)).toBeCloseTo(20, 1);
  expect(px(desktopLoginPage.paddingBottom)).toBeCloseTo(50, 1);
  box = await page.locator('.showcase-viewport').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(270);
    expect(Math.round(box.y)).toBe(155);
    expect(Math.round(box.width)).toBe(340);
    expect(Math.round(box.height)).toBe(507);
  }
  box = await page.locator('.signin-card').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(658);
    expect(Math.round(box.y)).toBe(401);
    expect(Math.round(box.width)).toBe(512);
  }

  // Error 404 signed out and 500: shell lock, flex stage, centered card.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/this-page-does-not-exist', '/500']) {
    await page.goto(path);
    const stage = await innerScroller('.error-stage');
    expect(stage.overflowY).toBe('auto');
    expect(stage.overscrollBehavior).toBe('contain');
    expect(px(stage.paddingTop)).toBeCloseTo(48, 1);
    expect(px(stage.paddingRight)).toBeCloseTo(20, 1);
    expect(px(stage.paddingBottom)).toBeCloseTo(48, 1);
    expect(await page.locator('.error-stage').evaluate((el) => getComputedStyle(el).flexGrow)).toBe('1');
    box = await page.locator('.error-card').boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(Math.round(box.x + box.width / 2)).toBe(195);
      expect(Math.round(box.y + box.height / 2)).toBe(422);
    }
    expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });
  }
  // Stage scrolls internally when a short viewport plus extra content overflows.
  await page.setViewportSize({ width: 320, height: 420 });
  await page.goto('/500');
  await page.locator('.error-stage').evaluate((el) => {
    const spacer = document.createElement('div');
    spacer.style.cssText = 'flex: none; height: 400px;';
    el.append(spacer);
  });
  const shortStage = await innerScroller('.error-stage');
  expect(shortStage.scrollHeight).toBeGreaterThan(shortStage.clientHeight);
  expect(
    await page.locator('.error-stage').evaluate((el) => (el.scrollTop = el.scrollHeight)),
  ).toBeGreaterThan(0);
  expect(await locked()).toEqual({ doc: 420, body: 420, inner: 420 });

  // Profile hub: dave starts empty, then has a pending invite.
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'dave');
  await openProfileFriends(page);
  await expect(page.getByRole('heading', { name: 'no friends yet' })).toBeVisible();
  await expect(page.locator('#friends-heading')).toHaveCount(0);
  // D40: /profile renders no dock; the .page scroll fills the shell.
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toHaveCount(0);
  let friendsPage = await innerScroller('.page');
  expect(friendsPage.overflowY).toBe('auto');
  expect(friendsPage.overscrollBehavior).toBe('contain');
  expect(px(friendsPage.paddingTop)).toBeCloseTo(22, 1);
  expect(px(friendsPage.paddingRight)).toBeCloseTo(20, 1);
  expect(px(friendsPage.paddingBottom)).toBeCloseTo(24, 1);
  expect(px(friendsPage.scrollPaddingBottom)).toBeCloseTo(24, 1);
  await expect(page.locator('#invite-handle')).toHaveAttribute('autocorrect', 'off');
  await expect(page.locator('#invite-handle')).toHaveAttribute('enterkeyhint', 'send');

  await page.locator('#invite-handle').fill('bob.test');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  await expect(page.getByRole('heading', { name: 'pending', level: 2 })).toBeVisible();
  await expect(page.locator('[data-profile-kind="outgoing"]')).toHaveCount(1);
  // Pending invite rows show @handle with the full DID in the title; no
  // public avatar exists for Bob (Dave is not mutual yet), so the initial
  // chip fallback remains.
  const pendingRow = page.locator('[data-profile-kind="outgoing"]');
  const pendingBob = fixtureMembers().bob;
  await expect(pendingRow.locator('.friend-meta [title]')).toHaveText('@bob.test');
  await expect(pendingRow.locator('.friend-meta [title]')).toHaveAttribute('title', pendingBob.did);
  await expect(pendingRow.locator('img.friend-avatar--img')).toHaveCount(0);
  await expect(pendingRow.locator('.friend-avatar')).toHaveText('B');
  // A long pending list overflows inside .page and no dock moves beneath it.
  await page
    .locator('.group')
    .filter({ has: page.locator('#pending-heading') })
    .locator('.friend-list')
    .evaluate((el) => {
      const row = el.querySelector('li');
      if (!row) return;
      for (let i = 0; i < 20; i += 1) el.append(row.cloneNode(true));
    });
  friendsPage = await innerScroller('.page');
  expect(friendsPage.scrollHeight).toBeGreaterThan(friendsPage.clientHeight);
  expect(
    await page.locator('.page').evaluate((el) => (el.scrollTop = el.scrollHeight)),
  ).toBeGreaterThan(0);
  expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });

  // Sign out dave and return to the sign-in notice.
  await signOut(page);

  // Bob: incoming invite + mutuals, then decline to restore state. (Using
  // Bob here keeps the 24h decline cooldown away from the Dave/Alice flow.)
  await signIn(page, 'bob');
  await openProfileFriends(page);
  await expect(page.getByRole('heading', { name: 'invitations', level: 2 })).toBeVisible();
  await expect(page.locator('[data-profile-kind="incoming"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'friends', level: 2 })).toBeVisible();
  await expect(page.locator('[data-profile-kind="mutual"]')).toHaveCount(2);
  const inviteRow = page.locator('[data-profile-kind="incoming"]');
  const members = fixtureMembers();
  // Incoming invite from Dave: handle from identity, no avatar -> chip with D.
  await expect(inviteRow.locator('.friend-meta [title]')).toHaveText('@dave.test');
  await expect(inviteRow.locator('.friend-meta [title]')).toHaveAttribute('title', members.dave.did);
  await expect(inviteRow.locator('img.friend-avatar--img')).toHaveCount(0);
  await expect(inviteRow.locator('.friend-avatar')).toHaveText('D');
  // Mutuals show @handle plus proxied avatar images from the seeded profiles.
  const aliceRow = profileFriendRow(page, 'mutual', members.alice.did);
  const aliceAvatar = aliceRow.locator('img.friend-avatar--img');
  await expect(aliceRow.locator('.friend-meta')).toHaveText('@alice.test');
  await expect(aliceAvatar).toHaveAttribute('src', `/avatar/${members.alice.did}`);
  await expect
    .poll(() => aliceAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const carolRow = profileFriendRow(page, 'mutual', members.carol.did);
  await expect(carolRow.locator('.friend-meta')).toHaveText('@carol.test');
  await expect(carolRow.locator('img.friend-avatar--img')).toHaveAttribute('src', `/avatar/${members.carol.did}`);
  await page.evaluate(() => {
    (window as typeof window & { __profileMutationMarker?: string }).__profileMutationMarker = 'kept';
  });
  let releaseProfileMutation!: () => void;
  const heldProfileMutation = new Promise<void>((resolve) => { releaseProfileMutation = resolve; });
  await page.route('**/profile', async (route) => {
    if (route.request().method() === 'POST') {
      await heldProfileMutation;
      await route.continue();
    } else {
      await route.continue();
    }
  });
  await inviteRow.getByRole('button', { name: 'decline' }).click();
  await expect(inviteRow).toBeHidden();
  await expect(page.locator('[data-profile-submitting="true"]')).toHaveCount(1);
  releaseProfileMutation();
  await expect(inviteRow).toHaveCount(0);
  await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  await expect.poll(() => page.evaluate(() =>
    (window as typeof window & { __profileMutationMarker?: string }).__profileMutationMarker,
  )).toBe('kept');
  await expect(page.getByRole('heading', { name: 'invitations', level: 2 })).toHaveCount(0);
  await expect(page.locator('[data-profile-kind="mutual"]')).toHaveCount(2);
  await page.locator('.page').evaluate((el) => { el.scrollTop = 0; });
  let layoutBox = await page.locator('.friends-layout').boundingBox();
  const mobileTopbar = await page.locator('.app-topbar').boundingBox();
  expect(layoutBox).not.toBeNull();
  expect(mobileTopbar).not.toBeNull();
  if (layoutBox && mobileTopbar) {
    expect(Math.round(layoutBox.x)).toBe(20);
    expect(Math.round(layoutBox.y)).toBe(Math.round(mobileTopbar.y + mobileTopbar.height + 14));
    expect(Math.round(layoutBox.width)).toBe(350);
  }

  // A long mutuals list scrolls inside .page, not the document; no dock below.
  await page
    .locator('.group')
    .filter({ has: page.locator('#friends-heading') })
    .locator('.friend-list')
    .evaluate((el) => {
      const row = el.querySelector('li');
      if (!row) return;
      for (let i = 0; i < 20; i += 1) el.append(row.cloneNode(true));
    });
  friendsPage = await innerScroller('.page');
  expect(friendsPage.scrollHeight).toBeGreaterThan(friendsPage.clientHeight);
  expect(
    await page.locator('.page').evaluate((el) => (el.scrollTop = el.scrollHeight)),
  ).toBeGreaterThan(0);
  expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });

  // Desktop friends 1440x900 geometry (single centered column, no dock since
  // D46). Reset the inner scroller before leaving so the measured boxes start
  // from the top.
  await page.locator('.page').evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.evaluate(() => sessionStorage.clear());
  await page.setViewportSize({ width: 1440, height: 900 });
  await openProfileFriends(page);
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toHaveCount(0);
  const desktopFriendsPage = await innerScroller('.page');
  expect(px(desktopFriendsPage.paddingTop)).toBeCloseTo(32, 1);
  expect(px(desktopFriendsPage.paddingLeft)).toBeCloseTo(56, 1);
  expect(px(desktopFriendsPage.paddingBottom)).toBeCloseTo(48, 1);
  layoutBox = await page.locator('.friends-layout').boundingBox();
  const desktopTopbar = await page.locator('.app-topbar').boundingBox();
  expect(layoutBox).not.toBeNull();
  expect(desktopTopbar).not.toBeNull();
  if (layoutBox && desktopTopbar) {
    expect(Math.round(layoutBox.x)).toBe(360);
    expect(Math.round(layoutBox.y)).toBe(Math.round(desktopTopbar.y + desktopTopbar.height + 20));
    expect(Math.round(layoutBox.width)).toBe(720);
  }
  box = await page.locator('.circle-lists').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(360);
    expect(Math.round(box.width)).toBe(720);
  }

  // Signed-in 404 keeps the top-right sign-out pill on a 44px hit target.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/this-page-does-not-exist');
  const errorSignOut = page.locator('.error-topbar .sign-out');
  await expect(errorSignOut).toBeVisible();
  const signOutBox = await errorSignOut.boundingBox();
  expect(signOutBox).not.toBeNull();
  if (signOutBox) expect(Math.round(signOutBox.height)).toBeGreaterThanOrEqual(44);
  expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });
});

test('D35 profile button shows avatar or initials, links to /profile and retires /friends', async ({
  page,
}) => {
  const members = fixtureMembers();

  // Alice has a seeded space avatar; the button frame is the three-sparkle
  // empty motif in a 44px hit target on the normal stories top bar.
  await signIn(page, 'alice');
  await page.goto('/stories');
  const profileLink = page.getByRole('link', { name: 'Your profile' });
  await expect(profileLink).toHaveAttribute('href', '/profile');
  const profileBox = await profileLink.boundingBox();
  expect(profileBox).not.toBeNull();
  if (profileBox) {
    expect(Math.round(profileBox.width)).toBe(44);
    expect(Math.round(profileBox.height)).toBe(44);
  }
  await expect(profileLink.locator('.sparkle-group--empty svg')).toHaveCount(1);
  await expect(profileLink.locator('.sparkle-group--empty svg path')).toHaveCount(3);
  await expect(page.locator('.topbar .wordmark svg')).toHaveCount(1);
  await expect(page.locator('.topbar .wordmark svg path')).toHaveCount(3);
  const profileAvatar = profileLink.locator('img.profile-button__avatar');
  await expect(profileAvatar).toHaveAttribute('src', `/avatar/${members.alice.did}`);
  await expect(profileAvatar).toHaveAttribute('alt', '');
  await expect
    .poll(() => profileAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  // The expanded view keeps its close link instead of the profile button.
  const memberStoryKey = `${members.bob.did}/3n4tvsdxz2222`;
  const shortDid = (did: string) =>
    did.length > 16 ? `${did.slice(0, 12)}…${did.slice(-4)}` : did;
  await page.goto(`/stories?story=${encodeURIComponent(memberStoryKey)}`);
  await expect(page.locator('.story-carousel__card[data-active="true"]')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Collapse story' })).toBeVisible();
  await expect(page.locator('.stories-screen > .topbar')).toBeVisible();
  await expect(page.locator('.stories-screen > .topbar')).toHaveCSS('opacity', '1');

  // The profile button lands on the read-only identity hub.
  await page.goto('/stories');
  await page.getByRole('link', { name: 'Your profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await expect(page.locator('.home-identity__handle')).toHaveText('@alice.test');
  await expect(page.locator('.home-identity__did')).toHaveText(shortDid(members.alice.did));
  await expect(page.locator('.home-identity__did')).toHaveAttribute('title', members.alice.did);
  const identityAvatar = page.locator('img.home-avatar');
  await expect(identityAvatar).toHaveAttribute('src', `/avatar/${members.alice.did}`);
  await expect
    .poll(() => identityAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(page.locator('.home-identity input, .home-identity textarea, .home-identity button')).toHaveCount(0);
  // D46: the persisted top bar swaps its profile button for the three icon tabs.
  const profileTabs = page.locator('[data-profile-tabs] [data-profile-tab]');
  await expect(profileTabs).toHaveCount(3);
  await expect(page.locator('[data-profile-tabs] [data-profile-tab="profile"]')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('.app-topbar .profile-slot')).toBeHidden();
  // Settings holds Sign out as a native POST /logout form.
  await openProfileSettings(page);
  await expect(page.getByRole('heading', { name: 'appearance', level: 2 })).toBeVisible();
  const settingsSignOut = page.locator('[data-settings-panel] .settings-signout-form');
  await expect(settingsSignOut).toHaveAttribute('method', /post/i);
  await expect(settingsSignOut).toHaveAttribute('action', '/logout');
  await expect(settingsSignOut.getByRole('button', { name: /^sign out$/i })).toBeVisible();
  // /friends retires to /profile (raw 302 plus browser landing).
  const friendsRedirect = await page.request.get('/friends', { maxRedirects: 0 });
  expect(friendsRedirect.status()).toBe(302);
  expect(friendsRedirect.headers().location ?? '').toMatch(/\/profile$/);
  await page.goto('/friends');
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await signOut(page);

  // Dave has no avatar: initials-chip fallback on the top bar and identity.
  await signIn(page, 'dave');
  await page.goto('/stories');
  const daveLink = page.getByRole('link', { name: 'Your profile' });
  await expect(daveLink.locator('img.profile-button__avatar')).toHaveCount(0);
  await expect(daveLink.locator('.profile-button__avatar')).toHaveText('D');
  await expect(daveLink.locator('.sparkle-group--empty svg')).toHaveCount(1);
  await expect(daveLink.locator('.sparkle-group--empty svg path')).toHaveCount(3);
  await daveLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Dave', level: 1 })).toBeVisible();
  await expect(page.locator('.home-identity__handle')).toHaveText('@dave.test');
  await expect(page.locator('.home-identity__did')).toHaveText(shortDid(members.dave.did));
  await expect(page.locator('img.home-avatar')).toHaveCount(0);
  await expect(page.locator('.home-avatar')).toHaveText('D');
  // Earlier flows may leave a declined outgoing invite notice; dismiss it so
  // the empty state is visible, then assert the calm empty card.
  await openProfileFriends(page);
  const declinedDismiss = page.getByRole('button', { name: 'dismiss' });
  if ((await declinedDismiss.count()) > 0) {
    await declinedDismiss.first().click();
    await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  }
  await expect(page.getByRole('heading', { name: 'no friends yet' })).toBeVisible();
  await signOut(page);
});

test('invite landing continues to the profile hub', async ({ page }) => {
  await page.goto('/invite/abcdefghijklmnop');
  await expect(page.getByRole('heading', { name: 'chatmo invite', level: 1 })).toBeVisible();
  const continueLink = page.locator('#continue');
  await expect(continueLink).toHaveAttribute('href', '/profile');
  await expect(continueLink).toHaveText('Go to profile');
  await expect(continueLink).toBeHidden();
  expect((await page.request.get('/invite/bad')).status()).toBe(404);
});

test('friend action validation errors use fixed copy', async ({ page }) => {
  await signIn(page, 'alice');
  await openProfileFriends(page);
  await page.locator('#invite-handle').fill('not a valid handle');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  await expect(page.getByRole('alert')).toHaveText('enter a valid handle or DID.');
});


test('profile friend actions keep the native no-JS 302 fallback', async ({ browser }) => {
  const setup = await browser.newContext();
  const setupPage = await setup.newPage();
  await signIn(setupPage, 'carol');
  await openProfileFriends(setupPage);
  await setupPage.locator('#invite-handle').fill('dave.test');
  await setupPage.getByRole('button', { name: 'Send invite' }).click();
  await expect(setupPage.getByRole('heading', { name: 'pending', level: 2 })).toBeVisible();
  const state = await setup.storageState();
  await setup.close();

  const context = await browser.newContext({ javaScriptEnabled: false, storageState: state });
  const page = await context.newPage();
  await page.goto('/profile?tab=friends');
  const form = page.locator('.invite-form');
  await expect(form).toHaveAttribute('method', /post/i);
  await expect(form).toHaveAttribute('action', '/profile');
  const pending = page.locator('[data-profile-kind="outgoing"]');
  await expect(pending).toBeVisible();
  const cancel = pending.getByRole('button', { name: 'cancel' });
  await expect(cancel).toBeVisible();
  const [response] = await Promise.all([
    page.waitForResponse((candidate) =>
      candidate.url().endsWith('/profile') && candidate.request().method() === 'POST',
    ),
    page.waitForURL(`${ORIGIN}/profile?tab=friends`),
    cancel.click(),
  ]);
  expect(response.status()).toBe(302);
  expect(response.headers().location ?? '').toMatch(/\/profile\?tab=friends$/);
  await expect(pending).toHaveCount(0);
  await context.close();
});



test('shareable capability invite links create, copy, accept and reject reuse', async ({ page, browser }) => {
  await signIn(page, 'dave');
  await openProfileFriends(page);
  const create = page.getByRole('button', { name: 'Create invite link' });
  await create.click();
  const result = page.locator('[data-invite-link-result]');
  await expect(result).toBeVisible();
  const link = await page.locator('[data-invite-link-url]').inputValue();
  expect(link).toMatch(/^https?:\/\/[^/]+\/invite\/[A-Za-z0-9_-]{16,64}#[A-Za-z0-9_-]{32,128}$/);
  await page.getByRole('button', { name: /^copy$/i }).click();
  await expect(page.locator('[data-invite-link-status]')).toHaveText(/copied|select and copy/i);
  const openRow = page
    .locator('[data-profile-kind="outgoing"]')
    .filter({ hasText: 'Invite link' });
  await expect(openRow).toBeVisible();
  await expect(openRow.locator('.friend-meta [title]')).toHaveCount(0);

  const recipientContext = await browser.newContext();
  const recipient = await recipientContext.newPage();
  await recipient.goto(link);
  await expect(recipient.locator('#status')).toContainText('Sign in');
  await signIn(recipient, 'carol');
  await recipient.goto(link);
  await expect(recipient.locator('#status')).toHaveText('Invite accepted.');
  await recipient.getByRole('link', { name: 'Go to profile' }).click();
  const members = fixtureMembers();
  await openProfileFriends(recipient);
  await expect(profileFriendRow(recipient, 'mutual', members.dave.did)).toHaveCount(0);

  // Dave's next visit reconciles his own accepted-outgoing half, establishing mutuality.
  await openProfileFriends(page);
  await expect(profileFriendRow(page, 'mutual', members.carol.did)).toBeVisible();
  await openProfileFriends(recipient);
  await expect(profileFriendRow(recipient, 'mutual', members.dave.did)).toBeVisible();

  await recipient.goto(link);
  await expect(recipient.locator('#status')).toHaveText('This invite is no longer available.');
  await recipientContext.close();

  // Restore seeded state (dave has no mutuals for downstream e2e specs).
  await openProfileFriends(page);
  const carolRow = profileFriendRow(page, 'mutual', members.carol.did);
  await carolRow.getByRole('button', { name: 'Remove Carol' }).click();
  await expect(carolRow).toHaveCount(0);
});
