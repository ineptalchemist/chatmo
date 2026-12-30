// D18 mobile expanded story: photo detent geometry, closed-sheet inert/focus,
// gesture physics, the chat room sheet, comment landing, own-story chat, the
// responsive matrix, mobile comment post landing and the no-JS :target chat.
import { test, expect } from '@playwright/test';
import {
  ORIGIN,
  chooseStoryFile,
  duplicateDomIds,
  expectSheetSettled,
  expectSlideCentered,
  fixtureMembers,
  openStoryChat,
  pointerDrag,
  signIn,
  signOut,
  touchDrag,
} from './helpers';

test('live mobile story expands in place over the persisted top bar and morphs the dock into the reply bar', async ({
  page,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  await page.goto('/stories');
  await page.waitForSelector('.story-carousel[data-state="collapsed"]');

  const carousel = page.locator('.story-carousel');
  const current = carousel.locator('.story-carousel__card[data-current="true"]');
  await expect(current).toBeVisible();
  await current.locator('.story-carousel__open').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(carousel).toHaveAttribute('data-state', 'expanded');

  // The active card grows upward over the persisted top bar without fading it.
  const active = page.locator('.story-carousel__card[data-active="true"]');
  await expect(active).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('.stories-screen > .topbar')).toBeVisible();
  await expect(page.locator('.stories-screen > .topbar')).toHaveCSS('opacity', '1');
  await expect(active.locator('.story-carousel__close')).toBeVisible();
  const geometry = await page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const card = document.querySelector<HTMLElement>('.story-carousel__card[data-active="true"]');
    return {
      card: box('.story-carousel__card[data-active="true"]'),
      morph: box('.morph-dock'),
      replyVisibility: document.querySelector('.morph-dock__reply')
        ? getComputedStyle(document.querySelector('.morph-dock__reply')!).visibility
        : null,
      inlineComposer: document.querySelector('.story-carousel__composer-wrap')
        ? getComputedStyle(document.querySelector('.story-carousel__composer-wrap')!).display
        : null,
      chatVisibility: card?.querySelector('.story-carousel__chat')
        ? getComputedStyle(card.querySelector<HTMLElement>('.story-carousel__chat')!).visibility
        : null,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      docScroll: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    };
  });
  expect(geometry.card).not.toBeNull();
  expect(geometry.morph).not.toBeNull();
  if (geometry.card && geometry.morph) {
    expect(geometry.card.w).toBeGreaterThan(300);
    expect(geometry.card.w).toBeLessThanOrEqual(370);
    expect(geometry.card.x).toBeGreaterThanOrEqual(0);
    expect(geometry.card.right).toBeLessThanOrEqual(390);
    expect(Math.abs(geometry.card.x + geometry.card.w / 2 - 195)).toBeLessThan(2);
    expect(geometry.card.y).toBeGreaterThanOrEqual(0);
    expect(geometry.card.bottom).toBeLessThan(geometry.morph.y);
    expect(geometry.morph.w).toBeCloseTo(geometry.card.w, 0);
    expect(Math.abs(geometry.morph.x + geometry.morph.w / 2 - 195)).toBeLessThan(2);
    expect(geometry.morph.bottom).toBeLessThanOrEqual(844);
  }
  expect(geometry.replyVisibility).toBe('visible');
  expect(geometry.inlineComposer).toBe('none');
  expect(geometry.chatVisibility).toBe('hidden');
  expect(geometry.overflow).toBeLessThanOrEqual(0);
  expect(geometry.docScroll).toBe(geometry.innerHeight);

  // The morph reply input is focused-ready and visible in the shared dock.
  await expect(page.locator('#morph-reply')).toBeVisible();
  // Chat underlay toggles in place via the comments control.
  const toggle = page.locator('.story-carousel__comments-toggle');
  await toggle.click();
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  const chat = active.locator('.story-carousel__chat');
  await expect(chat).toBeVisible();
  await toggle.click();
  await expect(carousel).toHaveAttribute('data-chat-open', 'false');
  await expect(chat).toHaveCSS('visibility', 'hidden');

  // Close collapses in place, reveals the persisted top bar, and restores /stories.
  await active.locator('[data-carousel-close]').click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(carousel).toHaveAttribute('data-state', 'collapsed');
  await expect(page.locator('.stories-screen > .topbar')).toBeVisible();
  await expect(page.locator('.story-carousel__card[data-current="true"]')).toBeVisible();
  expect(await duplicateDomIds(page)).toEqual([]);
});
test('live mobile story chat underlay manages aria/inert, focus and Escape collapse', async ({
  page,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  const carousel = page.locator('.story-carousel');
  const active = page.locator('.story-carousel__card[data-active="true"]');
  const chat = active.locator('.story-carousel__chat');
  const toggle = page.locator('.story-carousel__comments-toggle');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await expect(active).toBeVisible();
  expect(await duplicateDomIds(page)).toEqual([]);

  // Closed chat underlay is inert, hidden from AT, and out of focus order.
  await expect(carousel).toHaveAttribute('data-chat-open', 'false');
  await expect(chat).toHaveAttribute('aria-hidden', 'true');
  await expect(chat).toHaveJSProperty('inert', true);
  await expect(chat).toHaveCSS('visibility', 'hidden');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  // Open chat: accessible, focusable, scrollable and not inert.
  await toggle.click();
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  await expect(chat).toHaveAttribute('aria-hidden', 'false');
  await expect(chat).toHaveJSProperty('inert', false);
  await expect(chat).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const list = chat.locator('.story-carousel__chat-list');
  await expect(list).toHaveAttribute('role', 'log');
  await expect(list).toHaveCSS('overflow-y', 'auto');
  await expect(list).toHaveCSS('overscroll-behavior', 'contain');
  await expect(chat.locator('.story-carousel__chat-empty')).toHaveCount(0);
  await expect(chat).toContainText('That fog looks magical!');

  // Closing chat keeps the story expanded; a second Escape collapses to /stories.
  await page.keyboard.press('Escape');
  await expect(carousel).toHaveAttribute('data-chat-open', 'false');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await expect(chat).toHaveJSProperty('inert', true);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expect(carousel).toHaveAttribute('data-state', 'collapsed');
  await expect(page.locator('.stories-screen > .topbar')).toBeVisible();
});
test('mobile expanded sheet gestures: axis lock, 35% threshold, flick velocity, drag down and touch pull-down', async ({
  page,
}) => {
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const w = window as unknown as { __vibrations: number };
    w.__vibrations = 0;
    try {
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        value: () => {
          w.__vibrations += 1;
          return true;
        },
      });
    } catch {
      /* ignore */
    }
  });
  await page.goto('/dev/stories?screen=mobile-expanded', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  const slide = page.locator('.expanded-slide--selected');
  const inner = slide.locator('.expanded-inner');
  const sheet = slide.locator('.stories-comments');
  const handle = slide.locator('.chat-handle');
  const collapse = slide.locator('.sheet-collapse');
  const photo = '.expanded-slide--selected .story-card--expanded';

  // Axis lock: horizontal movement (|dx| >= |dy|) never raises the sheet.
  await pointerDrag(page, photo, 140, 12, { steps: 6 });
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  expect(await sheet.evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
  expect(await inner.evaluate((el) => el.style.getPropertyValue('--sheet-progress'))).toBe('');
  expect(await inner.getAttribute('data-dragging')).toBeNull();

  // Downward movement from the photo detent is ignored.
  await pointerDrag(page, photo, 0, 160, { steps: 5, delayMs: 80 });
  await expect(inner).toHaveAttribute('data-detent', 'photo');

  // Slow upward drag below 35% of the sheet height snaps back.
  await pointerDrag(page, photo, 0, -120, { steps: 5, delayMs: 120 });
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  expect(await inner.evaluate((el) => el.style.getPropertyValue('--sheet-progress'))).toBe('');

  // A quick flick (> 0.45px/ms) commits even under 35% of the sheet height.
  await pointerDrag(page, photo, 0, -60, { steps: 4, delayMs: 0 });
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(sheet).toBeVisible();
  // Drags do not move focus into the sheet.
  expect(
    await page.evaluate(() => document.activeElement?.closest('.stories-comments') === null),
  ).toBe(true);
  await expect(collapse).not.toBeFocused();
  expect(await slide.locator('.chat-handle').getAttribute('aria-hidden')).toBe('true');

  // While open: horizontal drag on the photo peek does not switch stories or
  // collapse; the track/card locks to pan-y.
  await expect(slide.locator('.story-card--expanded')).toHaveCSS('touch-action', 'pan-y');
  await expect(page.locator('.expanded-track')).toHaveCSS('touch-action', 'pan-y');
  const activeKey = await slide.getAttribute('data-story-key');
  await pointerDrag(page, photo, 150, 0, { steps: 5 });
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(slide).toHaveAttribute('data-story-key', activeKey ?? '');

  // Slow downward drag under 35% on the sheet header snaps back open.
  await pointerDrag(page, '.expanded-slide--selected .sheet-head', 0, 150, { steps: 5, delayMs: 120 });
  await expect(inner).toHaveAttribute('data-detent', 'comments');

  // Slow downward drag past 35% commits collapse to the photo detent.
  await pointerDrag(page, '.expanded-slide--selected .sheet-head', 0, 260, { steps: 5, delayMs: 120 });
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(sheet).toHaveJSProperty('inert', true);

  // Opening from the handle then pulling down on the message list at
  // scrollTop 0 collapses back to the photo detent (touch path).
  await handle.click();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await slide.locator('.chat-scroll').evaluate((el) => {
    el.scrollTop = 0;
  });
  await touchDrag(page, '.expanded-slide--selected .chat-scroll', 0, 260);
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(sheet).toHaveJSProperty('inert', true);

  // Middle drag reports progress/dragging state while the finger is down.
  await page.evaluate(async () => {
    const target = document.querySelector<HTMLElement>('.expanded-slide--selected .story-card--expanded');
    const inner = document.querySelector<HTMLElement>('.expanded-slide--selected .expanded-inner');
    if (!target || !inner) throw new Error('missing target');
    const rect = target.getBoundingClientRect();
    const startX = rect.left + rect.width / 2;
    const startY = rect.top + rect.height / 2;
    const make = (type: string, y: number) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 11,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: 1,
        clientX: startX,
        clientY: y,
      });
    target.dispatchEvent(make('pointerdown', startY));
    for (let i = 1; i <= 5; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 120));
      window.dispatchEvent(make('pointermove', startY - (120 * i) / 5));
    }
  });
  const dragging = await inner.evaluate((el) => ({
    dragging: el.dataset.dragging,
    progress: Number.parseFloat(el.style.getPropertyValue('--sheet-progress')),
    visibility: getComputedStyle(el.querySelector<HTMLElement>('.stories-comments')!).visibility,
  }));
  expect(dragging.dragging).toBe('true');
  expect(dragging.progress).toBeGreaterThan(0.1);
  expect(dragging.progress).toBeLessThan(0.35);
  expect(dragging.visibility).toBe('visible');
  // Release below threshold snaps back (slow release: velocity stays below
  // the 0.45px/ms flick floor).
  await page.waitForTimeout(120);
  await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>('.expanded-slide--selected .story-card--expanded');
    if (!target) throw new Error('missing target');
    const rect = target.getBoundingClientRect();
    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        pointerId: 11,
        pointerType: 'mouse',
        button: 0,
        buttons: 0,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2 - 120,
      }),
    );
  });
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  expect(await page.evaluate(() => (window as unknown as { __vibrations: number }).__vibrations)).toBe(0);

  // Regression #122: a new tap begun immediately after a collapsing drag
  // (same task, inside the drag's click-suppression window) opens the sheet;
  // the suppression only covers the drag's own trailing synthetic click.
  await slide.locator('.comment-input').focus();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await page.evaluate(() => {
    const slide = document.querySelector<HTMLElement>('.expanded-slide--selected');
    const inner = slide?.querySelector<HTMLElement>('.expanded-inner');
    const head = slide?.querySelector<HTMLElement>('.sheet-head');
    const handle = slide?.querySelector<HTMLElement>('.chat-handle');
    if (!slide || !inner || !head || !handle) throw new Error('missing sheet parts');
    const pointer = (type: string, id: number, x: number, y: number) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: id,
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: x,
        clientY: y,
      });
    const headRect = head.getBoundingClientRect();
    const startX = headRect.left + headRect.width / 2;
    const startY = headRect.top + headRect.height / 2;
    head.dispatchEvent(pointer('pointerdown', 21, startX, startY));
    for (let i = 1; i <= 5; i += 1) {
      window.dispatchEvent(pointer('pointermove', 21, startX, startY + (260 * i) / 5));
    }
    window.dispatchEvent(pointer('pointerup', 21, startX, startY + 260));
    if (inner.dataset.detent !== 'photo') throw new Error('drag did not collapse the sheet');
    // A fresh pointer gesture on the handle, still inside the suppression
    // window, followed by its click. No timers have run since the drag ended.
    const handleRect = handle.getBoundingClientRect();
    const tapX = handleRect.left + handleRect.width / 2;
    const tapY = handleRect.top + handleRect.height / 2;
    handle.dispatchEvent(pointer('pointerdown', 22, tapX, tapY));
    handle.dispatchEvent(pointer('pointerup', 22, tapX, tapY));
    handle.click();
  });
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(sheet).toHaveJSProperty('inert', false);

  // Reduced motion snaps without the sheet transition.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dev/stories?screen=mobile-expanded', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const reducedSlide = page.locator('.expanded-slide--selected');
  await reducedSlide.locator('.chat-handle').click();
  await expect(reducedSlide.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  const reducedStyle = await reducedSlide
    .locator('.stories-comments')
    .evaluate((el) => {
      const cs = getComputedStyle(el);
      const durationsMs = cs.transitionDuration.split(',').map((value) => {
        const text = value.trim();
        if (text.endsWith('ms')) return Number.parseFloat(text);
        if (text.endsWith('s')) return Number.parseFloat(text) * 1000;
        return Number.POSITIVE_INFINITY;
      });
      return {
        property: cs.transitionProperty.split(',').map((value) => value.trim()),
        durationsMs,
      };
    });
  expect(reducedStyle.property.every((value) => value === 'none')).toBe(true);
  expect(reducedStyle.durationsMs.every((value) => value <= 0.02)).toBe(true);
  await page.emulateMedia({ reducedMotion: null });
  // Confirm the snap landed on the sheet geometry (no intermediate transform).
  const reducedBox = await reducedSlide.locator('.stories-comments').boundingBox();
  expect(reducedBox).not.toBeNull();
  if (reducedBox) {
    near(reducedBox.y, 236.33, 'reduced-motion sheet y', 1);
    near(reducedBox.height, 607.67, 'reduced-motion sheet h', 1);
  }
});

test('mobile expanded chat room groups same-author messages and scrolls inside the sheet', async ({
  page,
}) => {
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/stories?screen=mobile-expanded-chat', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  const slide = page.locator('.expanded-slide--selected');
  const sheet = slide.locator('.stories-comments');
  const chatScroll = slide.locator('.chat-scroll');
  const bar = slide.locator('.comment-bar');

  await expect(slide.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  const sheetBox = await sheet.boundingBox();
  const scrollBox = await chatScroll.boundingBox();
  const barBox = await bar.boundingBox();
  expect(sheetBox).not.toBeNull();
  expect(scrollBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (sheetBox && scrollBox && barBox) {
    near(sheetBox.x, 0, 'sheet x', 0.5);
    near(sheetBox.y, 236.33, 'sheet y', 1);
    near(sheetBox.width, 390, 'sheet w', 0.5);
    near(sheetBox.height, 607.67, 'sheet h', 1);
    near(scrollBox.y, 302.33, 'chat-scroll y', 1);
    near(scrollBox.height, 541.67, 'chat-scroll h', 1);
    near(barBox.x, 20, 'bar x', 0.5);
    near(barBox.y, 750, 'bar y', 0.5);
    near(barBox.width, 350, 'bar w', 0.5);
    near(barBox.height, 64, 'bar h', 0.5);
  }

  // Header + count.
  await expect(sheet.locator('.sheet-title')).toContainText('story chat');
  await expect(sheet.locator('.sheet-title')).toHaveCSS('text-transform', 'uppercase');
  await expect(sheet.locator('.sheet-title svg')).toHaveCount(1);
  await expect(sheet.locator('.sheet-count')).toHaveText('8 messages');
  await expect(sheet.locator('.chat-scroll')).toHaveAttribute('tabindex', '0');
  await expect(sheet.locator('.chat-scroll')).toHaveAttribute('aria-label', 'Messages');
  await expect(sheet.locator('.comments-list')).toHaveAttribute('role', 'log');
  await expect(sheet.locator('.comments-list')).toHaveAttribute('aria-relevant', 'additions');

  // 8 messages: noor x2 and maya x2 group into continuation bubbles; there are
  // 6 group-start rows (avatar/name/time) and 2 compact continuation rows.
  const rows = await sheet.locator('.comment-row').evaluateAll((els) =>
    els.map((el) => ({
      cls: el.className,
      hasMeta: !!el.querySelector('.comment-meta'),
      hasAvatar: !!el.querySelector('.comment-avatar'),
      hasSpacer: !!el.querySelector('.comment-avatar-spacer'),
      name: el.querySelector('.comment-name')?.textContent ?? null,
      time: el.querySelector('.comment-time')?.textContent ?? null,
      datetime: el.querySelector('.comment-time')?.getAttribute('datetime') ?? null,
      text: el.querySelector('.comment-text')?.textContent ?? '',
    })),
  );
  expect(rows).toHaveLength(8);
  expect(rows.filter((row) => row.cls.includes('chat-message--group-start'))).toHaveLength(6);
  expect(rows.filter((row) => row.cls.includes('chat-message--cont'))).toHaveLength(2);
  expect(rows.map((row) => row.name).filter(Boolean)).toEqual([
    'noor',
    'jules',
    'maya',
    'ines',
    'theo',
    'omar',
  ]);
  expect(rows.map((row) => row.time).filter(Boolean)).toEqual(['16m', '9m', '8m', '4m', '2m', '1m']);
  for (const row of rows) {
    if (row.cls.includes('chat-message--cont')) {
      expect(row.hasMeta).toBe(false);
      expect(row.hasAvatar).toBe(false);
      expect(row.hasSpacer).toBe(true);
    } else {
      expect(row.hasMeta).toBe(true);
      expect(row.hasAvatar).toBe(true);
      expect(row.datetime).toBeTruthy();
    }
  }
  // The long ines comment wraps inside its bubble (`overflow-wrap: anywhere`).
  const wrap = await sheet.locator('.comment-text').evaluateAll((els) =>
    els.map((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth })),
  );
  for (const item of wrap) {
    expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth + 1);
  }

  // Only .chat-scroll scrolls inside the sheet; its bottom padding clears the
  // floating bar and scrolling the messages does not move the bar.
  const scrollState = await chatScroll.evaluate((el) => ({
    overflowY: getComputedStyle(el).overflowY,
    overscroll: getComputedStyle(el).overscrollBehavior,
    touchAction: getComputedStyle(el).touchAction,
    paddingBottom: getComputedStyle(el).paddingBottom,
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
  }));
  expect(scrollState.overflowY).toBe('auto');
  expect(scrollState.overscroll).toBe('contain');
  expect(scrollState.touchAction).toBe('pan-y');
  expect(scrollState.paddingBottom).toBe('106px');
  expect(scrollState.scrollHeight).toBeGreaterThan(scrollState.clientHeight);
  await chatScroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect.poll(() => chatScroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const lastBubbleBox = await sheet.locator('.comment-row').last().boundingBox();
  const barAfter = await bar.boundingBox();
  expect(lastBubbleBox).not.toBeNull();
  expect(barAfter).not.toBeNull();
  if (lastBubbleBox && barAfter) {
    near(lastBubbleBox.y + lastBubbleBox.height, 738, 'last bubble clears floating bar by 12px', 2);
    expect(lastBubbleBox.y + lastBubbleBox.height).toBeLessThan(barAfter.y);
    near(barAfter.y, 750, 'floating bar stays put while messages scroll', 0.5);
  }
  // Photo peek still shows the floating close; handle hidden/inert.
  await expect(slide.locator('.photo-close')).toBeVisible();
  await expect(slide.locator('.chat-handle')).toHaveCSS('opacity', '0');

  // Empty room (second slide, 0 messages): same sheet, empty copy, active
  // composer, handle copy `start the chat`.
  await page.goto('/dev/stories?screen=mobile-expanded-empty-chat', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const emptySlide = page.locator('.expanded-slide--selected');
  await expect(emptySlide).toHaveAttribute('data-story-key', /theo/);
  await expect(emptySlide.locator('.sheet-count')).toHaveText('0 messages');
  await expect(emptySlide.locator('.chat-handle__count')).toHaveText('start the chat');
  await expect(emptySlide.locator('.chat-handle')).toHaveAttribute('aria-label', 'Open story chat');
  await expect(emptySlide.locator('.chat-empty-title')).toHaveText('no messages yet');
  await expect(emptySlide.locator('.chat-empty-body')).toHaveText(
    'start the chat — say something nice.',
  );
  await expect(emptySlide.locator('.comments-list')).toHaveCount(0);
  await expect(emptySlide.locator('.chat-empty svg')).toHaveCount(1);
  await expect(emptySlide.locator('.comment-input')).toBeVisible();
  await expect(emptySlide.locator('.comment-input')).toHaveAttribute('placeholder', 'write a message…');
});

test('mobile expanded comment landing opens the chat sheet scrolled to the newest message', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/stories?screen=mobile-expanded', { waitUntil: 'networkidle' });
  const chatId = await page
    .locator('.expanded-slide--selected .stories-comments')
    .getAttribute('id');
  expect(chatId).toBeTruthy();
  await page.goto('about:blank');
  await page.goto(`/dev/stories?screen=mobile-expanded#${chatId ?? ''}`, {
    waitUntil: 'networkidle',
  });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  const slide = page.locator('.expanded-slide--selected');
  const inner = slide.locator('.expanded-inner');
  const chatScroll = slide.locator('.chat-scroll');
  const bar = slide.locator('.comment-bar');
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expectSheetSettled(slide);
  await expect.poll(() => chatScroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(slide.locator('.sheet-count')).toHaveText('8 messages');
  const state = await chatScroll.evaluate((el) => ({
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  const lastBubble = await slide.locator('.comment-row').last().boundingBox();
  const barBox = await bar.boundingBox();
  expect(lastBubble).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (lastBubble && barBox) {
    expect(lastBubble.y + lastBubble.height).toBeLessThan(barBox.y);
    expect(lastBubble.y + lastBubble.height).toBeGreaterThan(barBox.y - 40);
  }
  expect(state.scrollTop).toBeGreaterThan(0);
  await expectSlideCentered(page, slide);
});

test('live own story uses the same chat room, wraps long captions and lands comments', async ({
  page,
}) => {
  await signIn(page, 'dave');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/stories');
  const caption = `long caption ${Date.now()} ${'golden hour above the violet ridge '.repeat(7)}`
    .slice(0, 180)
    .trim();
  await chooseStoryFile(page, '#story-image-camera');
  await expect(page.locator('.story-composer .composer-preview img')).toBeVisible();
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  const carousel = page.locator('.story-carousel');
  const active = page.locator('.story-carousel__card[data-active="true"]');
  const chat = active.locator('.story-carousel__chat');
  await expect(carousel).toHaveAttribute('data-state', 'expanded');
  await expect(active).toBeVisible();
  await expect(active).toContainText('your story');
  await expect(active).toContainText(caption);
  await expect(active.locator('.story-carousel__author-name')).toHaveText('your story');

  // Long captions wrap inside the expanded card instead of overflowing.
  const captionBox = active.locator('.story-carousel__caption');
  const captionState = await captionBox.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    height: el.getBoundingClientRect().height,
    lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
  }));
  expect(captionState.scrollWidth).toBeLessThanOrEqual(captionState.clientWidth + 1);
  expect(captionState.height).toBeGreaterThan(captionState.lineHeight * 1.5);

  // Empty own chat starts closed; focusing/sending opens it.
  await expect(carousel).toHaveAttribute('data-chat-open', 'false');
  await expect(chat).toHaveJSProperty('inert', true);
  const input = page.locator('#morph-reply');
  await expect(input).toBeVisible();

  const longComment = `long own comment ${Date.now()} ${'still thinking about that light '.repeat(4)}`
    .slice(0, 280)
    .trim();
  let release!: () => void;
  const responseGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const isStoryPost = (url: URL) => url.origin === ORIGIN && url.pathname === '/stories';
  await page.route(isStoryPost, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await responseGate;
    return route.continue();
  });
  const responsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/stories' && response.request().method() === 'POST',
  );
  const urlBefore = page.url();
  await page.evaluate(() => {
    (window as typeof window & { __d44CommentMarker?: string }).__d44CommentMarker = 'kept';
  });
  await input.fill(longComment);
  await page.locator('[data-morph-reply] button[type="submit"]').click();

  // Optimistic pending row opens the underlay and marks itself busy.
  const pending = active.locator('.story-carousel__chat-item--pending');
  await expect(pending).toBeVisible();
  await expect(pending).toHaveAttribute('aria-busy', 'true');
  await expect(carousel).toHaveAttribute('data-chat-open', 'true');
  await expect(chat).toBeVisible();
  await expect(chat.locator('.story-carousel__chat-empty')).toHaveCount(0);
  await expect(page.locator('.story-carousel__comments-toggle')).toHaveText('1 comment');

  release();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as {
    replayed: boolean;
    item: { rkey: string; text: string };
    nextSubmissionId: string;
  };
  expect(payload.replayed).toBe(false);
  expect(payload.item.text).toBe(longComment);
  await expect(pending).toHaveCount(0);
  await expect(active.locator(`[data-comment-rkey="${payload.item.rkey}"]`)).toHaveCount(1);
  await expect(input).toHaveValue('');
  await expect(page.locator('.story-carousel__comments-toggle')).toHaveText('1 comment');
  expect(
    await page.evaluate(
      () => (window as typeof window & { __d44CommentMarker?: string }).__d44CommentMarker,
    ),
  ).toBe('kept');
  expect(page.url()).toBe(urlBefore);
  await page.unroute(isStoryPost);

  // Reload keeps the canonical deep link and the own comment in the chat.
  await page.reload();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const reloaded = page.locator('.story-carousel__card[data-active="true"]');
  await expect(reloaded).toBeVisible();
  await openStoryChat(page);
  await expect(
    reloaded.locator('.story-carousel__chat-item').filter({ hasText: longComment }),
  ).toBeVisible();
  await expect(
    reloaded.locator('.story-carousel__chat-item').filter({ hasText: longComment }),
  ).toHaveAttribute('data-own', 'true');
  await signOut(page);
});
test('live expanded StoryCarousel stays inside the locked shell across viewport sizes', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const members = fixtureMembers();
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  const viewports = [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 360, height: 640 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 412, height: 732 },
    { width: 390, height: 500 },
  ];
  for (const vp of viewports) {
    const label = `${vp.width}x${vp.height}`;
    await page.setViewportSize(vp);
    await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
    await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
    const carousel = page.locator('.story-carousel');
    await expect(carousel).toHaveAttribute('data-state', 'expanded');
    const active = page.locator('.story-carousel__card[data-active="true"]');
    await expect(active).toBeVisible();
    const state = await page.evaluate(() => {
      const box = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      };
      return {
        card: box('.story-carousel__card[data-active="true"]'),
        morph: box('.morph-dock'),
        shell: box('.app-shell'),
        topbarVisibility: getComputedStyle(document.querySelector('.topbar')!).visibility,
        topbarOpacity: getComputedStyle(document.querySelector('.topbar')!).opacity,
        docScroll: document.documentElement.scrollHeight,
        bodyScroll: document.body.scrollHeight,
        innerHeight: window.innerHeight,
        docWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
        bodyOverflow: getComputedStyle(document.body).overflow,
      };
    });
    expect(state.docScroll, `${label}: doc scrollHeight`).toBe(state.innerHeight);
    expect(state.bodyScroll, `${label}: body scrollHeight`).toBe(state.innerHeight);
    expect(state.docWidth, `${label}: no horizontal overflow`).toBeLessThanOrEqual(
      state.innerWidth,
    );
    expect(state.rootOverscroll, `${label}: root overscroll`).toBe('none');
    expect(state.bodyOverflow, `${label}: body overflow`).toBe('hidden');
    expect(state.topbarVisibility, `${label}: topbar visible`).toBe('visible');
    expect(state.topbarOpacity, `${label}: topbar opacity`).toBe('1');
    expect(state.card, `${label}: active card`).not.toBeNull();
    expect(state.morph, `${label}: morph dock`).not.toBeNull();
    if (state.card && state.morph) {
      expect(state.card.w, `${label}: card width positive`).toBeGreaterThan(40);
      expect(state.card.x, `${label}: card inside left`).toBeGreaterThanOrEqual(-0.5);
      expect(state.card.right, `${label}: card inside right`).toBeLessThanOrEqual(
        vp.width + 0.5,
      );
      expect(
        Math.abs(state.card.x + state.card.w / 2 - vp.width / 2),
        `${label}: card centered`,
      ).toBeLessThan(2);
      expect(state.card.y, `${label}: card top inset`).toBeGreaterThanOrEqual(-0.5);
      expect(state.card.bottom, `${label}: card above dock`).toBeLessThanOrEqual(
        state.morph.y + 1,
      );
      expect(state.morph.x, `${label}: dock inside left`).toBeGreaterThanOrEqual(-0.5);
      expect(state.morph.right, `${label}: dock inside right`).toBeLessThanOrEqual(
        vp.width + 0.5,
      );
      expect(state.morph.bottom, `${label}: dock inside shell`).toBeLessThanOrEqual(
        vp.height + 0.5,
      );
    }
    if (vp.width === 390 && vp.height === 844) {
      const toggle = page.locator('.story-carousel__comments-toggle');
      await toggle.click();
      const chat = active.locator('.story-carousel__chat');
      await expect(chat).toBeVisible();
      const chatState = await chat.evaluate((el) => ({
        overflow: getComputedStyle(el.querySelector<HTMLElement>('.story-carousel__chat-list')!).overflowY,
        docWidth: document.documentElement.scrollWidth,
      }));
      expect(chatState.overflow).toBe('auto');
      expect(chatState.docWidth).toBeLessThanOrEqual(390);
    }
  }
});
test('D44 live comment errors, offline and timeout roll back pending bubbles and preserve retry state', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const active = page.locator('.story-carousel__card[data-active="true"]');
  const slot = active.locator('xpath=ancestor::li[1]');
  await expect(slot).toHaveAttribute('data-comments-loaded', 'true');
  await openStoryChat(page);
  const input = page.locator('#morph-reply');
  const form = page.locator('[data-morph-reply]');
  const alert = active.locator('[data-carousel-chat-alert]');
  const isStoryPost = (url: URL) => url.origin === ORIGIN && url.pathname === '/stories';
  const baselineCount = await active.locator('.story-carousel__chat-item').count();
  const baselineLabel = (await page.locator('.story-carousel__comments-toggle').textContent()) ?? '';
  const capturedBodies: URLSearchParams[] = [];

  for (const failure of [
    {
      label: 'server error',
      message: "Couldn't add your comment. Try again.",
      handler: async (route: import('@playwright/test').Route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'InternalError', message: 'request failed' }),
        }),
    },
    {
      label: 'offline',
      message: "Couldn't add your comment. Try again.",
      handler: async (route: import('@playwright/test').Route) => route.abort('failed'),
    },
  ]) {
    const draft = `d44 live comment ${failure.label} ${Date.now()}`;
    await page.unroute(isStoryPost);
    await page.route(isStoryPost, async (route, request) => {
      if (request.postData()) capturedBodies.push(new URLSearchParams(request.postData() ?? ''));
      return failure.handler(route);
    });
    await input.fill(draft);
    await form.locator('button[type="submit"]').click();
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(failure.message);
    await expect(input).toHaveValue(draft);
    await expect(active.locator('.story-carousel__chat-item')).toHaveCount(baselineCount);
    await expect(
      active.locator('.story-carousel__chat-item').filter({ hasText: draft }),
    ).toHaveCount(0);
    await expect(page.locator('.story-carousel__comments-toggle')).toHaveText(baselineLabel);
    await expect(alert).toBeVisible();
  }
  // A retry of the same draft reuses the failed submission id.
  const firstId = capturedBodies[0]?.get('submissionId');
  expect(firstId).toBeTruthy();
  await page.unroute(isStoryPost);
  await page.route(isStoryPost, async (route, request) => {
    if (request.postData()) capturedBodies.push(new URLSearchParams(request.postData() ?? ''));
    return route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'InternalError', message: 'request failed' }),
    });
  });
  const retryDraft = `d44 live retry ${Date.now()}`;
  await input.fill(retryDraft);
  await form.locator('button[type="submit"]').click();
  await expect(alert).toHaveText("Couldn't add your comment. Try again.");
  const retryFirst = capturedBodies[capturedBodies.length - 1]?.get('submissionId');
  await expect(alert).toBeVisible();
  await form.locator('button[type="submit"]').click();
  await expect(alert).toHaveText("Couldn't add your comment. Try again.");
  const retrySecond = capturedBodies[capturedBodies.length - 1]?.get('submissionId');
  expect(retrySecond).toBe(retryFirst);
  await page.unroute(isStoryPost);

  // Timeout keeps the draft and rolls the optimistic row back with fixed copy.
  let timedOutRequest = false;
  await page.route(isStoryPost, async () => {
    timedOutRequest = true;
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  });
  const timeoutDraft = `d44 live timeout ${Date.now()}`;
  await input.fill(timeoutDraft);
  await form.locator('button[type="submit"]').click();
  await expect(alert).toHaveText("Couldn't add your comment. Try again.", { timeout: 20_000 });
  expect(timedOutRequest).toBe(true);
  await expect(input).toHaveValue(timeoutDraft);
  await expect(active.locator('.story-carousel__chat-item')).toHaveCount(baselineCount);
  await expect(
    active.locator('.story-carousel__chat-item').filter({ hasText: timeoutDraft }),
  ).toHaveCount(0);
  await page.unroute(isStoryPost);
});
test('live comment post landing opens the chat underlay at the newest message', async ({
  page,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const active = page.locator('.story-carousel__card[data-active="true"]');
  const composer = page.locator('.story-carousel__chat-composer');
  const storyUri = await composer.locator('input[name="storyUri"]').inputValue();
  const storyCid = await composer.locator('input[name="storyCid"]').inputValue();
  expect(storyUri).toBe(
    `at:space/${members.bob.did}/space.chatmo.community/self/${members.bob.did}/space.chatmo.story/3n4tvsdxz2222`,
  );
  expect(storyCid).toBeTruthy();

  // Server redirect target: canonical route + chat-anchor fragment.
  const rawText = `redirect landing ${Date.now()}`;
  const post = await page.request.post(`${ORIGIN}/stories`, {
    form: { intent: 'comment', storyUri, storyCid, text: rawText },
    maxRedirects: 0,
  });
  expect(post.status()).toBe(302);
  const location = post.headers()['location'] ?? '';
  expect(location).toContain(`/stories?story=${encodeURIComponent(bobKey)}&carousel=1#story-chat-`);
  await page.goto('about:blank');
  await page.goto(new URL(location, ORIGIN).toString());
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-chat-/);

  const landedCarousel = page.locator('.story-carousel');
  await expect(landedCarousel).toHaveAttribute('data-chat-open', 'true');
  const landed = page.locator('.story-carousel__card[data-active="true"]');
  const chat = landed.locator('.story-carousel__chat');
  await expect(chat).toBeVisible();
  const landedRow = chat.locator('.story-carousel__chat-item').filter({ hasText: rawText });
  await expect(landedRow).toBeVisible();
  const scrollState = await chat.locator('.story-carousel__chat-list').evaluate((el) => ({
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  if (scrollState.scrollHeight > scrollState.clientHeight + 1) {
    expect(scrollState.scrollTop).toBeGreaterThan(0);
  }

  // UI reply opens/preserves the underlay and shows the canonical row.
  const uiText = `mobile post landing ${Date.now()}`;
  await page.locator('#morph-reply').fill(uiText);
  await page.locator('[data-morph-reply] button[type="submit"]').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-/);
  const uiRow = chat.locator('.story-carousel__chat-item').filter({ hasText: uiText });
  await expect(uiRow).toBeVisible();
  await expect(uiRow).toHaveAttribute('data-own', 'true');
});
test('no-JS live story chat fallback opens via :target and posts an inline comment', async ({
  page,
  browser,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const state = await page.context().storageState();
  const noJsContext = await browser.newContext({
    javaScriptEnabled: false,
    ignoreHTTPSErrors: true,
    storageState: state,
    baseURL: ORIGIN,
    viewport: { width: 390, height: 844 },
  });
  try {
    const noJs = await noJsContext.newPage();
    const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
    await noJs.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
    await expect(noJs).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
    const active = noJs.locator('.story-carousel__card[data-active="true"]');
    await expect(active).toBeVisible();
    const chat = active.locator('.story-carousel__chat');
    const chatId = await chat.getAttribute('id');
    expect(chatId).toMatch(/^story-chat-/);
    const slideId = await active
      .locator('xpath=ancestor::li[1]')
      .getAttribute('id');
    expect(slideId).toMatch(/^story-slide-/);
    expect(await active.locator('[data-carousel-close]').getAttribute('href')).toBe('/stories');

    // Closed chat is visibility:hidden without a JS inert attribute; the
    // inline composer is the no-JS form (the morph dock is hidden).
    expect(await chat.evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
    expect(await chat.getAttribute('inert')).toBeNull();
    const inlineComposer = noJs.locator('.story-carousel__chat-composer');
    await expect(inlineComposer).toBeVisible();
    await expect(noJs.locator('.morph-dock')).toBeHidden();

    // #story-chat-<slug> opens the underlay via :target with the inline form.
    await noJs.goto(`/stories?story=${encodeURIComponent(bobKey)}&carousel=1#${chatId ?? ''}`);
    const targeted = noJs.locator('.story-carousel__card[data-active="true"]');
    await expect(targeted.locator('.story-carousel__chat')).toBeVisible();
    await expect(noJs.locator('.story-carousel__chat-composer')).toBeVisible();
    await expect(
      noJs.locator('.story-carousel__chat-composer input[name="storyUri"]'),
    ).toHaveValue(
      `at:space/${members.bob.did}/space.chatmo.community/self/${members.bob.did}/space.chatmo.story/3n4tvsdxz2222`,
    );

    // Native form POST records the comment and redirects to the chat anchor.
    const text = `no-js comment ${Date.now()}`;
    const nativePost = noJs.waitForResponse(
      (response) =>
        response.url().startsWith(`${ORIGIN}/stories`) && response.request().method() === 'POST',
    );
    await noJs.locator('.story-carousel__chat-composer input[name="text"]').fill(text);
    await noJs.locator('.story-carousel__chat-send').click();
    expect((await nativePost).status()).toBe(302);
    await expect.poll(() => new URL(noJs.url()).hash).toMatch(/^#story-chat-/);
    await expect(
      noJs
        .locator('.story-carousel__card[data-active="true"] .story-carousel__chat-item')
        .filter({ hasText: text }),
    ).toBeVisible();
  } finally {
    await noJsContext.close();
  }
});