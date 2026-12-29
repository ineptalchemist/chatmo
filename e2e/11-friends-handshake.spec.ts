// Invite-by-handle and accepted-outgoing handshake: one-sided accept, own
// half on next visit, mutual stories/comments, unfriend and the 24h grace
// hide for the non-mutual. Runs last; needs Alice's and Dave's own stories.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  openProfileFriends,
  openProfileSettings,
  openStory,
  openStoryChat,
  ownStoryKey,
  profileFriendRow,
  railStoryKeys,
  signIn,
  signOut,
} from './helpers';

test('invite by handle, accepted-outgoing handshake, mutual stories, comments and unfriend grace', async ({
  page,
}) => {
  // Capture Alice's current own story, then leave her page so Dave can invite
  // her. The story-upload test signs Dave out, so his only app session is the
  // one below; signing out revokes his OAuth grant, so Alice's accept works on
  // her own half and Dave's half is applied only on his next signed-in visit.
  await signIn(page, 'alice');
  await page.goto('/stories');
  const aliceStoryKey = await ownStoryKey(page);
  const aliceDid = aliceStoryKey.split('/')[0];
  await signOut(page);

  await signIn(page, 'dave');
  await page.goto('/stories');
  const daveStoryKey = await ownStoryKey(page);
  const daveDid = daveStoryKey.split('/')[0];
  await openProfileFriends(page);
  // Clear any earlier declined-invite notice (the geometry test declines an
  // invite from Dave) so this flow starts with no outgoing rows.
  const declinedDismiss = page.getByRole('button', { name: 'dismiss' });
  if ((await declinedDismiss.count()) > 0) {
    await declinedDismiss.first().click();
    await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  }
  // Settings sign-out lives in the settings tab; D40 retired the profile
  // dock entirely (the main-menu dock lives on /stories and /messages).
  await openProfileSettings(page);
  const signOutForm = page.locator('[data-settings-panel] .settings-signout-form');
  await expect(signOutForm).toHaveAttribute('method', /post/i);
  await expect(signOutForm).toHaveAttribute('action', '/logout');
  await expect(signOutForm.getByRole('button', { name: /^sign out$/i })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toHaveCount(0);
  await openProfileFriends(page);
  await expect(page.getByLabel('Handle or DID')).toHaveAttribute('id', 'invite-handle');
  await page.locator('#invite-handle').fill('alice.test');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  await expect(page.getByRole('heading', { name: 'pending', level: 2 })).toBeVisible();
  await expect(profileFriendRow(page, 'outgoing', aliceDid)).toBeVisible();

  // Dave signs out (revoking his stored OAuth session) before Alice accepts,
  // so acceptance writes only Alice's own half; the accepted rendezvous invite
  // remains for Dave to apply his half when he next signs in.
  await signOut(page);

  await signIn(page, 'alice');
  await openProfileFriends(page);
  await expect(page.getByRole('heading', { name: 'invitations', level: 2 })).toBeVisible();
  const inviteRow = profileFriendRow(page, 'incoming', daveDid);
  await expect(inviteRow).toBeVisible();
  await inviteRow.getByRole('button', { name: 'accept' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  // Alice's half is applied but Dave's half is not; under D34 a one-sided
  // edge is pending, never mutual, so Dave is not listed yet.
  const aliceMutuals = profileFriendRow(page, 'mutual', daveDid);
  await expect(aliceMutuals).toHaveCount(0);

  // Without Dave's half Alice cannot see his story yet.
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(daveStoryKey);
  await signOut(page);

  // Dave's next signed-in visit applies his own half from the accepted
  // outgoing invite, then both feeds show the other account's story.
  await signIn(page, 'dave');
  await openProfileFriends(page);
  await expect(profileFriendRow(page, 'mutual', aliceDid)).toBeVisible();
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(aliceStoryKey);
  await signOut(page);

  // Alice sees Dave's story, its media loads, and she comments in his space.
  await signIn(page, 'alice');
  await openProfileFriends(page);
  await expect(profileFriendRow(page, 'mutual', daveDid)).toBeVisible();
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(daveStoryKey);
  await openStory(page, daveStoryKey);
  const daveSlide = page.locator('.story-carousel__card[data-active="true"]');
  await expect(daveSlide).toBeVisible();
  const daveImage = daveSlide.locator('img.story-carousel__image');
  await expect(daveImage).toBeVisible();
  await expect
    .poll(() => daveImage.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const aliceCommentText = `alice on dave ${Date.now()}`;
  await page.locator('#morph-reply').fill(aliceCommentText);
  await page.locator('[data-morph-reply] button[type="submit"]').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const daveComments = daveSlide.locator('.story-carousel__chat');
  await expect(daveComments.getByText(aliceCommentText)).toBeVisible();
  await expect(
    daveSlide.locator('.story-carousel__chat-item').filter({ hasText: aliceCommentText }).locator('.story-carousel__chat-item-head strong'),
  ).toHaveText('Alice');
  await signOut(page);

  // Dave sees Alice's story, media serves through /media/..., and he comments
  // in her space. He then signs out, revoking his OAuth grant again.
  await signIn(page, 'dave');
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(aliceStoryKey);
  await openStory(page, aliceStoryKey);
  const aliceSlide = page.locator('.story-carousel__card[data-active="true"]');
  await expect(aliceSlide).toBeVisible();
  const aliceImage = aliceSlide.locator('img.story-carousel__image');
  await expect(aliceImage).toBeVisible();
  await expect
    .poll(() => aliceImage.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const aliceMediaSrc = await aliceImage.getAttribute('src');
  expect(aliceMediaSrc).toMatch(/^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  const mutualMedia = await page.request.get(aliceMediaSrc ?? '');
  expect(mutualMedia.status()).toBe(200);
  expect(mutualMedia.headers()['content-type']).toMatch(/^image\//);
  expect((await mutualMedia.body()).byteLength).toBeGreaterThan(0);
  const daveCommentText = `dave on alice ${Date.now()}`;
  await page.locator('#morph-reply').fill(daveCommentText);
  await page.locator('[data-morph-reply] button[type="submit"]').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const aliceComments = aliceSlide.locator('.story-carousel__chat');
  await expect(aliceComments.getByText(daveCommentText)).toBeVisible();
  await expect(
    aliceSlide.locator('.story-carousel__chat-item').filter({ hasText: daveCommentText }).locator('.story-carousel__chat-item-head strong'),
  ).toHaveText('Dave');
  await signOut(page);

  // Alice sees Dave's comment on her own story, then unfriends Dave. Her own
  // roster clears immediately, her feed drops Dave's story and his comment is
  // no longer listed; Dave's stale half waits for D34 grace cleanup.
  await signIn(page, 'alice');
  await page.goto('/stories');
  await openStory(page, aliceStoryKey);
  await openStoryChat(page);
  await expect(
    page.locator('.story-carousel__card[data-active="true"] .story-carousel__chat').getByText(daveCommentText),
  ).toBeVisible();
  await openProfileFriends(page);
  const daveRow = profileFriendRow(page, 'mutual', daveDid);
  await expect(daveRow).toBeVisible();
  await daveRow.getByRole('button', { name: 'Remove Dave' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile?tab=friends`);
  await expect(profileFriendRow(page, 'mutual', daveDid)).toHaveCount(0);
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(daveStoryKey);
  await openStory(page, aliceStoryKey);
  await openStoryChat(page);
  await expect(
    page.locator('.story-carousel__card[data-active="true"] .story-carousel__chat').getByText(daveCommentText),
  ).toHaveCount(0);
  await signOut(page);

  // Dave's next visit hides Alice immediately under the mutual check (his
  // own stale half is only removed after the 24h/two-sync grace): his feed is
  // own-only and Alice's blob is denied to the non-mutual.
  await signIn(page, 'dave');
  await openProfileFriends(page);
  await expect(profileFriendRow(page, 'mutual', aliceDid)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'no friends yet' })).toBeVisible();
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(aliceStoryKey);
  const nonMutualMedia = await page.request.get(aliceMediaSrc ?? '');
  expect(nonMutualMedia.status()).toBe(404);
  expect(await nonMutualMedia.text()).toBe('not found');
});
