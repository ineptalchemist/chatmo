// D46 live expanded StoryCarousel: deep links, linear two-card vs circular
// 3+ navigation, lazy comments, in-place collapse and desktop expanded chat.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  duplicateDomIds,
  expectDocumentLocked,
  fixtureMembers,
  openStoryChat,
  signIn,
} from './helpers';

const BOB_RKEY = '3n4tvsdxz2222';
const CAROL_RKEY = '3n4tzyhj4c222';

test('deep links open the selected story; two cards stop at the ends while 3+ wrap; close returns to the rail URL', async ({
  page,
}) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/${BOB_RKEY}`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  const active = page.locator('.story-carousel__card[data-active="true"]');
  await expect(active).toContainText('Bob');
  expect(await duplicateDomIds(page)).toEqual([]);

  // The target slot is active and its canonical slide anchor is in the URL.
  const bobSlot = page.locator(`.story-carousel__slot[data-story-key="${bobKey}"]`);
  await expect(bobSlot.locator('.story-carousel__card')).toHaveAttribute('data-active', 'true');
  const bobHash = await page.evaluate(() => window.location.hash);
  expect(bobHash).toMatch(/^#story-slide-/);

  // With 3+ cards the ring wraps and both arrows stay enabled; a two-card
  // rail is linear, so end arrows disable and no ghost peeks are cloned.
  const slideCount = await carousel.locator('.story-carousel__card').count();
  const initialIndex = Number(await bobSlot.getAttribute('data-index'));
  const prev = carousel.locator('.story-carousel__arrow--previous');
  const next = carousel.locator('.story-carousel__arrow--next');
  if (slideCount === 2) {
    await expect(carousel.locator('.story-carousel__slot--clone')).toHaveCount(0);
    expect(await prev.isDisabled()).toBe(initialIndex === 0);
    expect(await next.isDisabled()).toBe(initialIndex === slideCount - 1);
  } else {
    await expect(prev).toBeEnabled();
    await expect(next).toBeEnabled();
  }
  const initialKey = await bobSlot.getAttribute('data-story-key');
  await next.click();
  await expect
    .poll(() =>
      page.locator('.story-carousel__slot').evaluateAll((slots) =>
        slots.find((slot) => slot.querySelector('.story-carousel__card[data-active="true"]'))?.getAttribute('data-story-key') ?? '',
      ),
    )
    .not.toBe(initialKey);
  const nextKey = await page.evaluate(
    () =>
      document
        .querySelector('.story-carousel__card[data-active="true"]')
        ?.closest('.story-carousel__slot')
        ?.getAttribute('data-story-key') ?? '',
  );
  expect(nextKey).not.toBe(initialKey);
  await expect(page).toHaveURL(new RegExp(`story=${encodeURIComponent(nextKey).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  if (slideCount === 2) {
    await expect(next).toBeDisabled();
    await expect(prev).toBeEnabled();
  }

  // Previous returns to the Bob slot and updates the canonical hash.
  await prev.click();
  await expect
    .poll(() =>
      page.locator('.story-carousel__card[data-active="true"]').evaluate(
        (card) => card.closest('.story-carousel__slot')?.getAttribute('data-story-key') ?? '',
      ),
    )
    .toBe(initialKey);
  await expect
    .poll(() => page.evaluate(() => window.location.hash))
    .toBe(bobHash);
  if (slideCount === 2) {
    await expect(prev).toBeDisabled();
    await expect(next).toBeEnabled();
  }

  // Close collapses in place and restores /stories.
  await active.locator('[data-carousel-close]').click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(carousel).toHaveAttribute('data-state', 'collapsed');
  await expect(page.locator('.story-carousel__card[data-current="true"]')).toBeVisible();
  await expectDocumentLocked(page, 'collapsed after close');
});

test('expanding from the rail loads comments lazily and selection loads the next slide', async ({
  page,
}) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  const carolKey = `${members.carol.did}/${CAROL_RKEY}`;
  const bobKey = `${members.bob.did}/${BOB_RKEY}`;

  await page.goto(`/stories?story=${encodeURIComponent(carolKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await expect(page.locator('.story-carousel__card[data-active="true"]')).toContainText('Carol');

  // Bob's seeded story starts unloaded (SSR only loads the selected slide).
  const bobSlot = page.locator(`.story-carousel__slot[data-story-key="${bobKey}"]`);
  await expect(bobSlot).toHaveAttribute('data-comments-loaded', 'false');
  const bobIndex = await bobSlot.getAttribute('data-index');
  expect(bobIndex).toBeTruthy();

  // Select Bob via the progress pip; comments fetch and render into his chat.
  await page.locator(`.story-carousel__pip[data-carousel-index="${bobIndex}"]`).click();
  await expect(page.locator('.story-carousel__card[data-active="true"]')).toContainText('Bob');
  await expect(bobSlot).toHaveAttribute('data-comments-loaded', 'true');
  await openStoryChat(page);
  const chat = page.locator('.story-carousel__card[data-active="true"] .story-carousel__chat');
  await expect(chat).toBeVisible();
  await expect(chat).toContainText('That fog looks magical!');
  await expect(chat.locator('.story-carousel__chat-empty')).toHaveCount(0);
  const list = chat.locator('.story-carousel__chat-list');
  await expect(list).toHaveAttribute('role', 'log');
  await expect(list).toHaveAttribute('aria-relevant', 'additions');

  // Chat mode toggles between comments list and room bubble layout.
  const mode = page.locator(
    '.story-carousel__card[data-active="true"] .story-carousel__chat-mode',
  );
  await expect(mode).toBeVisible();
  await mode.click();
  await expect(chat).toHaveAttribute('data-chat-mode', 'room');
  await expect(mode).toHaveAttribute('aria-pressed', 'true');
  const own = chat.locator('.story-carousel__chat-item[data-own="true"]').first();
  await expect(own).toBeVisible();
  await expect(own).toHaveCSS('flex-direction', 'row-reverse');
  await mode.click();
  await expect(chat).toHaveAttribute('data-chat-mode', 'comments');
  await expect(mode).toHaveAttribute('aria-pressed', 'false');
});

test('desktop expanded StoryCarousel keeps card, underlay chat and morph composer anchored', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const members = fixtureMembers();
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/${BOB_RKEY}`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  const active = page.locator('.story-carousel__card[data-active="true"]');
  await expect(active).toBeVisible();
  const cardBox = await active.boundingBox();
  expect(cardBox).not.toBeNull();
  if (cardBox) {
    expect(Math.abs(cardBox.x + cardBox.width / 2 - 720)).toBeLessThan(2);
    expect(cardBox.y).toBeGreaterThanOrEqual(0);
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(900);
    expect(Math.round(cardBox.width)).toBeLessThanOrEqual(460);
  }
  // Top bar is hidden while expanded; the morph dock is centered and wide.
  await expect(page.locator('.stories-screen > .topbar')).toBeHidden();
  const morph = page.locator('.morph-dock');
  await expect(morph).toBeVisible();
  const morphBox = await morph.boundingBox();
  expect(morphBox).not.toBeNull();
  if (morphBox) {
    expect(Math.abs(morphBox.x + morphBox.width / 2 - 720)).toBeLessThan(2);
    expect(morphBox.width).toBeGreaterThan(248);
    expect(morphBox.y + morphBox.height).toBeLessThanOrEqual(900);
  }
  await expect(page.locator('#morph-reply')).toBeVisible();

  await openStoryChat(page);
  const chat = active.locator('.story-carousel__chat');
  await expect(chat).toBeVisible();
  await expect(chat).toContainText('That fog looks magical!');
  const chatBox = await chat.boundingBox();
  expect(chatBox).not.toBeNull();
  if (chatBox && cardBox) {
    expect(chatBox.x).toBeGreaterThanOrEqual(cardBox.x - 0.5);
    expect(chatBox.y).toBeGreaterThan(cardBox.y);
    expect(chatBox.y + chatBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 0.5);
  }
  const scroll = chat.locator('.story-carousel__chat-list');
  await expect(scroll).toHaveCSS('overflow-y', 'auto');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  expect(await duplicateDomIds(page)).toEqual([]);
});
