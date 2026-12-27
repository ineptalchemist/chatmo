// Profile hub and friends flows: login/error/friends geometry and safe-area
// chrome (incl. Dave's pending invite and Bob's decline), the D35 profile
// button, the invite landing and friend-action validation copy.
import { test, expect } from '@playwright/test';
import { ORIGIN, fixtureMembers, signIn, signOut } from './helpers';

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
  let box = await page.locator('.postcard').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(20);
    expect(Math.round(box.y)).toBe(76);
    expect(Math.round(box.width)).toBe(350);
    expect(Math.round(box.height)).toBe(320);
  }
  box = await page.locator('.sign-in').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(20);
    expect(Math.round(box.y)).toBe(412);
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
  expect(px(desktopLoginPage.paddingTop)).toBeCloseTo(32, 1);
  expect(px(desktopLoginPage.paddingLeft)).toBeCloseTo(56, 1);
  expect(px(desktopLoginPage.paddingBottom)).toBeCloseTo(48, 1);
  box = await page.locator('.postcard').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(56);
    expect(Math.round(box.y)).toBe(112);
    expect(Math.round(box.width)).toBe(640);
    expect(Math.round(box.height)).toBe(700);
  }
  box = await page.locator('.sign-in').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(816);
    expect(Math.round(box.y)).toBe(250);
    expect(Math.round(box.width)).toBe(448);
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
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'no mutuals yet' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mutuals', level: 2, exact: true })).toHaveCount(0);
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
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Pending invites', level: 2 })).toBeVisible();
  await expect(page.locator('.person-row--pending')).toHaveCount(1);
  // Pending invite rows show @handle with the full DID in the title; no
  // public avatar exists for Bob (Dave is not mutual yet), so the initial
  // chip fallback remains.
  const pendingRow = page.locator('.person-row--pending');
  const pendingBob = fixtureMembers().bob;
  await expect(pendingRow.locator('.person__did')).toHaveText('@bob.test');
  await expect(pendingRow.locator('.person__did')).toHaveAttribute('title', pendingBob.did);
  await expect(pendingRow.locator('img.avatar')).toHaveCount(0);
  await expect(pendingRow.locator('.avatar')).toHaveText('B');
  // A long pending list overflows inside .page and no dock moves beneath it.
  await page
    .locator('.rows-card:not(.settings-card)')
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
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/?signedout=1`);
  await expect(page.getByRole('status')).toHaveText("you've been signed out.");

  // Bob: incoming invite + mutuals, then decline to restore state. (Using
  // Bob here keeps the 24h decline cooldown away from the Dave/Alice flow.)
  await signIn(page, 'bob');
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Invitations for you', level: 2 })).toBeVisible();
  await expect(page.locator('.person-row--invite')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Mutuals', level: 2, exact: true })).toBeVisible();
  await expect(page.locator('.person-row--mutual')).toHaveCount(2);
  const inviteRow = page.locator('.person-row--invite');
  const members = fixtureMembers();
  // Incoming invite from Dave: handle from identity, no avatar -> chip with D.
  await expect(inviteRow.locator('.person__handle')).toHaveText('@dave.test');
  await expect(inviteRow.locator('.person__handle')).toHaveAttribute('title', members.dave.did);
  await expect(inviteRow.locator('img.avatar')).toHaveCount(0);
  await expect(inviteRow.locator('.avatar')).toHaveText('D');
  // Mutuals show @handle plus proxied avatar images from the seeded profiles.
  const aliceRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${members.alice.did}"]`) });
  const aliceAvatar = aliceRow.locator('img.avatar');
  await expect(aliceRow.locator('.person__handle')).toHaveText('@alice.test');
  await expect(aliceAvatar).toHaveAttribute('src', `/avatar/${members.alice.did}`);
  await expect
    .poll(() => aliceAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const carolRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${members.carol.did}"]`) });
  await expect(carolRow.locator('.person__handle')).toHaveText('@carol.test');
  await expect(carolRow.locator('img.avatar')).toHaveAttribute('src', `/avatar/${members.carol.did}`);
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
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect.poll(() => page.evaluate(() =>
    (window as typeof window & { __profileMutationMarker?: string }).__profileMutationMarker,
  )).toBe('kept');
  await expect(page.getByRole('heading', { name: 'Invitations for you', level: 2 })).toHaveCount(0);
  await expect(page.locator('.person-row--mutual')).toHaveCount(2);
  await page.locator('.page').evaluate((el) => { el.scrollTop = 0; });
  let layoutBox = await page.locator('.friends-layout').boundingBox();
  expect(layoutBox).not.toBeNull();
  if (layoutBox) {
    expect(Math.round(layoutBox.x)).toBe(20);
    expect(Math.round(layoutBox.y)).toBe(77);
    expect(Math.round(layoutBox.width)).toBe(350);
  }

  // A long mutuals list scrolls inside .page, not the document; no dock below.
  await page.locator('.rows-card--mutuals').evaluate((el) => {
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

  // Desktop friends 1440x900 geometry (2 columns, no dock since D40). Reset the
  // inner scroller before leaving: the mobile section above scrolled `.page` to
  // the bottom and the D42 Your home card makes the desktop hub scroll inside
  // `.page`, so the pagehide scroll-memory save would restore that offset and
  // move the measured viewport boxes.
  await page.locator('.page').evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.evaluate(() => sessionStorage.clear());
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/profile');
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toHaveCount(0);
  const desktopFriendsPage = await innerScroller('.page');
  expect(px(desktopFriendsPage.paddingTop)).toBeCloseTo(32, 1);
  expect(px(desktopFriendsPage.paddingLeft)).toBeCloseTo(56, 1);
  expect(px(desktopFriendsPage.paddingBottom)).toBeCloseTo(48, 1);
  layoutBox = await page.locator('.friends-layout').boundingBox();
  expect(layoutBox).not.toBeNull();
  if (layoutBox) {
    expect(Math.round(layoutBox.x)).toBe(56);
    expect(Math.round(layoutBox.y)).toBe(112);
    expect(Math.round(layoutBox.width)).toBe(1208);
  }
  box = await page.locator('.circle-lists').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(504);
    expect(Math.round(box.width)).toBe(760);
  }

  // Signed-in 404 keeps the top-right sign-out pill on a 44px hit target.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/this-page-does-not-exist');
  const signOut = page.locator('.error-topbar .sign-out');
  await expect(signOut).toBeVisible();
  const signOutBox = await signOut.boundingBox();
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
  await expect(profileLink.locator('.sparkle-group--empty svg')).toHaveCount(3);
  await expect(page.locator('.topbar .wordmark svg')).toHaveCount(2);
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
  await expect(page.locator('.expanded-slide--selected')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Close story' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Your profile' })).toHaveCount(0);

  // The profile button lands on the read-only identity hub.
  await page.goto('/stories');
  await page.getByRole('link', { name: 'Your profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await expect(page.locator('.identity__handle')).toHaveText('@alice.test');
  await expect(page.locator('.identity__did')).toHaveText(shortDid(members.alice.did));
  await expect(page.locator('.identity__did')).toHaveAttribute('title', members.alice.did);
  const identityAvatar = page.locator('img.identity__avatar');
  await expect(identityAvatar).toHaveAttribute('src', `/avatar/${members.alice.did}`);
  await expect
    .poll(() => identityAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(page.locator('.identity input, .identity textarea, .identity button')).toHaveCount(0);
  await expect(page.locator('.identity .profile-button')).toHaveCount(0);
  // The profile page's own top-bar button is current and framed by 3 sparkles.
  const hubProfileLink = page.locator('header .profile-button');
  await expect(hubProfileLink).toHaveAttribute('aria-current', 'page');
  await expect(hubProfileLink.locator('.sparkle-group--empty svg')).toHaveCount(3);
  // Settings holds Sign out as a native POST /logout form.
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  const settingsSignOut = page.locator('.settings .sign-out-form');
  await expect(settingsSignOut).toHaveAttribute('method', /post/i);
  await expect(settingsSignOut).toHaveAttribute('action', '/logout');
  await expect(settingsSignOut.getByRole('button', { name: 'Sign out' })).toBeVisible();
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
  await expect(daveLink.locator('.sparkle-group--empty svg')).toHaveCount(3);
  await daveLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Dave', level: 1 })).toBeVisible();
  await expect(page.locator('.identity__handle')).toHaveText('@dave.test');
  await expect(page.locator('.identity__did')).toHaveText(shortDid(members.dave.did));
  await expect(page.locator('img.identity__avatar')).toHaveCount(0);
  await expect(page.locator('.identity__avatar')).toHaveText('D');
  // Earlier flows may leave a declined outgoing invite notice; dismiss it so
  // the empty state is visible, then assert the calm empty card.
  const declinedDismiss = page.getByRole('button', { name: 'dismiss' });
  if ((await declinedDismiss.count()) > 0) {
    await declinedDismiss.first().click();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
  }
  await expect(page.getByRole('heading', { name: 'no mutuals yet' })).toBeVisible();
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
  await page.goto('/profile');
  await page.locator('#invite-handle').fill('not a valid handle');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('alert')).toHaveText('enter a valid handle or DID.');
});


test('profile friend actions keep the native no-JS 302 fallback', async ({ browser }) => {
  const setup = await browser.newContext();
  const setupPage = await setup.newPage();
  await signIn(setupPage, 'carol');
  await setupPage.goto('/profile');
  await setupPage.locator('#invite-handle').fill('dave.test');
  await setupPage.getByRole('button', { name: 'Send invite' }).click();
  await expect(setupPage.getByRole('heading', { name: 'Pending invites', level: 2 })).toBeVisible();
  const state = await setup.storageState();
  await setup.close();

  const context = await browser.newContext({ javaScriptEnabled: false, storageState: state });
  const page = await context.newPage();
  await page.goto('/profile');
  const form = page.locator('.invite-form');
  await expect(form).toHaveAttribute('method', /post/i);
  await expect(form).toHaveAttribute('action', '/profile');
  const pending = page.locator('.person-row--pending');
  await expect(pending).toBeVisible();
  const cancel = pending.getByRole('button', { name: 'cancel' });
  await expect(cancel).toBeVisible();
  const [response] = await Promise.all([
    page.waitForResponse((candidate) =>
      candidate.url().endsWith('/profile') && candidate.request().method() === 'POST',
    ),
    page.waitForURL(`${ORIGIN}/profile`),
    cancel.click(),
  ]);
  expect(response.status()).toBe(302);
  expect(response.headers().location ?? '').toMatch(/\/profile$/);
  await expect(pending).toHaveCount(0);
  await context.close();
});



test('shareable capability invite links create, copy, accept and reject reuse', async ({ page, browser }) => {
  await signIn(page, 'dave');
  await page.goto('/profile');
  const create = page.getByRole('button', { name: 'Create invite link' });
  await create.click();
  const result = page.locator('[data-invite-link-result]');
  await expect(result).toBeVisible();
  const link = await page.locator('[data-invite-link-url]').inputValue();
  expect(link).toMatch(/^https?:\/\/[^/]+\/invite\/[A-Za-z0-9_-]{16,64}#[A-Za-z0-9_-]{32,128}$/);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.locator('[data-invite-link-status]')).toHaveText(/copied|select and copy/i);
  const openRow = page.locator('.person-row--pending').filter({ hasText: 'Invite link' });
  await expect(openRow).toBeVisible();
  await expect(openRow.locator('.person__did')).toHaveCount(0);

  const recipientContext = await browser.newContext();
  const recipient = await recipientContext.newPage();
  await recipient.goto(link);
  await expect(recipient.locator('#status')).toContainText('Sign in');
  await signIn(recipient, 'carol');
  await recipient.goto(link);
  await expect(recipient.locator('#status')).toHaveText('Invite accepted.');
  await recipient.getByRole('link', { name: 'Go to profile' }).click();
  const members = fixtureMembers();
  await expect(
    recipient.locator('.person-row--mutual').filter({ has: recipient.locator(`.person__handle[title="${members.dave.did}"]`) }),
  ).toHaveCount(0);

  // Dave's next visit reconciles his own accepted-outgoing half, establishing mutuality.
  await page.goto('/profile');
  await expect(
    page.locator('.person-row--mutual').filter({ has: page.locator(`.person__handle[title="${members.carol.did}"]`) }),
  ).toBeVisible();
  await recipient.goto('/profile');
  await expect(
    recipient.locator('.person-row--mutual').filter({ has: recipient.locator(`.person__handle[title="${members.dave.did}"]`) }),
  ).toBeVisible();

  await recipient.goto(link);
  await expect(recipient.locator('#status')).toHaveText('This invite is no longer available.');
  await recipientContext.close();

  // Restore seeded state (dave has no mutuals for downstream e2e specs).
  await page.goto('/profile');
  const carolRow = page.locator('.person-row--mutual').filter({
    has: page.locator(`.person__handle[title="${members.carol.did}"]`),
  });
  await carolRow.getByRole('button', { name: 'Remove' }).click();
  await expect(carolRow).toHaveCount(0);
});
