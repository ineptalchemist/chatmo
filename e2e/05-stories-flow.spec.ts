// Story flows: Dave's no-mutuals empty state, image-content validation and
// uploads, the D32 submit lock/idempotent replay, Alice's mutuals feed, own
// story posting and a mutual comment.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  PNG_BYTES,
  chooseStoryFile,
  duplicateDomIds,
  expectDocumentLocked,
  expectStoryComposerOpen,
  fixtureMembers,
  openStoryChat,
  signIn,
  signOut,
} from './helpers';

test('stories no-mutuals state stays inside the locked shell at target sizes', async ({
  page,
}) => {
  // Runs before the story-upload flow gives Dave his own active story, while
  // the seeded fixture still has no mutuals and no stories for him.
  await signIn(page, 'dave');
  for (const size of [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 360, height: 640 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ]) {
    const label = `${size.width}x${size.height}`;
    await page.setViewportSize(size);
    await page.goto('/stories');
    await expect(page.getByRole('heading', { name: 'Your circle is empty' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Invite friends' })).toHaveAttribute('href', '/profile');
    await expect(page.locator('.stories-empty-wrap')).toBeVisible();
    await expectDocumentLocked(page, `no-mutuals ${label}`);
    await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
  }
  // Leave no dave session behind: the story-upload flow expects to own his
  // only app session so signing out queues his half of the handshake later.
  await signOut(page);
});

test('story uploads are checked by image content, with fixed error copy', async ({ page }) => {
  // Use dave (no seeded mutuals) so the accepted story does not change the
  // carousel state later tests assert on for alice's circle.
  await signIn(page, 'dave');
  // The dock's camera input opens the popup with a preview once a file is picked.
  await page.locator('#story-image-camera').setInputFiles({
    name: 'not-an-image.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await expectStoryComposerOpen(page);
  await expect(page.locator('.story-composer .composer-preview img')).toBeVisible();
  const initialSubmissionId = await page.locator('input[name="submissionId"]').inputValue();

  // Non-image bytes declared image/png are rejected; the raw validation
  // message is not shown, and the popup stays open over /stories.
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expectStoryComposerOpen(page);
  await expect(page.locator('.story-composer').getByRole('alert')).toHaveText(
    "That file isn't a JPEG, PNG or WebP image.",
  );
  // D32: the error re-render keeps the posted submission id so a retry
  // resolves to the same story instead of creating a second record.
  await expect(page.locator('input[name="submissionId"]')).toHaveValue(initialSubmissionId);

  // Real PNG bytes labelled application/octet-stream are accepted because the
  // server detects the type from the bytes, not the browser MIME string.
  const caption = `sniffed story ${Date.now()}`;
  await page.locator('#story-image').setInputFiles({
    name: 'story.bin',
    mimeType: 'application/octet-stream',
    buffer: PNG_BYTES,
  });
  await expectStoryComposerOpen(page);
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(page.locator('.story-carousel__card[data-active="true"]')).toContainText(
    caption,
  );
  // Leave no dave app session behind so the queued-handshake test below can
  // revoke his OAuth grant by signing out his only session.
  await signOut(page);
});

test('story composer locks submit and replays one submission id across duplicate posts', async ({
  page,
}) => {
  await signIn(page, 'dave');
  await page.goto('/stories');
  await chooseStoryFile(page);
  const composer = page.locator('form.composer-form');
  const submissionInput = composer.locator('input[name="submissionId"]');
  await expect(submissionInput).toHaveCount(1);
  await expect(submissionInput).toHaveValue(
    /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/,
  );

  // First submit marks the form busy and disables the button; a second
  // submit event is cancelled until the page unloads (or bfcache restores it).
  const lock = await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>('form.composer-form');
    const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!form || !button) throw new Error('composer form missing');
    const first = new Event('submit', { bubbles: true, cancelable: true });
    const firstAllowed = form.dispatchEvent(first);
    const afterFirst = {
      submitting: form.dataset.submitting,
      ariaBusy: form.getAttribute('aria-busy'),
      disabled: button.disabled,
      ariaDisabled: button.getAttribute('aria-disabled'),
    };
    const second = new Event('submit', { bubbles: true, cancelable: true });
    const secondAllowed = form.dispatchEvent(second);
    return {
      firstAllowed,
      afterFirst,
      secondAllowed,
      secondPrevented: second.defaultPrevented,
    };
  });
  expect(lock.firstAllowed).toBe(true);
  expect(lock.afterFirst).toEqual({
    submitting: 'true',
    ariaBusy: 'true',
    disabled: true,
    ariaDisabled: 'true',
  });
  expect(lock.secondAllowed).toBe(false);
  expect(lock.secondPrevented).toBe(true);

  // Two concurrent POSTs carrying the same freshly rendered submission id
  // both land on the same story URL and produce exactly one card/slide.
  await page.goto('/stories');
  const caption = `idempotent story ${Date.now()}`;
  const duplicate = await page.evaluate(
    async ({ caption, pngBase64 }) => {
      const form = document.querySelector<HTMLFormElement>('form.composer-form');
      if (!form) throw new Error('composer form missing');
      const id = form.querySelector<HTMLInputElement>('input[name="submissionId"]')?.value ?? '';
      const action = form.getAttribute('action') ?? '/stories';
      const binary = atob(pngBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const post = () => {
        const data = new FormData();
        data.set('intent', 'story');
        data.set('submissionId', id);
        data.set('text', caption);
        data.set('image', new File([bytes], 'story.png', { type: 'image/png' }));
        return fetch(action, { method: 'POST', body: data, redirect: 'follow' });
      };
      const responses = await Promise.all([post(), post()]);
      return {
        id,
        statuses: responses.map((response) => response.status),
        urls: responses.map((response) => response.url),
      };
    },
    { caption, pngBase64: PNG_BYTES.toString('base64') },
  );
  expect(duplicate.id).toMatch(
    /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/,
  );
  expect(duplicate.statuses).toEqual([200, 200]);
  expect(duplicate.urls[0]).toBe(duplicate.urls[1]);
  const storyUrl = new URL(duplicate.urls[0] ?? '');
  expect(storyUrl.pathname).toBe('/stories');
  expect(storyUrl.searchParams.get('carousel')).toBe('1');
  expect(storyUrl.searchParams.get('story')?.split('/').pop()).toBe(duplicate.id);
  await page.goto(duplicate.urls[0] ?? '/stories');
  await expect(
    page.locator('.story-carousel__card').filter({ hasText: caption }),
  ).toHaveCount(1);
  await signOut(page);
});

test('sign-in shows mutuals stories with images and comments', async ({ page }) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  await expect(page.getByRole('heading', { name: 'Stories', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'chatmo stories' })).toContainText('chatmo');
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
  await expect(page.locator('header.container')).toHaveCount(0);
  const rail = page.locator('.story-carousel');
  await expect(rail).toBeVisible();
  const storyLinks = rail.locator('.story-carousel__open[href^="?story="]');
  await expect(storyLinks.first()).toBeVisible();
  expect(await storyLinks.count()).toBeGreaterThanOrEqual(2);
  await expect(page.getByText('2 from your circle')).toBeVisible();
  await expect(page.locator('.stories-skeleton')).toBeHidden();
  await expect(page.locator('.active-count--pending')).toBeHidden();
  await expect(page.locator('.topbar .profile-button')).toBeVisible();

  // Open Bob's seeded story directly to check its image and comments. A clean
  // `?story=` URL redirects once to the canonical carousel URL.
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const active = page.locator('.story-carousel__card[data-active="true"]');
  await expect(active).toBeVisible();
  await expect(active).toContainText('Bob');
  const image = active.locator('img.story-carousel__image');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('src', /^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);

  await openStoryChat(page);
  const chat = active.locator('.story-carousel__chat');
  await expect(chat.getByText('That fog looks magical!')).toBeVisible();
  await expect(chat.getByText('Wish I had seen it before work.')).toBeVisible();
  await expect(active.locator('.story-carousel__author-name')).toHaveText('Bob');
  await expect(active.locator('.story-carousel__author-handle')).toHaveText('@bob.test');
  const cardAvatar = active.locator('img.story-carousel__avatar-img');
  await expect(cardAvatar).toHaveAttribute('src', `/avatar/${members.bob.did}`);
  await expect
    .poll(() => cardAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);

  const carolComment = active
    .locator('.story-carousel__chat-item')
    .filter({ hasText: 'That fog looks magical!' });
  await expect(carolComment.locator('.story-carousel__chat-item-head strong')).toHaveText('Carol');
  await expect(carolComment.locator('.story-carousel__chat-author')).toHaveAttribute(
    'href',
    `/home/${members.carol.did}`,
  );
  const commentAvatar = carolComment.locator('img.story-carousel__chat-avatar-img');
  await expect(commentAvatar).toHaveAttribute('src', `/avatar/${members.carol.did}`);
  await expect
    .poll(() => commentAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(page.locator('#morph-reply')).toHaveAttribute('maxlength', '300');
  await expect(active.locator('.story-carousel__chat-alert')).toBeHidden();

  await expect
    .poll(async () => {
      const box = await active.boundingBox();
      if (!box) return Number.POSITIVE_INFINITY;
      return Math.abs(box.x + box.width / 2 - 1280 / 2);
    })
    .toBeLessThan(2);
  expect(await duplicateDomIds(page)).toEqual([]);
});

test('posting a story shows it in your story and viewers', async ({ page }) => {
  await signIn(page, 'alice');
  await chooseStoryFile(page, '#story-image-camera');
  await expect(page.getByRole('heading', { name: 'Share a story' })).toBeVisible();
  await expect(page.locator('.story-composer').getByText('Cancel')).toBeVisible();
  await expect(page.locator('.story-composer').getByRole('button', { name: 'Post story' })).toBeVisible();
  const captionInput = page.locator('#story-caption');
  await expect(captionInput).toHaveAttribute('maxlength', '200');
  await expect(captionInput).toHaveAttribute('enterkeyhint', 'done');
  await expect(captionInput).toHaveAttribute('autocapitalize', 'sentences');
  await expect(captionInput).toHaveAttribute('autocomplete', 'off');
  const caption = `e2e story ${Date.now()}`;
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const active = page.locator('.story-carousel__card[data-active="true"]');
  await expect(active).toBeVisible();
  const image = active.locator('img.story-carousel__image');
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(active).toContainText('your story');
  await expect(active).toContainText(caption);

  const ownCommentText = `e2e own comment ${Date.now()}`;
  const reply = page.locator('#morph-reply');
  await expect(reply).toBeVisible();
  await reply.fill(ownCommentText);
  await page.locator('[data-morph-reply] button[type="submit"]').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(
    active.locator('.story-carousel__chat-item').filter({ hasText: ownCommentText }),
  ).toBeVisible();

  // Close the underlay chat, then collapse back to the circular rail where the
  // own story is pinned first.
  await page.keyboard.press('Escape');
  await expect(page.locator('.story-carousel')).toHaveAttribute('data-chat-open', 'false');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  const ownCard = page.locator('.story-carousel__slot').first();
  await expect(ownCard).toContainText('your story');
  await expect(ownCard).toContainText(caption);
});

test('a mutual can comment on a story', async ({ page }) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  const text = `e2e comment ${Date.now()}`;
  await page.locator('#morph-reply').fill(text);
  await page.locator('[data-morph-reply] button[type="submit"]').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const active = page.locator('.story-carousel__card[data-active="true"]');
  const row = active.locator('.story-carousel__chat-item').filter({ hasText: text });
  await expect(row).toBeVisible();
  await expect(row.locator('p')).toHaveText(text);
  await expect(row).toHaveAttribute('data-own', 'true');
  await expect(row.locator('.story-carousel__chat-item-head strong')).toHaveText('Alice');
});
