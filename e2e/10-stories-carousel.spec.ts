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

  // The ring wraps for 3+ cards; a two-card rail is linear, stops at its
  // ends, and clones no ghost peeks. Keyboard stepping exercises the same
  // index stepping the rail gestures use.
  const slideCount = await carousel.locator('.story-carousel__card').count();
  const initialIndex = Number(await bobSlot.getAttribute('data-index'));
  if (slideCount === 2) {
    await expect(carousel.locator('.story-carousel__slot--clone')).toHaveCount(0);
  }
  const keyAtIndex = (index: number) =>
    carousel
      .locator(`.story-carousel__slot:not(.story-carousel__slot--clone)[data-index="${index}"]`)
      .getAttribute('data-story-key');
  const activeKey = () =>
    page.evaluate(
      () =>
        document
          .querySelector('.story-carousel__card[data-active="true"]')
          ?.closest('.story-carousel__slot')
          ?.getAttribute('data-story-key') ?? '',
    );
  const initialKey = await bobSlot.getAttribute('data-story-key');
  const nextIndex =
    slideCount === 2
      ? Math.min(initialIndex + 1, slideCount - 1)
      : (initialIndex + 1) % slideCount;
  const nextKey = await keyAtIndex(nextIndex);
  await page.keyboard.press('ArrowRight');
  await expect.poll(activeKey).toBe(nextKey);
  if (nextKey !== initialKey) {
    const escapedNext = (nextKey ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await expect(page).toHaveURL(new RegExp(`story=${encodeURIComponent(escapedNext)}`));
  }
  if (slideCount === 2 && nextIndex === slideCount - 1) {
    await page.keyboard.press('ArrowRight');
    await expect.poll(activeKey).toBe(nextKey);
  }

  // Stepping back returns to the Bob slot and updates the canonical hash.
  await page.keyboard.press('ArrowLeft');
  const backIndex =
    slideCount === 2
      ? Math.max(nextIndex - 1, 0)
      : (nextIndex - 1 + slideCount) % slideCount;
  const backKey = await keyAtIndex(backIndex);
  await expect.poll(activeKey).toBe(backKey);
  expect(backKey).toBe(initialKey);
  await expect
    .poll(() => page.evaluate(() => window.location.hash))
    .toBe(bobHash);
  if (slideCount === 2 && backIndex === 0) {
    await page.keyboard.press('ArrowLeft');
    await expect.poll(activeKey).toBe(initialKey);
  }

  // Close collapses in place and restores /stories.
  await page.waitForTimeout(500);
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
  // The top bar stays visible behind the expanded card; the morph dock is centered and wide.
  await expect(page.locator('.stories-screen > .topbar')).toBeVisible();
  await expect(page.locator('.stories-screen > .topbar')).toHaveCSS('opacity', '1');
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

test('desktop full-width story chat caps at 800px, anchors the sheet bottom and keeps chrome and siblings visible', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const members = fixtureMembers();
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/${BOB_RKEY}`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await openStoryChat(page);
  await page.waitForTimeout(550);

  const measure = () =>
    page.evaluate(() => {
      const rectOf = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      };
      const root = document.querySelector<HTMLElement>('.story-carousel');
      const card = document.querySelector<HTMLElement>(
        '.story-carousel__card[data-active="true"]',
      );
      const chat = card?.querySelector<HTMLElement>('.story-carousel__chat') ?? null;
      const controls = root?.querySelector<HTMLElement>('.story-carousel__controls') ?? null;
      const topbar = document.querySelector<HTMLElement>('.stories-screen > .topbar');
      const siblings = Array.from(
        document.querySelectorAll<HTMLElement>('.story-carousel__card:not([data-active="true"])'),
      )
        .map((node) => {
          const style = getComputedStyle(node);
          const rect = rectOf(node);
          return rect
            ? {
                ...rect,
                opacity: Number(style.opacity),
                visibility: style.visibility,
              }
            : null;
        })
        .filter(
          (entry): entry is NonNullable<typeof entry> =>
            entry !== null &&
            entry.visibility === 'visible' &&
            entry.opacity > 0 &&
            entry.right > 0 &&
            entry.x < window.innerWidth,
        );
      const icons = Array.from(
        card?.querySelectorAll<HTMLElement>('.story-carousel__chat-mode') ?? [],
      ).filter((node) => {
        const style = getComputedStyle(node);
        const r = node.getBoundingClientRect();
        return style.visibility !== 'hidden' && Number(style.opacity) > 0 && r.width > 0;
      });
      return {
        state: root?.dataset.state ?? null,
        chatOpen: root?.dataset.chatOpen ?? null,
        chatFull: root?.dataset.chatFull ?? null,
        card: rectOf(card),
        chat: rectOf(chat),
        controls: rectOf(controls),
        controlsOpacity: controls ? getComputedStyle(controls).opacity : null,
        progressVisible: Boolean(
          root?.querySelector<HTMLElement>('.story-carousel__progress')?.getBoundingClientRect()
            .width,
        ),
        commentsToggleVisible: Boolean(
          root?.querySelector<HTMLElement>('.story-carousel__comments-toggle')
            ?.getBoundingClientRect().width,
        ),
        topbarVisible: topbar
          ? getComputedStyle(topbar).visibility === 'visible' &&
            Number(getComputedStyle(topbar).opacity) === 1
          : false,
        siblings,
        activeIconCount: icons.length,
        chatHasModeButton: Boolean(
          card?.querySelector('.story-carousel__chat .story-carousel__chat-mode'),
        ),
      };
    });

  const expanded = await measure();
  expect(expanded.chatOpen).toBe('true');
  expect(expanded.card).not.toBeNull();
  expect(expanded.chat).not.toBeNull();
  expect(expanded.controls).not.toBeNull();

  // Wheel down over the story photo enters the fourth full-width detent.
  await page.mouse.move(720, 150);
  await page.mouse.wheel(0, 120);
  await expect(carousel).toHaveAttribute('data-chat-full', 'true');
  await page.waitForTimeout(550);
  const full = await measure();
  expect(full.state).toBe('expanded');
  expect(full.chatOpen).toBe('true');
  expect(full.chatFull).toBe('true');
  expect(full.card).not.toBeNull();
  expect(full.chat).not.toBeNull();
  expect(full.controls).not.toBeNull();
  expect(full.topbarVisible).toBe(true);
  expect(full.controlsOpacity).toBe('1');
  expect(full.progressVisible).toBe(true);
  expect(full.commentsToggleVisible).toBe(true);
  expect(full.activeIconCount).toBe(1);
  expect(full.chatHasModeButton).toBe(false);
  if (expanded.card && full.card && expanded.chat && full.chat && expanded.controls && full.controls) {
    expect(Math.round(full.card.w)).toBe(800);
    expect(Math.round(full.card.x + full.card.w / 2)).toBe(720);
    expect(Math.abs(full.card.bottom - expanded.card.bottom)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(full.chat.bottom - expanded.chat.bottom)).toBeLessThanOrEqual(1.5);
    expect(full.chat.y).toBeLessThan(expanded.chat.y - 100);
    expect(Math.abs(full.controls.y - expanded.controls.y)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(full.controls.x - expanded.controls.x)).toBeLessThanOrEqual(1.5);
  }
  expect(full.siblings.length).toBeGreaterThan(0);
  if (full.card) {
    for (const sibling of full.siblings) {
      const pushedAside =
        sibling.x >= full.card.right + 8 || sibling.right <= full.card.x - 8;
      expect(pushedAside).toBe(true);
      // Expanded handoffs use only the photo wipe: sibling cards and ghost
      // peeks stay at full opacity with no brightness fade.
      expect(sibling.opacity).toBe(1);
    }
  }

  // Wheel up over the chat list steps back to expanded chat without closing it.
  if (full.chat) {
    await page.mouse.move(720, full.chat.y + 80);
    await page.mouse.wheel(0, -120);
  }
  await expect(carousel).toHaveAttribute('data-chat-full', 'false');
  await page.waitForTimeout(550);
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  const backToChat = await measure();
  expect(backToChat.chatFull).toBe('false');
  if (expanded.card && backToChat.card && expanded.controls && backToChat.controls) {
    expect(Math.abs(backToChat.card.bottom - expanded.card.bottom)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(backToChat.controls.y - expanded.controls.y)).toBeLessThanOrEqual(1.5);
    expect(backToChat.card.w).toBeLessThanOrEqual(460);
  }

  // Wheel down again at the bottom edge of the chat list opens full chat;
  // keyboard steps and the top chat-room icon keep working there.
  await page
    .locator('.story-carousel__card[data-active="true"] .story-carousel__chat-list')
    .evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
  await page.waitForTimeout(80);
  if (full.chat) {
    await page.mouse.move(720, full.chat.y + 80);
    await page.mouse.wheel(0, 120);
  }
  await expect(carousel).toHaveAttribute('data-chat-full', 'true');
  await page.waitForTimeout(550);
  await page.keyboard.press('ArrowDown');
  await expect(carousel).toHaveAttribute('data-chat-full', 'false');
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(carousel).toHaveAttribute('data-chat-full', 'true');
  const active = page.locator('.story-carousel__card[data-active="true"]');
  const chat = active.locator('.story-carousel__chat');
  const mode = active.locator('.story-carousel__chat-mode');
  await expect(mode).toBeVisible();
  await mode.click();
  await expect(chat).toHaveAttribute('data-chat-mode', 'room');
  await mode.click();
  await expect(chat).toHaveAttribute('data-chat-mode', 'comments');
  await expect(page.locator('.story-carousel__card[data-active="true"] .story-carousel__chat .story-carousel__chat-mode')).toHaveCount(0);

  // Escape steps from full -> chat -> photo-only -> collapsed rail.
  await page.keyboard.press('Escape');
  await expect(carousel).toHaveAttribute('data-chat-full', 'false');
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await page.keyboard.press('Escape');
  await expect(carousel).toHaveAttribute('data-chat-open', 'false');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await page.keyboard.press('Escape');
  await expect(carousel).toHaveAttribute('data-state', 'collapsed');
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
});

test('mobile full-width story chat keeps the bottom anchored through drag and click cycles', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/${BOB_RKEY}`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await openStoryChat(page);
  await page.waitForTimeout(550);

  const measure = () =>
    page.evaluate(() => {
      const rectOf = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      };
      const root = document.querySelector<HTMLElement>('.story-carousel');
      const card = document.querySelector<HTMLElement>(
        '.story-carousel__card[data-active="true"]',
      );
      const chat = card?.querySelector<HTMLElement>('.story-carousel__chat') ?? null;
      const controls = root?.querySelector<HTMLElement>('.story-carousel__controls') ?? null;
      const topbar = document.querySelector<HTMLElement>('.stories-screen > .topbar');
      const icons = Array.from(
        card?.querySelectorAll<HTMLElement>('.story-carousel__chat-mode') ?? [],
      ).filter((node) => {
        const style = getComputedStyle(node);
        const r = node.getBoundingClientRect();
        return style.visibility !== 'hidden' && Number(style.opacity) > 0 && r.width > 0;
      });
      return {
        state: root?.dataset.state ?? null,
        chatOpen: root?.dataset.chatOpen ?? null,
        chatFull: root?.dataset.chatFull ?? null,
        card: rectOf(card),
        chat: rectOf(chat),
        controls: rectOf(controls),
        topbarVisible: topbar
          ? getComputedStyle(topbar).visibility === 'visible' &&
            Number(getComputedStyle(topbar).opacity) === 1
          : false,
        activeIconCount: icons.length,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });

  const expanded = await measure();
  expect(expanded.chatOpen).toBe('true');
  expect(expanded.card).not.toBeNull();
  expect(expanded.chat).not.toBeNull();
  expect(expanded.controls).not.toBeNull();

  // Swipe up from expanded chat to full chat.
  await page.mouse.move(195, 180);
  await page.mouse.down();
  for (let step = 1; step <= 10; step += 1) {
    await page.mouse.move(195, 180 - step * 16);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await expect(carousel).toHaveAttribute('data-chat-full', 'true');
  await page.waitForTimeout(550);
  const full = await measure();
  expect(full.state).toBe('expanded');
  expect(full.chatOpen).toBe('true');
  expect(full.chatFull).toBe('true');
  expect(full.topbarVisible).toBe(true);
  expect(full.activeIconCount).toBe(1);
  expect(full.overflow).toBeLessThanOrEqual(0);
  if (expanded.card && full.card && expanded.chat && full.chat && expanded.controls && full.controls) {
    expect(Math.round(full.card.w)).toBe(390);
    expect(Math.abs(full.card.bottom - expanded.card.bottom)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(full.chat.bottom - expanded.chat.bottom)).toBeLessThanOrEqual(1.5);
    expect(full.card.y).toBeLessThan(expanded.card.y - 100);
    expect(Math.abs(full.controls.y - expanded.controls.y)).toBeLessThanOrEqual(1.5);
  }

  // Swipe down from full chat returns to expanded chat with the same anchor.
  await page.mouse.move(195, 420);
  await page.mouse.down();
  for (let step = 1; step <= 10; step += 1) {
    await page.mouse.move(195, 420 + step * 15);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await expect(carousel).toHaveAttribute('data-chat-full', 'false');
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  await page.waitForTimeout(550);
  const backToChat = await measure();
  if (expanded.card && backToChat.card && expanded.controls && backToChat.controls) {
    expect(Math.abs(backToChat.card.bottom - expanded.card.bottom)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(backToChat.controls.y - expanded.controls.y)).toBeLessThanOrEqual(1.5);
  }

  // Click the photo to enter full chat, then click once more to collapse.
  await page.mouse.click(195, 120);
  await expect(carousel).toHaveAttribute('data-chat-full', 'true');
  await page.waitForTimeout(550);
  const fullAgain = await measure();
  if (expanded.card && fullAgain.card) {
    expect(Math.abs(fullAgain.card.bottom - expanded.card.bottom)).toBeLessThanOrEqual(1.5);
  }
  await page.mouse.click(195, 50);
  await expect(carousel).toHaveAttribute('data-state', 'collapsed');
  await expect(carousel).toHaveAttribute('data-chat-full', 'false');
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
});

test('live collapsed rail scrolls continuously and settles back to even card spacing', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  await page.goto('/stories');
  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'collapsed');
  expect(await page.locator('.story-carousel__card').count()).toBeGreaterThanOrEqual(2);
  await expect(carousel).toHaveAttribute('data-selected-index', '0');

  const metrics = () =>
    page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('.story-carousel');
      const active = root?.querySelector<HTMLElement>(
        '.story-carousel__card[data-current="true"]',
      );
      const cards = Array.from(
        root?.querySelectorAll<HTMLElement>(
          '.story-carousel__slot:not(.story-carousel__slot--clone) .story-carousel__card',
        ) ?? [],
      );
      const rect = (el: Element | null) => {
        const r = el?.getBoundingClientRect();
        return {
          x: r?.x ?? 0,
          y: r?.y ?? 0,
          w: r?.width ?? 0,
          h: r?.height ?? 0,
          right: r?.right ?? 0,
        };
      };
      return {
        index: root?.dataset.selectedIndex ?? null,
        trackTransform: root?.querySelector<HTMLElement>('.story-carousel__track')?.style.transform,
        active: rect(active ?? null),
        cards: cards.map((card) => ({
          ...rect(card),
          inlineTransform: card.style.transform,
        })),
      };
    });

  const drag = async (dx: number) => {
    const box = await page
      .locator('.story-carousel__card[data-current="true"]')
      .boundingBox();
    if (!box) throw new Error('missing current card');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 20; step += 1) {
      await page.mouse.move(x + (dx * step) / 20, y);
      await page.waitForTimeout(10);
    }
    await page.waitForTimeout(120);
    await page.mouse.move(x + dx + Math.sign(dx), y);
    await page.waitForTimeout(30);
    await page.mouse.up();
  };

  // Every real card sits on the continuous ring, so sorting by x shows the
  // same 12px gap between all consecutive cards even with 4+ stories where
  // the far side is more than one step away from the active card.
  const expectEvenCardSpacing = (cards: Array<{ x: number; right: number }>) => {
    const sorted = [...cards].sort((a, b) => a.x - b.x);
    for (let index = 1; index < sorted.length; index += 1) {
      expect(sorted[index].x - sorted[index - 1].right).toBeCloseTo(12, 0);
    }
  };

  // A single long drag crosses the rail continuously to the next card and
  // settles once the spring reaches the notch (poll instead of a fixed wait:
  // the settle frame can land slightly later under CI load).
  await drag(-420);
  await expect(carousel).toHaveAttribute('data-selected-index', '1');
  await expect
    .poll(async () => (await metrics()).trackTransform, { timeout: 5_000 })
    .toBe('translate3d(0px, 0px, 0px)');
  let after = await metrics();
  expect(after.active).not.toBeNull();
  if (after.active) {
    expect(Math.round(after.active.w)).toBe(306);
    expect(Math.round(after.active.x + after.active.w / 2)).toBe(195);
    expect(after.cards.every((card) => card.inlineTransform === '')).toBe(true);
    expectEvenCardSpacing(after.cards);
  }
  expect(after.trackTransform).toBe('translate3d(0px, 0px, 0px)');

  // Dragging back returns to the first card with the same even spacing.
  await drag(420);
  await expect(carousel).toHaveAttribute('data-selected-index', '0');
  await expect
    .poll(async () => (await metrics()).trackTransform, { timeout: 5_000 })
    .toBe('translate3d(0px, 0px, 0px)');
  after = await metrics();
  if (after.active) {
    expect(Math.round(after.active.x + after.active.w / 2)).toBe(195);
    expect(after.cards.every((card) => card.inlineTransform === '')).toBe(true);
    expectEvenCardSpacing(after.cards);
  }

  // Continuous small horizontal wheel deltas move the rail smoothly and snap.
  await page.mouse.move(195, 420);
  for (let tick = 0; tick < 10; tick += 1) {
    await page.mouse.wheel(30, 0);
    await page.waitForTimeout(18);
  }
  await expect(carousel).toHaveAttribute('data-selected-index', '1');
  await expect
    .poll(async () => (await metrics()).trackTransform, { timeout: 5_000 })
    .toBe('translate3d(0px, 0px, 0px)');
  after = await metrics();
  expect(after.trackTransform).toBe('translate3d(0px, 0px, 0px)');
  if (after.active) {
    expect(Math.round(after.active.x + after.active.w / 2)).toBe(195);
    expect(after.cards.every((card) => card.inlineTransform === '')).toBe(true);
  }
});

test('mobile expanded chat horizontal swap stays continuous, keeps chat open and updates live state', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/${BOB_RKEY}`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  const carousel = page.locator('.story-carousel');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await openStoryChat(page);
  await page.waitForTimeout(450);

  const realSlots = carousel.locator(
    '.story-carousel__slot:not(.story-carousel__slot--clone)',
  );
  const slideCount = await realSlots.count();
  const initialIndex = Number(await carousel.getAttribute('data-selected-index'));
  const nextIndex =
    slideCount <= 2
      ? initialIndex < slideCount - 1
        ? initialIndex + 1
        : initialIndex - 1
      : (initialIndex + 1) % slideCount;
  const forwardDx =
    slideCount > 2 || nextIndex > initialIndex ? -230 : 230;
  const keyAt = (index: number) =>
    carousel
      .locator(
        `.story-carousel__slot:not(.story-carousel__slot--clone)[data-index="${index}"]`,
      )
      .getAttribute('data-story-key');
  const initialKey = await keyAt(initialIndex);
  const nextKey = await keyAt(nextIndex);
  expect(initialKey).toBeTruthy();
  expect(nextKey).toBeTruthy();
  expect(nextKey).not.toBe(initialKey);

  const activeKey = () =>
    page.evaluate(
      () =>
        document
          .querySelector('.story-carousel__card[data-active="true"]')
          ?.closest('.story-carousel__slot')
          ?.getAttribute('data-story-key') ?? '',
    );
  await page.evaluate(() => {
    const events: Array<{ type: string; detail: Record<string, unknown> }> = [];
    (window as unknown as { __carouselEvents: typeof events }).__carouselEvents = events;
    for (const name of ['story-carousel:active', 'story-carousel:state-change']) {
      document.addEventListener(name, (event) =>
        events.push({
          type: name,
          detail: (event as CustomEvent<Record<string, unknown>>).detail,
        }),
      );
    }
  });

  const dragTo = async (dx: number) => {
    const box = await carousel
      .locator('.story-carousel__card[data-active="true"]')
      .boundingBox();
    if (!box) throw new Error('missing active expanded card');
    const x = box.x + box.width / 2;
    const y = box.y + 120;
    await page.mouse.move(x, y);
    await page.waitForTimeout(80);
    await page.mouse.down();
    const steps = 12;
    for (let step = 1; step <= steps; step += 1) {
      await page.mouse.move(x + (dx * step) / steps, y);
      await page.waitForTimeout(12);
    }
    await page.mouse.up();
    await page.waitForTimeout(750);
  };

  const slotCenters = () =>
    page.evaluate(
      ({ first, second }) => {
        const read = (index: number) => {
          const card = document.querySelector<HTMLElement>(
            `.story-carousel__slot:not(.story-carousel__slot--clone)[data-index="${index}"] .story-carousel__card`,
          );
          if (!card) return null;
          const rect = card.getBoundingClientRect();
          return rect.left + rect.width / 2;
        };
        return { first: read(first), second: read(second) };
      },
      { first: initialIndex, second: nextIndex },
    );

  // The two swapping cards track the pointer without a midpoint jump, and
  // logical selection/chat state update as soon as the midpoint is crossed.
  const box = await carousel
    .locator('.story-carousel__card[data-active="true"]')
    .boundingBox();
  if (!box) throw new Error('missing expanded card start box');
  const startX = box.x + box.width / 2;
  const startY = box.y + 120;
  await page.mouse.move(startX, startY);
  await page.waitForTimeout(80);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(startX + (forwardDx * 160 * step) / (230 * 8), startY);
    await page.waitForTimeout(12);
  }
  const beforeMidpoint = await slotCenters();
  for (let step = 1; step <= 4; step += 1) {
    await page.mouse.move(
      startX + forwardDx * (160 + (50 * step) / 4) / 230,
      startY,
    );
    await page.waitForTimeout(12);
  }
  const afterMidpoint = await slotCenters();
  if (
    beforeMidpoint.first === null ||
    beforeMidpoint.second === null ||
    afterMidpoint.first === null ||
    afterMidpoint.second === null
  ) {
    throw new Error('missing swapping card centers');
  }
  const expectedDelta = (forwardDx * 50) / 230;
  expect(
    Math.abs(afterMidpoint.first - beforeMidpoint.first - expectedDelta),
  ).toBeLessThan(2);
  expect(
    Math.abs(afterMidpoint.second - beforeMidpoint.second - expectedDelta),
  ).toBeLessThan(2);
  await expect(carousel).toHaveAttribute('data-selected-index', String(nextIndex));
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  await page.mouse.up();
  await page.waitForTimeout(750);
  await expect.poll(activeKey).toBe(nextKey);
  await expect(page).toHaveURL(
    new RegExp(`story=${encodeURIComponent(nextKey ?? '')}`),
  );
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  const nextChat = page.locator(
    '.story-carousel__card[data-active="true"] .story-carousel__chat',
  );
  await expect(nextChat).toBeVisible();
  await expect(nextChat).toHaveAttribute('aria-hidden', 'false');
  await expect(nextChat).toHaveJSProperty('inert', false);
  const events = await page.evaluate(
    () =>
      (window as unknown as {
        __carouselEvents: Array<{ type: string; detail: Record<string, unknown> }>;
      }).__carouselEvents,
  );
  expect(
    events.some(
      (event) =>
        event.type === 'story-carousel:state-change' &&
        event.detail.selectedIndex === nextIndex &&
        event.detail.chatOpen === true &&
        event.detail.slideKey === nextKey,
    ),
  ).toBe(true);
  expect(
    events.some(
      (event) =>
        event.type === 'story-carousel:active' && event.detail.slideKey === nextKey,
    ),
  ).toBe(true);

  // Dragging back returns to the original card and keeps chat open.
  await dragTo(-forwardDx);
  await expect.poll(activeKey).toBe(initialKey);
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  await expect(
    page.locator('.story-carousel__card[data-active="true"] .story-carousel__chat'),
  ).toBeVisible();

  // Crossing the midpoint and dragging back before release settles on the
  // starting card instead of leaking the interim selection.
  const cancelBox = await carousel
    .locator('.story-carousel__card[data-active="true"]')
    .boundingBox();
  if (!cancelBox) throw new Error('missing expanded card for cancel drag');
  const cancelX = cancelBox.x + cancelBox.width / 2;
  const cancelY = cancelBox.y + 120;
  await page.mouse.move(cancelX, cancelY);
  await page.waitForTimeout(80);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(cancelX + (forwardDx * step) / 12, cancelY);
    await page.waitForTimeout(12);
  }
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(cancelX + forwardDx - (forwardDx * step) / 12, cancelY);
    await page.waitForTimeout(12);
  }
  await page.mouse.up();
  await page.waitForTimeout(750);
  await expect.poll(activeKey).toBe(initialKey);
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
});
