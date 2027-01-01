// D42 profile editing flows on /profile/home: signed-out redirect, the builder
// "Your profile" section, validation errors preserving typed values (empty
// display name, long bio, non-image and undecodable oversize avatar), text-only
// save keeping the avatar, avatar upload/replace and remove -> fallback,
// progressive browser auto-resizing of a valid >2 MiB photo down to the 2 MB
// limit, and the edited identity showing for a mutual on /home/<did>,
// /profile rows, the message thread header and comment authors. Uses Carol
// (seeded mutual with both Alice and Bob across the earlier specs) with Bob as
// the mutual viewer, and resets Carol's identity first so retries are
// deterministic.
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
): Promise<{ status: number; etag: string | null; bytes: number; contentType: string | null }> {
  return page.evaluate(async (subject) => {
    const response = await fetch(`/avatar/${subject}`);
    const etag = response.headers.get('etag');
    const contentType = response.headers.get('content-type');
    const bytes = response.ok ? (await response.arrayBuffer()).byteLength : 0;
    return { status: response.status, etag, bytes, contentType };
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

  // Oversize undecodable avatar (just over 2 MiB): the browser resizer leaves
  // it untouched, so the server still rejects it with friendly copy, no save.
  await page.goto('/profile/home');
  const oversize = Buffer.alloc(2 * 1024 * 1024 + 1);
  TEAL_PNG.copy(oversize, 0, 0, 8);
  await page.locator('#profile-avatar-file').setInputFiles({
    name: 'huge.png',
    mimeType: 'image/png',
    buffer: oversize,
  });
  await expect(page.locator('#profile-avatar-status')).toContainText(
    "That image couldn't be read for resizing.",
  );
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

  // Avatar replace: a normal under-2 MB PNG is left byte-for-byte untouched
  // (no resize note), proxied and shown; the preview and remove checkbox
  // appear in the builder.
  await page.goto('/profile/home');
  await page.locator('#profile-avatar-file').setInputFiles({
    name: 'teal.png',
    mimeType: 'image/png',
    buffer: TEAL_PNG,
  });
  await expect(page.locator('#profile-avatar-status')).toBeHidden();
  const untouched = await page.locator('#profile-avatar-file').evaluate((input) => {
    const file = (input as HTMLInputElement).files?.[0];
    return file ? { name: file.name, type: file.type, size: file.size } : null;
  });
  expect(untouched).toEqual({ name: 'teal.png', type: 'image/png', size: TEAL_PNG.length });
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

test('profile editing: a valid >2 MiB photo is auto-resized in the browser and saves', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const members = fixtureMembers();
  const carolDid = members.carol.did;

  await signIn(page, 'carol');
  await page.goto('/profile/home');

  // Generate a noisy 1400×1000 PNG (~4 MB, valid and decodable). Noise keeps
  // PNG compression from shrinking it below the 2 MiB limit.
  const largePngBase64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1400;
    canvas.height = 1000;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d canvas unavailable');
    const image = ctx.createImageData(canvas.width, canvas.height);
    let seed = 0x9e3779b9;
    for (let i = 0; i < image.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      image.data[i] = seed & 0xff;
      image.data[i + 1] = (seed >>> 8) & 0xff;
      image.data[i + 2] = (seed >>> 16) & 0xff;
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('could not encode PNG noise');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x4000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
    }
    return btoa(binary);
  });
  const largePng = Buffer.from(largePngBase64, 'base64');
  expect(largePng.length).toBeGreaterThan(2 * 1024 * 1024);

  const fileInput = page.locator('#profile-avatar-file');
  await fileInput.setInputFiles({
    name: 'phone-photo.png',
    mimeType: 'image/png',
    buffer: largePng,
  });

  const status = page.locator('#profile-avatar-status');
  await expect(status).toBeVisible({ timeout: 30_000 });
  await expect(status).toContainText('Photo resized automatically', { timeout: 30_000 });
  await expect(page.locator('form.profile-editor__form')).toHaveAttribute(
    'data-avatar-resizing',
    'false',
  );
  const resized = await fileInput.evaluate((input) => {
    const file = (input as HTMLInputElement).files?.[0];
    return file ? { name: file.name, type: file.type, size: file.size } : null;
  });
  expect(resized).not.toBeNull();
  if (!resized) return;
  expect(resized.size).toBeGreaterThan(0);
  expect(resized.size).toBeLessThanOrEqual(2 * 1024 * 1024);
  expect(resized.size).toBeLessThan(largePng.length);
  expect(['image/webp', 'image/jpeg', 'image/png']).toContain(resized.type);
  const expectedExt =
    resized.type === 'image/webp' ? '.webp' : resized.type === 'image/png' ? '.png' : '.jpg';
  expect(resized.name).toBe(`phone-photo${expectedExt}`);

  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  const uploaded = await avatarState(page, carolDid);
  expect(uploaded.status).toBe(200);
  expect(uploaded.bytes).toBe(resized.size);
  expect(uploaded.bytes).toBeLessThanOrEqual(2 * 1024 * 1024);
  expect(uploaded.contentType?.split(';')[0]?.trim()).toBe(resized.type);
  const hubAvatar = page.locator('img.home-avatar--img');
  await expect(hubAvatar).toHaveAttribute('src', `/avatar/${carolDid}`);
  await expect
    .poll(() => hubAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);

  // Restore Carol's seeded baseline (name/bio, no avatar) for later specs.
  await page.goto('/profile/home');
  await page.locator('#profile-displayName').fill('Carol');
  await page.locator('#profile-bio').fill('Repair club organiser.');
  const removeBox = page.locator('#profile-avatar-remove');
  if (await removeBox.count()) await removeBox.check();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  expect((await avatarState(page, carolDid)).status).toBe(404);
  await signOut(page);
});
