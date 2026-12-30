// D42 home page flows: signed-out redirect, handle/DID resolution, owner or
// mutual read with home content or the default identity view, non-mutual /
// unknown 404 without existence leak, and the entry links from friends rows,
// comment authors and the message thread header.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  fixtureMembers,
  openProfileFriends,
  openStoryChat,
  profileFriendRow,
  signIn,
  signOut,
} from './helpers';

test('home page: mutual and owner access, default view, 404 gating and entry links', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const members = fixtureMembers();
  const aliceDid = members.alice.did;
  const bobDid = members.bob.did;

  // Signed-out visits redirect to the sign-in landing page.
  await page.goto('/home/alice.test');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'create your space' })).toBeVisible();

  // Carol is a mutual of Alice: handle and DID both resolve to Alice's home.
  await signIn(page, 'carol');
  let response = await page.goto('/home/alice.test');
  expect(response?.status()).toBe(200);
  await expect(page.locator('.home-view')).toHaveAttribute('data-home-theme', 'chatmo');
  await expect(page.locator('.home-view')).toHaveAttribute('data-home-kind', 'home');
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await expect(page.locator('.home-identity__handle')).toHaveText('@alice.test');
  await expect(page.locator('.home-bio')).toHaveText('Community garden volunteer.');
  await expect(page.locator('.home-headline')).toHaveText("Alice's balcony garden");
  await expect(page.locator('.home-status')).toHaveText('Watering at dusk');
  await expect(page.locator('.home-description')).toContainText('third-floor balcony');
  const link = page.getByRole('link', { name: 'Community garden' });
  await expect(link).toHaveAttribute('href', 'https://example.org/garden');
  await expect(link).toHaveAttribute('rel', 'nofollow noopener noreferrer ugc');
  await expect(link).toHaveAttribute('target', '_blank');

  // Banner and photos come through the /media proxy with D42 alt text.
  const banner = page.locator('img.home-banner__img');
  await expect(banner).toHaveAttribute('src', /^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  await expect
    .poll(() => banner.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const photos = page.locator('img.home-photo');
  await expect(photos).toHaveCount(2);
  await expect(photos.nth(0)).toHaveAttribute('alt', 'Coral tomato seedlings');
  await expect(photos.nth(1)).toHaveAttribute('alt', 'Teal watering can');
  for (const photo of await photos.all()) {
    await expect(photo).toHaveAttribute('src', /^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
    await expect
      .poll(() => photo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);
  }

  response = await page.goto(`/home/${aliceDid}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await expect(page.locator('.home-headline')).toHaveText("Alice's balcony garden");

  // Bob has no home record but is Carol's mutual: default identity view (200).
  response = await page.goto('/home/bob.test');
  expect(response?.status()).toBe(200);
  await expect(page.locator('.home-view')).toHaveAttribute('data-home-kind', 'default');
  await expect(page.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible();
  await expect(page.locator('.home-identity__handle')).toHaveText('@bob.test');
  await expect(page.locator('.home-bio')).toHaveText('Soup on Saturdays.');
  await expect(page.locator('.home-default-note')).toHaveText(
    'no home page yet — just their identity.',
  );
  await expect(page.locator('.home-banner, .home-photo')).toHaveCount(0);

  // Entry link on the friends row opens the mutual's home.
  await openProfileFriends(page);
  const bobRow = profileFriendRow(page, 'mutual', bobDid);
  const bobHomeLink = bobRow.getByRole('link', { name: "Open Bob's home" });
  await expect(bobHomeLink).toHaveAttribute('href', `/home/${bobDid}`);
  await bobHomeLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/home/${bobDid}`);
  await expect(page.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible();

  // Thread header entry link opens the peer's home.
  await page.goto(`/messages/${bobDid}`);
  const peerHomeLink = page.locator('.peer-card');
  await expect(peerHomeLink).toHaveAttribute('href', `/home/${bobDid}`);
  await expect(peerHomeLink).toHaveAttribute('aria-label', "Open Bob's home");
  await expect(peerHomeLink.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible();

  // Comment author entry link in the story chat sheet points at the author's home.
  await page.goto(`/stories?story=${encodeURIComponent(`${bobDid}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.story-carousel__card[data-active="true"]');
  await expect(slide).toBeVisible();
  const authorHomeLink = slide.locator('.story-carousel__author--link');
  await expect(authorHomeLink).toHaveAttribute('href', `/home/${bobDid}`);
  await expect(authorHomeLink).toHaveAttribute('aria-label', "Open Bob's home");
  await authorHomeLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/home/${bobDid}`);
  await expect(page.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible();
  await page.goto(`/stories?story=${encodeURIComponent(`${bobDid}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await openStoryChat(page);
  const aliceCommentLink = page
    .locator('.story-carousel__card[data-active="true"]')
    .locator(`.story-carousel__chat-author[href="/home/${aliceDid}"]`)
    .first();
  await expect(aliceCommentLink).toHaveAttribute('aria-label', "Open Alice's home");
  await aliceCommentLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/home/${aliceDid}`);
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await signOut(page);

  // Dave has no mutuals: Alice's home answers 404 by handle and DID, and an
  // unknown handle / bogus DID do too, without revealing whether Alice exists
  // or has a home.
  await signIn(page, 'dave');
  for (const path of [
    '/home/alice.test',
    `/home/${aliceDid}`,
    '/home/nobody.test',
    '/home/did:plc:unknownunknownunknownunknown',
  ]) {
    response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole('heading', { name: 'Lost in the circle' })).toBeVisible();
  }
  await signOut(page);

  // Dave has no mutuals: Alice's home is 404 for him too, and a bogus DID is 404.
  await signIn(page, 'dave');
  for (const path of ['/home/alice.test', '/home/did:plc:unknownunknownunknownunknown']) {
    response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }
  await signOut(page);

  // The owner opens their own home by handle.
  await signIn(page, 'alice');
  response = await page.goto('/home/alice.test');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await expect(page.locator('.home-headline')).toHaveText("Alice's balcony garden");
  await signOut(page);
});
