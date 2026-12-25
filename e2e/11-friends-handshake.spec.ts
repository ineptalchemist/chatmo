// Invite-by-handle and accepted-outgoing handshake: one-sided accept, own
// half on next visit, mutual stories/comments, unfriend and the 24h grace
// hide for the non-mutual. Runs last; needs Alice's and Dave's own stories.
import { test, expect } from '@playwright/test';
import { ORIGIN, openStory, ownStoryKey, railStoryKeys, signIn, signOut } from './helpers';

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
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'your circle', level: 2 })).toBeVisible();
  // Clear any earlier declined-invite notice (the geometry test declines an
  // invite from Dave) so this flow starts with no outgoing rows.
  const declinedDismiss = page.getByRole('button', { name: 'dismiss' });
  if ((await declinedDismiss.count()) > 0) {
    await declinedDismiss.first().click();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
  }
  // Settings sign-out (moved out of the top bar) and the D35 shared dock
  // (gallery/camera links, no friends label).
  const signOutForm = page.locator('.settings .sign-out-form');
  await expect(signOutForm).toHaveAttribute('method', /post/i);
  await expect(signOutForm).toHaveAttribute('action', '/logout');
  await expect(signOutForm.getByRole('button', { name: 'Sign out' })).toBeVisible();
  const dock = page.getByRole('navigation', { name: 'Stories navigation' });
  await expect(dock.getByRole('link', { name: 'friends' })).toHaveCount(0);
  await expect(dock.getByRole('link', { name: 'gallery' })).toHaveAttribute('href', '/stories');
  await expect(dock.getByRole('link', { name: 'Share a story' })).toHaveAttribute(
    'href',
    '/stories?compose=1',
  );
  await expect(page.getByLabel('Handle or DID')).toHaveAttribute('id', 'invite-handle');
  await page.locator('#invite-handle').fill('alice.test');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Pending invites', level: 2 })).toBeVisible();
  await expect(page.locator(`.person-row--pending .person__did[title="${aliceDid}"]`)).toBeVisible();

  // Dave signs out (revoking his stored OAuth session) before Alice accepts,
  // so acceptance writes only Alice's own half; the accepted rendezvous invite
  // remains for Dave to apply his half when he next signs in.
  await signOut(page);

  await signIn(page, 'alice');
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Invitations for you', level: 2 })).toBeVisible();
  const inviteRow = page
    .locator('.person-row--invite')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(inviteRow).toBeVisible();
  await inviteRow.getByRole('button', { name: 'accept' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Mutuals', level: 2 })).toBeVisible();
  // Alice's half is applied but Dave's half is not; under D34 a one-sided
  // edge is pending, never mutual, so Dave is not listed yet.
  const aliceMutuals = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(aliceMutuals).toHaveCount(0);

  // Without Dave's half Alice cannot see his story yet.
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(daveStoryKey);
  await signOut(page);

  // Dave's next signed-in visit applies his own half from the accepted
  // outgoing invite, then both feeds show the other account's story.
  await signIn(page, 'dave');
  await page.goto('/profile');
  await expect(
    page
      .locator('.person-row--mutual')
      .filter({ has: page.locator(`.person__handle[title="${aliceDid}"]`) }),
  ).toBeVisible();
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(aliceStoryKey);
  await signOut(page);

  // Alice sees Dave's story, its media loads, and she comments in his space.
  await signIn(page, 'alice');
  await page.goto('/profile');
  await expect(
    page
      .locator('.person-row--mutual')
      .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) }),
  ).toBeVisible();
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(daveStoryKey);
  await openStory(page, daveStoryKey);
  const daveSlide = page.locator('.expanded-slide--selected');
  await expect(daveSlide.locator('.story-card--expanded')).toBeVisible();
  const daveImage = daveSlide.locator('img.story-image');
  await expect(daveImage).toBeVisible();
  await expect
    .poll(() => daveImage.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const aliceCommentText = `alice on dave ${Date.now()}`;
  await page.locator('#comment-text').fill(aliceCommentText);
  await daveSlide.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const daveComments = page.locator('.expanded-slide--selected .stories-comments');
  await expect(daveComments.getByText(aliceCommentText)).toBeVisible();
  await expect(
    page.locator('.expanded-slide--selected .comment-row').filter({ hasText: aliceCommentText }).locator('.comment-name'),
  ).toHaveText('Alice');
  await signOut(page);

  // Dave sees Alice's story, media serves through /media/..., and he comments
  // in her space. He then signs out, revoking his OAuth grant again.
  await signIn(page, 'dave');
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(aliceStoryKey);
  await openStory(page, aliceStoryKey);
  const aliceSlide = page.locator('.expanded-slide--selected');
  await expect(aliceSlide.locator('.story-card--expanded')).toBeVisible();
  const aliceImage = aliceSlide.locator('img.story-image');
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
  await page.locator('#comment-text').fill(daveCommentText);
  await aliceSlide.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const aliceComments = page.locator('.expanded-slide--selected .stories-comments');
  await expect(aliceComments.getByText(daveCommentText)).toBeVisible();
  await expect(
    page.locator('.expanded-slide--selected .comment-row').filter({ hasText: daveCommentText }).locator('.comment-name'),
  ).toHaveText('Dave');
  await signOut(page);

  // Alice sees Dave's comment on her own story, then unfriends Dave. Her own
  // roster clears immediately, her feed drops Dave's story and his comment is
  // no longer listed; Dave's stale half waits for D34 grace cleanup.
  await signIn(page, 'alice');
  await page.goto('/stories');
  await openStory(page, aliceStoryKey);
  await expect(
    page.locator('.expanded-slide--selected .stories-comments').getByText(daveCommentText),
  ).toBeVisible();
  await page.goto('/profile');
  const daveRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(daveRow).toBeVisible();
  await daveRow.getByRole('button', { name: 'remove' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(
    page.locator('.person-row--mutual').filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) }),
  ).toHaveCount(0);
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(daveStoryKey);
  await openStory(page, aliceStoryKey);
  await expect(
    page.locator('.expanded-slide--selected .stories-comments').getByText(daveCommentText),
  ).toHaveCount(0);
  await signOut(page);

  // Dave's next visit hides Alice immediately under the mutual check (his
  // own stale half is only removed after the 24h/two-sync grace): his feed is
  // own-only and Alice's blob is denied to the non-mutual.
  await signIn(page, 'dave');
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'your circle', level: 2 })).toBeVisible();
  await expect(
    page.locator('.person-row--mutual').filter({ has: page.locator(`.person__handle[title="${aliceDid}"]`) }),
  ).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'no mutuals yet' })).toBeVisible();
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(aliceStoryKey);
  const nonMutualMedia = await page.request.get(aliceMediaSrc ?? '');
  expect(nonMutualMedia.status()).toBe(404);
  expect(await nonMutualMedia.text()).toBe('not found');
});
