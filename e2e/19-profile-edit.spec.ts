// D42 profile editing flows on /profile/home: signed-out redirect, the builder
// "Your profile" section, validation errors preserving typed values (empty
// display name, long bio, non-image and oversize avatar), text-only save
// keeping the avatar, avatar upload/replace and remove -> fallback, and the
// edited identity showing for a mutual on /home/<did>, /profile rows, the
// message thread header and comment authors. Uses Carol (seeded mutual with
// both Alice and Bob across the earlier specs) with Bob as the mutual viewer,
// and resets Carol's identity first so retries are deterministic.
import { test, expect, type Page } from '@playwright/test';
import {
  ORIGIN,
  fixtureMembers,
  openProfileFriends,
  openStoryChat,
  profileFriendRow,
  signIn,
  signOut,
} from './helpers';

// Distinct valid 8×8 PNGs from the fixture blob set: teal for uploads.
const TEAL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPQa2vHihiGlgQAr0pOwdIqOmsAAAAASUVORK5CYII=',
  'base64',
);

async function avatarState(
  page: Page,
  did: string,
): Promise<{ status: number; etag: string | null; bytes: number }> {
  return page.evaluate(async (subject) => {
    const response = await fetch(`/avatar/${subject}`);
    const etag = response.headers.get('etag');
    const bytes = response.ok ? (await response.arrayBuffer()).byteLength : 0;
    return { status: response.status, etag, bytes };
  }, did);
}

test('profile editing: builder section, validation, avatar keep/replace/remove and mutual precedence', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const members = fixtureMembers();
  const carolDid = members.carol.did;
  const bobDid = members.bob.did;
  const bobStory = `${bobDid}/3n4tvsdxz2222`;

  // Signed-out visits redirect to the sign-in landing page.
  await page.goto('/profile/home');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'create your space' })).toBeVisible();

  await signIn(page, 'carol');

  // Reset Carol to a known baseline (seeded name/bio, no avatar) so a retry
  // after a partial failure starts from the same state.
  await page.goto('/profile/home');
  await page.locator('#profile-displayName').fill('Carol');
  await page.locator('#profile-bio').fill('Repair club organiser.');
  const removeBox = page.locator('#profile-avatar-remove');
  if (await removeBox.count()) await removeBox.check();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);

  // The builder renders Your profile above the home editor with limits and
  // safe multipart attributes.
  await page.goto('/profile/home');
  const profileEditor = page.locator('.profile-editor');
  await expect(profileEditor).toBeVisible();
  await expect(
    profileEditor.getByRole('heading', { name: 'Your profile', level: 2 }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'edit home', level: 1 })).toBeVisible();
  const profileForm = page.locator('form.profile-editor__form');
  await expect(profileForm).toHaveAttribute('action', '/profile/home');
  await expect(profileForm).toHaveAttribute('enctype', 'multipart/form-data');
  await expect(profileForm).toHaveAttribute('data-astro-reload', '');
  await expect(profileForm.locator('input[name="intent"]')).toHaveValue('profile');
  await expect(page.locator('#profile-displayName')).toHaveValue('Carol');
  await expect(page.locator('#profile-bio')).toHaveValue('Repair club organiser.');
  await expect(page.locator('#profile-avatar-file')).toHaveAttribute(
    'accept',
    'image/jpeg,image/png,image/webp',
  );
  await expect(profileEditor).toContainText('1–64 characters');
  await expect(profileEditor).toContainText('256 characters max.');
  await expect(profileEditor).toContainText('up to 2 MB');
  await expect(page.getByRole('button', { name: 'Save profile' })).toBeVisible();
  // Baseline reset removed the avatar: no preview, no remove checkbox.
  await expect(page.locator('.profile-editor__avatar-img')).toHaveCount(0);
  await expect(page.locator('#profile-avatar-remove')).toHaveCount(0);

  // Empty display name: fixed error, typed values preserved.
  await page.locator('#profile-displayName').fill('');
  await page.locator('#profile-bio').fill('Typed bio kept');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.getByRole('alert')).toContainText('Add a display name.');
  await expect(page.locator('#profile-displayName')).toHaveValue('');
  await expect(page.locator('#profile-bio')).toHaveValue('Typed bio kept');

  // Over-long bio: fixed error, typed values preserved.
  await page.goto('/profile/home');
  await page.locator('#profile-bio').fill('a'.repeat(257));
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.getByRole('alert')).toContainText(
    'Bio is too long — 256 characters max.',
  );
  await expect(page.locator('#profile-bio')).toHaveValue('a'.repeat(257));

  // Non-image avatar: friendly copy, typed text preserved.
  await page.goto('/profile/home');
  await page.locator('#profile-displayName').fill('Carol Typed');
  await page.locator('#profile-avatar-file').setInputFiles({
    name: 'not-an-image.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.getByRole('alert')).toContainText(
    "That file isn't a JPEG, PNG or WebP image.",
  );
  await expect(page.locator('#profile-displayName')).toHaveValue('Carol Typed');

  // Oversize avatar (just over 2 MiB): friendly copy, no save.
  await page.goto('/profile/home');
  const oversize = Buffer.alloc(2 * 1024 * 1024 + 1);
  TEAL_PNG.copy(oversize, 0);
  await page.locator('#profile-avatar-file').setInputFiles({
    name: 'huge.png',
    mimeType: 'image/png',
    buffer: oversize,
  });
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.getByRole('alert')).toContainText(
    'That image is too large. Keep it under 2 MB.',
  );

  // Text-only save: updated name and bio show on the hub and the home page.
  await page.goto('/profile/home');
  await page.locator('#profile-displayName').fill('Carol Edited');
  await page.locator('#profile-bio').fill('Garden club and soup.');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.locator('.home-identity__name')).toHaveText('Carol Edited');
  await expect(page.locator('.home-identity__handle')).toHaveText('@carol.test');
  await page.goto(`/home/${carolDid}`);
  await expect(page.locator('.home-identity__name')).toHaveText('Carol Edited');
  await expect(page.locator('.home-bio')).toHaveText('Garden club and soup.');
  expect((await avatarState(page, carolDid)).status).toBe(404);

  // Avatar replace: the uploaded PNG is proxied and shown; the preview and
  // remove checkbox appear in the builder.
  await page.goto('/profile/home');
  await page.locator('#profile-avatar-file').setInputFiles({
    name: 'teal.png',
    mimeType: 'image/png',
    buffer: TEAL_PNG,
  });
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  const uploaded = await avatarState(page, carolDid);
  expect(uploaded.status).toBe(200);
  expect(uploaded.bytes).toBe(TEAL_PNG.length);
  expect(uploaded.etag).toBeTruthy();
  const hubAvatar = page.locator('img.home-avatar--img');
  await expect(hubAvatar).toHaveAttribute('src', `/avatar/${carolDid}`);
  await expect
    .poll(() => hubAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await page.goto(`/home/${carolDid}`);
  const homeAvatar = page.locator('img.home-avatar--img');
  await expect(homeAvatar).toHaveAttribute('src', `/avatar/${carolDid}`);
  await expect
    .poll(() => homeAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);

  // Reopening the builder shows the current avatar preview + remove checkbox.
  await page.goto('/profile/home');
  const previewImg = page.locator('img.profile-editor__avatar-img');
  await expect(previewImg).toHaveAttribute('src', `/avatar/${carolDid}`);
  await expect(page.locator('#profile-avatar-remove')).toBeVisible();
  await expect(page.getByText('Replace avatar')).toBeVisible();

  // Text-only save keeps the existing avatar blob ref (same ETag/bytes).
  await page.locator('#profile-displayName').fill('Carol Edited Two');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.locator('.home-identity__name')).toHaveText('Carol Edited Two');
  const kept = await avatarState(page, carolDid);
  expect(kept).toMatchObject({ status: 200, etag: uploaded.etag, bytes: TEAL_PNG.length });

  // A mutual (Bob) sees the edited identity across chatmo surfaces: home page,
  // circle row, message thread header and comment author.
  await signOut(page);
  await signIn(page, 'bob');
  await page.goto(`/home/${carolDid}`);
  await expect(page.locator('.home-identity__name')).toHaveText('Carol Edited Two');
  await expect(page.locator('.home-bio')).toHaveText('Garden club and soup.');
  const mutualHomeAvatar = page.locator('img.home-avatar--img');
  await expect(mutualHomeAvatar).toHaveAttribute('src', `/avatar/${carolDid}`);
  await expect
    .poll(() =>
      mutualHomeAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0),
    )
    .toBe(true);

  await openProfileFriends(page);
  const carolRow = profileFriendRow(page, 'mutual', carolDid);
  await expect(carolRow.locator('.friend-name')).toHaveText('Carol Edited Two');
  await expect(carolRow.locator('img.friend-avatar--img')).toHaveAttribute(
    'src',
    `/avatar/${carolDid}`,
  );

  await page.goto(`/messages/${carolDid}`);
  await expect(page.locator('.peer-name')).toHaveText('Carol Edited Two');
  const peerAvatar = page.locator('.peer-card img.d45-avatar-spark__img');
  await expect(peerAvatar).toHaveAttribute('src', `/avatar/${carolDid}`);
  await expect
    .poll(() => peerAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);

  // Bob's story carries Carol's comment; the author name comes from the
  // refreshed profile copy.
  await page.goto(`/stories?story=${encodeURIComponent(bobStory)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await openStoryChat(page);
  const commentAuthor = page
    .locator('.story-carousel__card[data-active="true"] .story-carousel__chat-author')
    .filter({ hasText: 'Carol Edited Two' });
  await expect(commentAuthor.first()).toBeVisible();

  // Remove avatar: falls back to the initials chip everywhere and the proxy
  // answers 404; the builder no longer offers remove/preview.
  await signOut(page);
  await signIn(page, 'carol');
  await page.goto('/profile/home');
  await page.locator('#profile-avatar-remove').check();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.locator('img.home-avatar--img')).toHaveCount(0);
  await expect(page.locator('span.home-avatar')).toBeVisible();
  expect((await avatarState(page, carolDid)).status).toBe(404);
  await page.goto(`/home/${carolDid}`);
  await expect(page.locator('img.home-avatar--img')).toHaveCount(0);
  await expect(page.locator('span.home-avatar')).toBeVisible();
  await page.goto('/profile/home');
  await expect(page.locator('img.profile-editor__avatar-img')).toHaveCount(0);
  await expect(page.locator('#profile-avatar-remove')).toHaveCount(0);

  // Restore the seeded display name and bio for later specs.
  await page.locator('#profile-displayName').fill('Carol');
  await page.locator('#profile-bio').fill('Repair club organiser.');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.locator('.home-identity__name')).toHaveText('Carol');
  await signOut(page);
});
