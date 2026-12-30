// Mobile software-keyboard viewport behavior across the app: the story reply
// dock pins its pre-keyboard geometry and lifts only the composer, messages
// cards/threads/forms stay usable and bottom-pinned content remains visible.
import { test, expect, type Page } from '@playwright/test';
import { fixtureMembers, signIn } from './helpers';

const MOBILE = { width: 390, height: 844 };
const KEYBOARD = { width: 390, height: 544 };

async function shrinkForKeyboard(page: Page): Promise<void> {
  await page.setViewportSize(KEYBOARD);
}

async function waitForSettled(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.getAnimations().filter((animation) => animation.playState === 'running').length,
      ),
    )
    .toBe(0);
}

test('landing handle stays visible above the keyboard', async ({ page }) => {
  await page.setViewportSize(MOBILE);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'create your space' })).toBeVisible();
  const handle = page.locator('#handle');
  await handle.focus();
  await page.waitForTimeout(50);
  await shrinkForKeyboard(page);
  await expect(page.locator('html')).toHaveAttribute('data-keyboard-open', 'true');
  await expect
    .poll(async () => {
      const box = await handle.boundingBox();
      return box ? box.y + box.height : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(KEYBOARD.height);
  const box = await handle.boundingBox();
  expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
});

test('stories reply pins carousel/dock geometry and lifts the composer above the keyboard', async ({
  page,
}) => {
  await signIn(page, 'alice');
  await page.setViewportSize(MOBILE);
  await page.goto('/stories');
  await page.locator('.story-carousel__open').first().click();
  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await waitForSettled(page);
  const reply = page.locator('#morph-reply');
  await reply.focus();
  await page.waitForTimeout(50);
  const card = page.locator('.story-carousel__card[data-active="true"]');
  const dock = page.locator('.morph-dock');
  const beforeCard = await card.boundingBox();
  const beforeDock = await dock.boundingBox();
  expect(beforeCard).not.toBeNull();
  expect(beforeDock).not.toBeNull();

  await shrinkForKeyboard(page);
  const shell = page.locator('.stories-screen');
  await expect(shell).toHaveAttribute('data-keyboard-open', 'true');
  await expect
    .poll(async () => {
      const box = await reply.boundingBox();
      return box ? box.y + box.height : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(KEYBOARD.height);

  const afterCard = await card.boundingBox();
  const afterDock = await dock.boundingBox();
  expect(afterCard).not.toBeNull();
  expect(afterDock).not.toBeNull();
  if (beforeCard && afterCard) {
    expect(Math.abs(afterCard.width - beforeCard.width)).toBeLessThan(1);
    expect(Math.abs(afterCard.height - beforeCard.height)).toBeLessThan(1);
    expect(Math.abs(afterCard.y - beforeCard.y)).toBeLessThan(1);
  }
  if (beforeDock && afterDock) {
    expect(Math.abs(afterDock.width - beforeDock.width)).toBeLessThan(1);
    expect(afterDock.y + afterDock.height).toBeLessThanOrEqual(KEYBOARD.height);
  }

  await page.setViewportSize(MOBILE);
  await expect(shell).toHaveAttribute('data-keyboard-open', 'false');
  const restored = await card.boundingBox();
  if (beforeCard && restored) {
    expect(Math.abs(restored.width - beforeCard.width)).toBeLessThan(1);
  }
});

test('stories full chat stays pinned to the top when the keyboard opens', async ({ page }) => {
  await signIn(page, 'alice');
  await page.setViewportSize(MOBILE);
  await page.goto('/stories');
  await page.locator('.story-carousel__open').first().click();
  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await waitForSettled(page);
  await page.locator('.story-carousel__comments-toggle').click();
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(carousel).toHaveAttribute('data-chat-full', 'true');
  await waitForSettled(page);
  const reply = page.locator('#morph-reply');
  await reply.focus();
  await page.waitForTimeout(50);
  const card = page.locator('.story-carousel__card[data-active="true"]');
  const beforeCard = await card.boundingBox();
  expect(beforeCard).not.toBeNull();

  await shrinkForKeyboard(page);
  const shell = page.locator('.stories-screen');
  await expect(shell).toHaveAttribute('data-keyboard-open', 'true');
  await expect
    .poll(async () => {
      const box = await reply.boundingBox();
      return box ? box.y + box.height : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(KEYBOARD.height);

  const afterCard = await card.boundingBox();
  expect(afterCard).not.toBeNull();
  if (beforeCard && afterCard) {
    expect(Math.abs(afterCard.width - beforeCard.width)).toBeLessThan(1);
    expect(Math.abs(afterCard.height - beforeCard.height)).toBeLessThan(1);
    expect(Math.abs(afterCard.y - beforeCard.y)).toBeLessThan(1);
  }

  await page.setViewportSize(MOBILE);
  await expect(shell).toHaveAttribute('data-keyboard-open', 'false');
  const restored = await card.boundingBox();
  if (beforeCard && restored) {
    expect(Math.abs(restored.height - beforeCard.height)).toBeLessThan(1);
    expect(Math.abs(restored.y - beforeCard.y)).toBeLessThan(1);
  }
});

test('story composer caption stays visible above the keyboard', async ({ page }) => {
  await signIn(page, 'alice');
  await page.setViewportSize(MOBILE);
  await page.goto('/stories?compose=1');
  const caption = page.locator('#story-caption');
  await expect(caption).toBeVisible();
  await caption.focus();
  await page.waitForTimeout(50);
  await shrinkForKeyboard(page);
  await expect(page.locator('html')).toHaveAttribute('data-keyboard-open', 'true');
  await expect
    .poll(async () => {
      const box = await caption.boundingBox();
      return box ? box.y + box.height : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(KEYBOARD.height);
  const panel = await page.locator('.composer-panel').boundingBox();
  expect(panel?.y ?? -1).toBeGreaterThanOrEqual(0);
});

test('messages expanded chat keeps the composer above the keyboard and the card above the dock', async ({
  page,
}) => {
  await signIn(page, 'alice');
  await page.setViewportSize(MOBILE);
  await page.goto('/messages');
  await expect(page.locator('[data-messages-stage]')).toBeVisible();
  await page.locator('.friend-card__open').first().click();
  await expect(page.locator('.messages-hub')).toHaveAttribute('data-state', 'expanded');
  await waitForSettled(page);
  const input = page.locator('#morph-message');
  await input.focus();
  await page.waitForTimeout(50);
  const dock = page.locator('.morph-dock');
  const beforeDock = await dock.boundingBox();
  expect(beforeDock).not.toBeNull();
  await shrinkForKeyboard(page);
  await expect(page.locator('.messages-screen')).toHaveAttribute('data-keyboard-open', 'true');
  await expect
    .poll(async () => {
      const box = await input.boundingBox();
      return box ? box.y + box.height : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(KEYBOARD.height);
  const afterDock = await dock.boundingBox();
  expect(afterDock).not.toBeNull();
  if (beforeDock && afterDock) {
    expect(Math.abs(afterDock.width - beforeDock.width)).toBeLessThan(1);
    expect(afterDock.y + afterDock.height).toBeLessThanOrEqual(KEYBOARD.height);
  }
  const card = await page.locator('.messages-hub li[data-active="true"] .friend-card').boundingBox();
  expect(card).not.toBeNull();
  if (card && afterDock) {
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.y + card.height).toBeLessThanOrEqual(afterDock.y + 1);
  }
});

test('thread messages stay pinned to the newest message and composer stays visible above the keyboard', async ({
  page,
}) => {
  const bobDid = fixtureMembers().bob.did;
  await signIn(page, 'alice');
  await page.setViewportSize(MOBILE);
  await page.goto(`/messages/${bobDid}`);
  await expect(page.locator('[data-thread-stage="thread"]')).toBeVisible();
  const input = page.locator('#message-text');
  await input.focus();
  await page.waitForTimeout(50);
  await shrinkForKeyboard(page);
  await expect(page.locator('html')).toHaveAttribute('data-keyboard-open', 'true');
  await expect
    .poll(async () => {
      const box = await input.boundingBox();
      return box ? box.y + box.height : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(KEYBOARD.height);
  await expect
    .poll(() =>
      page.locator('.thread-scroll').evaluate(
        (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
      ),
    )
    .toBeLessThanOrEqual(2);
});

test('profile form fields reveal inside the inner page when the keyboard opens', async ({
  page,
}) => {
  await signIn(page, 'alice');
  await page.setViewportSize(MOBILE);
  await page.goto('/profile/home');
  const field = page.locator('#home-description');
  await expect(field).toBeVisible();
  await field.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
  await page.waitForTimeout(50);
  await shrinkForKeyboard(page);
  await expect(page.locator('html')).toHaveAttribute('data-keyboard-open', 'true');
  await expect
    .poll(async () => {
      const box = await field.boundingBox();
      return box ? box.y + box.height : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(KEYBOARD.height);
  const box = await field.boundingBox();
  expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
});
