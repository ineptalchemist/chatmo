// D42 home builder flows: signed-out redirect, /profile "Your home" card and
// links, text-only save, banner + photo uploads, keep/remove a photo with alt,
// validation errors (unsafe link URL, non-image and oversize uploads) and the
// Reset home action. Uses Dave (no seeded home) so earlier home specs keep
// their fixture state.
import { test, expect } from '@playwright/test';
import { ORIGIN, PNG_BYTES, fixtureMembers, signIn, signOut } from './helpers';

test('home builder: hub entry, save, uploads, validation and reset', async ({ page }) => {
  test.setTimeout(240_000);
  const dave = fixtureMembers().dave;
  const daveDid = dave.did;

  // Signed-out visits redirect to the sign-in landing page.
  await page.goto('/profile/home');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'create your space' })).toBeVisible();

  await signIn(page, 'dave');

  // /profile hub renders the public HomePage (default identity view) plus the
  // owner entry links to the profile/home builder and public page.
  await page.goto('/profile');
  const homeView = page.locator('.home-view');
  await expect(homeView).toBeVisible();
  await expect(homeView).toHaveAttribute('data-home-kind', 'default');
  await expect(homeView.locator('.home-default-note')).toContainText('no home page yet');
  const editLink = page.getByRole('link', { name: 'edit home' });
  const viewLink = page.getByRole('link', { name: /view page/i });
  await expect(editLink).toHaveAttribute('href', '/profile/home');
  await expect(viewLink).toHaveAttribute('href', `/home/${daveDid}`);

  // The builder GET renders the empty editor with limits and safe file inputs.
  await editLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.getByRole('heading', { name: 'edit home', level: 1 })).toBeVisible();
  await expect(page.locator('#home-headline')).toHaveValue('');
  const form = page.locator('form.home-editor__form');
  await expect(form).toHaveAttribute('action', '/profile/home');
  await expect(form).toHaveAttribute('enctype', 'multipart/form-data');
  await expect(form).toHaveAttribute('data-astro-reload', '');
  await expect(page.locator('form.home-editor__reset')).toHaveAttribute(
    'data-astro-reload',
    '',
  );
  await expect(page.locator('#home-banner-file')).toHaveAttribute(
    'accept',
    'image/jpeg,image/png,image/webp',
  );
  await expect(page.locator('#home-new-photo-1')).toHaveAttribute(
    'accept',
    'image/jpeg,image/png,image/webp',
  );
  const editorCopy = page.locator('.home-editor');
  await expect(editorCopy).toContainText('64 characters max.');
  await expect(editorCopy).toContainText('256 characters max.');
  await expect(editorCopy).toContainText('Up to 6 links.');
  await expect(editorCopy).toContainText('Up to 4 photos.');
  await expect(editorCopy).toContainText('returns your profile to the default identity view');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset home' })).toBeVisible();

  // Save text-only fields and two links (the other empty rows are ignored).
  await page.locator('#home-headline').fill('Dave at the stove');
  await page.locator('#home-status').fill('Soup on Saturdays');
  await page.locator('#home-description').fill('A small kitchen and a big pot.');
  await page.locator('#home-link-title-1').fill('Soup club');
  await page.locator('#home-link-url-1').fill('https://example.org/soup');
  await page.locator('#home-link-title-2').fill('Garden');
  await page.locator('#home-link-url-2').fill('https://example.org/garden');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.locator('.home-view')).toBeVisible();
  await expect(page.locator('.home-view')).toHaveAttribute('data-home-kind', 'home');
  await expect(page.locator('.home-headline')).toHaveText('Dave at the stove');
  await expect(page.locator('.home-status')).toHaveText('Soup on Saturdays');

  // /home/<did> shows the saved home content.
  await page.goto(`/home/${daveDid}`);
  await expect(page.locator('.home-view')).toHaveAttribute('data-home-kind', 'home');
  await expect(page.locator('.home-headline')).toHaveText('Dave at the stove');
  await expect(page.locator('.home-status')).toHaveText('Soup on Saturdays');
  await expect(page.locator('.home-description')).toHaveText('A small kitchen and a big pot.');
  const soupLink = page.getByRole('link', { name: 'Soup club' });
  await expect(soupLink).toHaveAttribute('href', 'https://example.org/soup');
  await expect(soupLink).toHaveAttribute('rel', 'nofollow noopener noreferrer ugc');
  await expect(page.getByRole('link', { name: 'Garden' })).toHaveAttribute(
    'href',
    'https://example.org/garden',
  );

  // Reopening the builder keeps the saved values in the form.
  await page.goto('/profile/home');
  await expect(page.locator('#home-headline')).toHaveValue('Dave at the stove');
  await expect(page.locator('#home-status')).toHaveValue('Soup on Saturdays');
  await expect(page.locator('#home-description')).toHaveValue('A small kitchen and a big pot.');
  await expect(page.locator('#home-link-title-1')).toHaveValue('Soup club');
  await expect(page.locator('#home-link-url-1')).toHaveValue('https://example.org/soup');
  await expect(page.locator('#home-link-title-2')).toHaveValue('Garden');

  // Banner + two photo uploads show on /home/<did> through the /media proxy.
  await page.locator('#home-banner-file').setInputFiles({
    name: 'banner.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await page.locator('#home-new-photo-1').setInputFiles({
    name: 'photo-1.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await page.locator('#home-new-photo-alt-1').fill('First bowl');
  await page.locator('#home-new-photo-2').setInputFiles({
    name: 'photo-2.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await page.locator('#home-new-photo-alt-2').fill('Second bowl');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await page.goto(`/home/${daveDid}`);
  const banner = page.locator('img.home-banner__img');
  await expect(banner).toHaveAttribute('src', /^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  await expect
    .poll(() => banner.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const photos = page.locator('img.home-photo');
  await expect(photos).toHaveCount(2);
  await expect(photos.nth(0)).toHaveAttribute('alt', 'First bowl');
  await expect(photos.nth(1)).toHaveAttribute('alt', 'Second bowl');
  for (const photo of await photos.all()) {
    await expect(photo).toHaveAttribute('src', /^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
    await expect
      .poll(() => photo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);
  }

  // Keep only the second photo and change its alt text.
  await page.goto('/profile/home');
  await expect(page.locator('.photo-card')).toHaveCount(2);
  await expect(page.locator('#home-photo-keep-0')).toBeChecked();
  await expect(page.locator('#home-photo-keep-1')).toBeChecked();
  await page.locator('#home-photo-keep-0').uncheck();
  await page.locator('#home-photo-alt-1').fill('Second bowl, changed');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await page.goto(`/home/${daveDid}`);
  await expect(page.locator('img.home-photo')).toHaveCount(1);
  await expect(page.locator('img.home-photo')).toHaveAttribute('alt', 'Second bowl, changed');

  // Unsafe link URL: fixed field error, typed values preserved, no save.
  await page.goto('/profile/home');
  await page.locator('#home-headline').fill('Draft keeps');
  await page.locator('#home-link-title-3').fill('Bad link');
  await page.locator('#home-link-url-3').fill('javascript:alert(1)');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.getByRole('alert')).toContainText('Link 3 needs a valid https:// web address.');
  await expect(page.locator('#home-headline')).toHaveValue('Draft keeps');
  await expect(page.locator('#home-link-title-3')).toHaveValue('Bad link');

  // Non-image upload: friendly copy, typed values preserved.
  await page.locator('#home-link-title-3').fill('');
  await page.locator('#home-link-url-3').fill('');
  await page.locator('#home-banner-file').setInputFiles({
    name: 'not-an-image.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.getByRole('alert')).toContainText("That file isn't a JPEG, PNG or WebP image.");
  await expect(page.locator('#home-headline')).toHaveValue('Draft keeps');

  // Oversize photo upload (just over 10 MiB): friendly copy, no save.
  const oversize = Buffer.alloc(10 * 1024 * 1024 + 1);
  PNG_BYTES.copy(oversize, 0);
  await page.locator('#home-new-photo-1').setInputFiles({
    name: 'huge.png',
    mimeType: 'image/png',
    buffer: oversize,
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/home`);
  await expect(page.getByRole('alert')).toContainText('Photo 1 is too large. Keep it under 10 MB.');
  await expect(page.locator('#home-headline')).toHaveValue('Draft keeps');

  // Reset home removes the record and returns to the default identity view.
  await page.getByRole('button', { name: 'Reset home' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.locator('.home-view')).toHaveAttribute('data-home-kind', 'default');
  await expect(page.locator('.home-default-note')).toContainText('no home page yet');
  await page.goto(`/home/${daveDid}`);
  await expect(page.locator('.home-view')).toHaveAttribute('data-home-kind', 'default');
  await expect(page.locator('.home-default-note')).toHaveText(
    'no home page yet — just their identity.',
  );
  await signOut(page);
});
