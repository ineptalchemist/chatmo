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
  pointerDrag,
  signIn,
  signOut,
  touchDrag,
} from './helpers';

test('mobile expanded D18 photo detent hides the top bar and floats close, pill, handle and bar', async ({
  page,
}) => {
  const members = fixtureMembers();
  const near = (actual: number, expected: number, label: string, tolerance = 1) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  await expect(slide.locator('.story-card--expanded')).toBeVisible();
  await expectSlideCentered(page, slide);

  // The top bar chrome is hidden on mobile expanded (over the hidden bar) and
  // its links are out of the layout/focus order.
  await expect(page.locator('.stories-screen--expanded .topbar')).toBeHidden();
  const topbarState = await page.locator('.topbar').first().evaluate((el) => ({
    display: getComputedStyle(el).display,
    rects: el.getClientRects().length,
  }));
  expect(topbarState.display).toBe('none');
  expect(topbarState.rects).toBe(0);

  const geometry = await page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const selected = document.querySelector<HTMLElement>('.expanded-slide--selected');
    const inner = selected?.querySelector<HTMLElement>('.expanded-inner');
    const sheet = selected?.querySelector<HTMLElement>('.stories-comments');
    const card = selected?.querySelector<HTMLElement>('.story-card--expanded');
    const img = selected?.querySelector<HTMLImageElement>('img.story-image');
    const pill = selected?.querySelector<HTMLElement>('.time-pill');
    const handle = selected?.querySelector<HTMLElement>('.chat-handle');
    return {
      card: box('.expanded-slide--selected .story-card--expanded'),
      close: box('.expanded-slide--selected .photo-close'),
      pill: box('.expanded-slide--selected .time-pill'),
      author: box('.expanded-slide--selected .author-row'),
      handle: box('.expanded-slide--selected .chat-handle'),
      bar: box('.expanded-slide--selected .comment-bar'),
      sheet: box('.expanded-slide--selected .stories-comments'),
      detent: inner?.dataset.detent,
      sheetVisibility: sheet ? getComputedStyle(sheet).visibility : null,
      sheetInert: sheet ? (sheet as HTMLElement).inert : null,
      sheetTransform: sheet ? getComputedStyle(sheet).transform : null,
      sheetHref: handle?.getAttribute('href'),
      sheetControls: handle?.getAttribute('aria-controls'),
      sheetAria: handle?.getAttribute('aria-label'),
      sheetExpanded: handle?.getAttribute('aria-expanded'),
      handleText: handle?.textContent?.replace(/\s+/g, ' ').trim(),
      pillText: pill?.textContent?.trim(),
      pillUrgent: pill?.dataset.urgent,
      pillRight: pill ? pill.getBoundingClientRect().right : null,
      cardTouch: card ? getComputedStyle(card).touchAction : null,
      trackTouch: (() => {
        const track = document.querySelector<HTMLElement>('.expanded-track');
        return track ? getComputedStyle(track).touchAction : null;
      })(),
      imgDraggable: img?.getAttribute('draggable'),
      closeHref: selected?.querySelector<HTMLAnchorElement>('.photo-close')?.getAttribute('href'),
      closeLabel: selected?.querySelector<HTMLElement>('.photo-close')?.getAttribute('aria-label'),
      sheetId: sheet?.id,
      cardId: card?.id,
      slideId: selected?.id,
      docScroll: document.documentElement.scrollHeight,
      bodyScroll: document.body.scrollHeight,
      innerHeight: window.innerHeight,
      docWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
      bodyOverflow: getComputedStyle(document.body).overflow,
      commentsSelect: sheet ? getComputedStyle(sheet).userSelect : null,
      commentTextSelect: selected
        ? getComputedStyle(selected.querySelector<HTMLElement>('.comment-text')!).userSelect
        : null,
      captionSelect: selected
        ? getComputedStyle(selected.querySelector<HTMLElement>('.author-row .caption')!).userSelect
        : null,
      inputFont: selected
        ? getComputedStyle(selected.querySelector<HTMLInputElement>('.comment-input')!).fontSize
        : null,
      inputLabel: selected
        ? selected.querySelector<HTMLElement>('label[for]')?.textContent
        : null,
    };
  });

  // Approved 390x844 geometry: near-full-height photo 374x828 at (8,8), 44px
  // floating close at (332,14), top-left compact pill, handle/bar stack.
  expect(geometry.card).not.toBeNull();
  expect(geometry.close).not.toBeNull();
  expect(geometry.pill).not.toBeNull();
  expect(geometry.author).not.toBeNull();
  expect(geometry.handle).not.toBeNull();
  expect(geometry.bar).not.toBeNull();
  if (geometry.card && geometry.close && geometry.pill && geometry.author && geometry.handle && geometry.bar) {
    near(geometry.card.x, 8, 'photo x', 0.5);
    near(geometry.card.y, 8, 'photo y', 0.5);
    near(geometry.card.w, 374, 'photo w', 0.5);
    near(geometry.card.h, 828, 'photo h', 0.5);
    near(geometry.close.x, 332, 'close hit x', 0.5);
    near(geometry.close.y, 14, 'close hit y', 0.5);
    near(geometry.close.w, 44, 'close hit w', 0.5);
    near(geometry.close.h, 44, 'close hit h', 0.5);
    near(geometry.pill.x, 21, 'pill x', 0.7);
    near(geometry.pill.y, 21, 'pill y', 0.7);
    near(geometry.pill.h, 24, 'pill h', 0.6);
    expect(geometry.pill.right, 'pill never overlaps close').toBeLessThan(geometry.close.x - 8);
    near(geometry.handle.h, 44, 'handle h', 0.5);
    near(geometry.handle.x + geometry.handle.w / 2, 195, 'handle centered', 1);
    near(geometry.handle.y + geometry.handle.h, 738, 'handle above bar gap 12');
    near(geometry.bar.x, 20, 'bar x', 0.5);
    near(geometry.bar.y, 750, 'bar y', 0.5);
    near(geometry.bar.w, 350, 'bar w', 0.5);
    near(geometry.bar.h, 64, 'bar h', 0.5);
    expect(geometry.author.bottom, 'author bottom 681').toBeLessThanOrEqual(681.5);
    expect(geometry.author.bottom, 'author clear of handle').toBeLessThan(geometry.handle.y - 8);
    expect(geometry.author.x, 'author inside photo').toBeGreaterThanOrEqual(geometry.card.x);
    expect(geometry.author.right, 'author inside photo').toBeLessThanOrEqual(geometry.card.right + 0.5);
  }
  expect(geometry.detent).toBe('photo');
  expect(geometry.sheetVisibility).toBe('hidden');
  expect(geometry.sheetInert).toBe(true);
  expect(geometry.sheetTransform).toContain('607');
  expect(geometry.sheetHref).toMatch(/^#story-chat-/);
  expect(geometry.sheetControls).toBe(geometry.sheetId);
  expect(geometry.sheetAria).toMatch(/^Open story chat \(\d+ messages?\)$/);
  expect(geometry.sheetExpanded).toBe('false');
  expect(geometry.handleText).toMatch(/^\d+ messages?$/);
  expect(geometry.pillText).toMatch(/^(\d+h|<1h|expired)$/);
  expect(geometry.pillText).not.toContain('left');
  expect(geometry.pillUrgent).toBe('false');
  expect(geometry.cardTouch).toBe('pan-x');
  expect(geometry.trackTouch).toBe('auto');
  expect(geometry.imgDraggable).toBe('false');
  expect(geometry.closeHref).toBe('/stories');
  expect(geometry.closeLabel).toBe('Close story');
  expect(geometry.sheetId).toMatch(/^story-chat-/);
  expect(geometry.cardId).toMatch(/^story-photo-/);
  expect(geometry.slideId).toMatch(/^story-slide-/);
  expect(geometry.docScroll).toBe(geometry.innerHeight);
  expect(geometry.bodyScroll).toBe(geometry.innerHeight);
  expect(geometry.docWidth).toBeLessThanOrEqual(geometry.innerWidth);
  expect(geometry.rootOverscroll).toBe('none');
  expect(geometry.bodyOverflow).toBe('hidden');
  expect(geometry.commentsSelect).toBe('text');
  expect(geometry.commentTextSelect).toBe('text');
  expect(geometry.captionSelect).toBe('text');
  expect(geometry.inputFont).toBe('16px');
  expect(geometry.inputLabel).toBe('Write a message');
  expect(await duplicateDomIds(page)).toEqual([]);

  // Floating close returns to the rail.
  await slide.locator('.photo-close').click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
});

test('mobile expanded chat sheet is inert when closed, skips tab order and manages focus/aria', async ({
  page,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  const inner = slide.locator('.expanded-inner');
  const handle = slide.locator('.chat-handle');
  const collapse = slide.locator('.sheet-collapse');
  const sheet = slide.locator('.stories-comments');
  const input = slide.locator('#comment-text');

  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(handle).toHaveAttribute('aria-expanded', 'false');
  await expect(handle).not.toHaveAttribute('aria-hidden');
  await expect(sheet).toHaveJSProperty('inert', true);
  expect(await sheet.evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
  expect(await handle.getAttribute('href')).toMatch(/^#story-chat-/);
  expect(await collapse.getAttribute('href')).toMatch(/^#story-photo-/);

  // Programmatic focus cannot enter the closed sheet.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.expanded-slide--selected .sheet-collapse')?.focus();
  });
  expect(
    await page.evaluate(() => !!document.activeElement?.closest('.stories-comments')),
  ).toBe(false);

  // Handle -> Tab skips the closed sheet and lands on the floating comment
  // input (whose focus raises the chat sheet without moving focus).
  await handle.focus();
  await expect(handle).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(input).toBeFocused();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(sheet).toHaveJSProperty('inert', false);
  await expect(sheet).toBeVisible();

  // Escape collapses and returns focus to the handle; aria state restored.
  await page.keyboard.press('Escape');
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(handle).toBeFocused();
  await expect(handle).toHaveAttribute('aria-expanded', 'false');
  await expect(handle).not.toHaveAttribute('aria-hidden');
  await expect(handle).not.toHaveAttribute('tabindex');
  await expect(sheet).toHaveJSProperty('inert', true);

  // Opening from the handle focuses the collapse control; the handle is
  // aria-hidden/tabindex -1 and the sheet is inert-free.
  await handle.click();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(collapse).toBeFocused();
  await expect(handle).toHaveAttribute('aria-expanded', 'true');
  await expect(handle).toHaveAttribute('aria-hidden', 'true');
  await expect(handle).toHaveAttribute('tabindex', '-1');
  await expect(sheet).toHaveJSProperty('inert', false);
  await expect
    .poll(async () =>
      Number.parseFloat(await handle.evaluate((el) => getComputedStyle(el).opacity)),
    )
    .toBe(0);
  expect(
    await handle.evaluate((el) => ({
      opacity: getComputedStyle(el).opacity,
      pointerEvents: getComputedStyle(el).pointerEvents,
    })),
  ).toEqual({ opacity: '0', pointerEvents: 'none' });

  // Collapse button collapses and returns focus to the restored handle.
  await collapse.click();
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(handle).toBeFocused();
  await expect(handle).not.toHaveAttribute('aria-hidden');
  await expect(handle).not.toHaveAttribute('tabindex');
  await expect(sheet).toHaveJSProperty('inert', true);

  // Focusing the composer raises the sheet and keeps focus in the input.
  await input.focus();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(input).toBeFocused();
  await expect(sheet).toHaveJSProperty('inert', false);

  // While the sheet is open: no horizontal story paging, no tap-switch on the
  // photo peek, and slide-scoped ArrowRight/ArrowLeft are ignored.
  const beforeKey = await slide.getAttribute('data-story-key');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect(slide).toHaveAttribute('data-story-key', beforeKey ?? '');
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await slide.locator('.story-card--expanded').click({ position: { x: 120, y: 120 } });
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(slide).toHaveAttribute('data-story-key', beforeKey ?? '');
  await expect(page.locator('.expanded-slide--selected')).toHaveCount(1);
  expect(await duplicateDomIds(page)).toEqual([]);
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

test('mobile expanded own story uses the same chat room, wraps long captions and lands comments open', async ({
  page,
}) => {
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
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

  const slide = page.locator('.expanded-slide--selected');
  const inner = slide.locator('.expanded-inner');
  const card = slide.locator('.story-card--expanded');
  const bar = slide.locator('.comment-bar');
  await expect(card).toBeVisible();
  await expect(slide.locator('.comment-note')).toHaveCount(0);
  await expect(slide.locator('#comment-text')).toBeVisible();
  await expect(slide.locator('.chat-handle__count')).toHaveText('start the chat');
  await expect(slide.locator('.chat-handle')).toHaveAttribute('aria-label', 'Open story chat');
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(slide.locator('.stories-comments')).toHaveJSProperty('inert', true);

  const cardBox = await card.boundingBox();
  const barBox = await bar.boundingBox();
  expect(cardBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (cardBox && barBox) {
    near(cardBox.x, 8, 'own photo x', 0.5);
    near(cardBox.y, 8, 'own photo y', 0.5);
    near(cardBox.width, 374, 'own photo w', 0.5);
    near(cardBox.height, 828, 'own photo h', 0.5);
    near(barBox.x, 20, 'own bar x', 0.5);
    near(barBox.y, 750, 'own bar y', 0.5);
    near(barBox.width, 350, 'own bar w', 0.5);
    near(barBox.height, 64, 'own bar h', 0.5);
  }
  const ownCaption = slide.locator('.story-card--expanded .caption');
  await expect(ownCaption).toContainText(caption);
  const captionState = await ownCaption.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    height: el.getBoundingClientRect().height,
    lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
  }));
  expect(captionState.scrollWidth).toBeLessThanOrEqual(captionState.clientWidth + 1);
  expect(captionState.height).toBeGreaterThan(captionState.lineHeight * 1.5);

  // Empty room: handle copy and the same empty-state copy for own stories.
  await slide.locator('#comment-text').focus();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(slide.locator('#comment-text')).toBeFocused();
  await expect(slide.locator('.sheet-count')).toHaveText('0 messages');
  await expect(slide.locator('.chat-empty-title')).toHaveText('no messages yet');
  await expect(slide.locator('.chat-empty-body')).toHaveText(
    'start the chat — say something nice.',
  );

  // Own story comments are enabled (#90): posting a long own comment lands
  // with the chat open, the bubble wrapped, and the newest message visible.
  const longComment = `long own comment ${Date.now()} ${'still thinking about that light '.repeat(4)}`
    .slice(0, 280)
    .trim();
  const form = slide.locator('.comment-bar');
  const initialSubmissionId = await form.locator('input[name="submissionId"]').inputValue();
  const urlBefore = page.url();
  await page.evaluate(() => {
    (window as typeof window & { __d44CommentMarker?: string }).__d44CommentMarker = 'kept';
  });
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
    (response) => new URL(response.url()).pathname === '/stories' && response.request().method() === 'POST',
  );
  await slide.locator('#comment-text').fill(longComment);
  await slide.locator('.comment-send').click();
  const pending = slide.locator(`[data-pending-submission-id="${initialSubmissionId}"]`);
  await expect(pending).toBeVisible();
  await expect(pending).toHaveAttribute('aria-busy', 'true');
  await expect(slide.locator('.chat-empty')).toHaveCount(0);
  await expect(slide.locator('.comments-list')).toHaveCount(1);
  await expect(slide.locator('.sheet-count')).toHaveText('1 message');
  await expect(slide.locator('.chat-handle__count')).toHaveText('1 message');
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
  await expect(slide.locator(`[data-comment-rkey="${payload.item.rkey}"]`)).toHaveCount(1);
  await expect(form.locator('input[name="submissionId"]')).toHaveValue(payload.nextSubmissionId);
  expect(payload.nextSubmissionId).not.toBe(initialSubmissionId);
  expect(
    await page.evaluate(() => (window as typeof window & { __d44CommentMarker?: string }).__d44CommentMarker),
  ).toBe('kept');
  expect(page.url()).toBe(urlBefore);
  await page.unroute(isStoryPost);

  const landed = page.locator('.expanded-slide--selected');
  await expect(landed.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  await expectSheetSettled(landed);
  await expect(landed.locator('.sheet-count')).toHaveText('1 message');
  const bubble = landed.locator('.chat-bubble').filter({ hasText: longComment });
  await expect(bubble).toBeVisible();
  await expect
    .poll(async () => {
      const box = await bubble.boundingBox();
      const bar = await landed.locator('.comment-bar').boundingBox();
      if (!box || !bar) return Number.POSITIVE_INFINITY;
      return box.y + box.height - bar.y;
    })
    .toBeLessThan(0);
  const bubbleState = await bubble.evaluate((el) => {
    const text = el.querySelector<HTMLElement>('.comment-text');
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      height: text?.getBoundingClientRect().height ?? 0,
      lineHeight: text ? Number.parseFloat(getComputedStyle(text).lineHeight) : 0,
      bg: getComputedStyle(el).backgroundColor,
      border: getComputedStyle(el).borderTopColor,
    };
  });
  expect(bubbleState.scrollWidth).toBeLessThanOrEqual(bubbleState.clientWidth + 1);
  expect(bubbleState.height).toBeGreaterThan(bubbleState.lineHeight * 1.5);
  const bubbleBox = await bubble.boundingBox();
  const landedBarBox = await landed.locator('.comment-bar').boundingBox();
  expect(bubbleBox).not.toBeNull();
  expect(landedBarBox).not.toBeNull();
  if (bubbleBox && landedBarBox) {
    expect(bubbleBox.y + bubbleBox.height).toBeLessThan(landedBarBox.y);
  }
  await page.reload();
  const canonicalLanding = page.locator('.expanded-slide--selected');
  await expect(canonicalLanding.locator('.chat-bubble .comment-name')).toHaveText('Dave');
  await expectSlideCentered(page, canonicalLanding);
  // Sign dave out (revoking his OAuth session) before the later flows.
  await signOut(page);
});

test('mobile expanded D18 geometry stays fluid across the responsive matrix', async ({ page }) => {
  test.setTimeout(240_000);
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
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
    const slide = page.locator('.expanded-slide--selected');
    await expect(slide.locator('.story-card--expanded')).toBeVisible();
    const state = await page.evaluate(() => {
      const box = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      };
      const selected = document.querySelector<HTMLElement>('.expanded-slide--selected');
      const sheet = selected?.querySelector<HTMLElement>('.stories-comments');
      const inner = selected?.querySelector<HTMLElement>('.expanded-inner');
      return {
        card: box('.expanded-slide--selected .story-card--expanded'),
        close: box('.expanded-slide--selected .photo-close'),
        pill: box('.expanded-slide--selected .time-pill'),
        author: box('.expanded-slide--selected .author-row'),
        handle: box('.expanded-slide--selected .chat-handle'),
        bar: box('.expanded-slide--selected .comment-bar'),
        sheet: box('.expanded-slide--selected .stories-comments'),
        topbar: document.querySelector<HTMLElement>('.topbar')
          ? getComputedStyle(document.querySelector<HTMLElement>('.topbar')!).display
          : null,
        detent: inner?.dataset.detent,
        visibility: sheet ? getComputedStyle(sheet).visibility : null,
        inert: sheet ? (sheet as HTMLElement).inert : null,
        cardTouch: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.story-card--expanded')!).touchAction
          : null,
        trackTouch: document.querySelector<HTMLElement>('.expanded-track')
          ? getComputedStyle(document.querySelector<HTMLElement>('.expanded-track')!).touchAction
          : null,
        docScroll: document.documentElement.scrollHeight,
        bodyScroll: document.body.scrollHeight,
        innerHeight: window.innerHeight,
        docWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
        bodyOverscroll: getComputedStyle(document.body).overscrollBehavior,
        bodyOverflow: getComputedStyle(document.body).overflow,
        shellHeight: document.querySelector<HTMLElement>('.app-shell')?.getBoundingClientRect().height,
        shellOverflowY: document.querySelector<HTMLElement>('.app-shell')
          ? getComputedStyle(document.querySelector<HTMLElement>('.app-shell')!).overflowY
          : null,
        pillText: selected?.querySelector<HTMLElement>('.time-pill')?.textContent?.trim(),
      };
    });
    expect(state.docScroll, `${label}: doc scrollHeight`).toBe(state.innerHeight);
    expect(state.bodyScroll, `${label}: body scrollHeight`).toBe(state.innerHeight);
    expect(state.docWidth, `${label}: no horizontal overflow`).toBeLessThanOrEqual(state.innerWidth);
    expect(state.rootOverscroll, `${label}: root overscroll`).toBe('none');
    expect(state.bodyOverscroll, `${label}: body overscroll`).toBe('none');
    expect(state.bodyOverflow, `${label}: body overflow`).toBe('hidden');
    expect(state.shellOverflowY, `${label}: shell overflow`).toBe('hidden');
    near(state.shellHeight ?? 0, vp.height, `${label}: shell height`, 1);
    expect(state.topbar, `${label}: topbar hidden`).toBe('none');
    expect(state.pillText, `${label}: compact pill`).toMatch(/^(\d+h|<1h|expired)$/);
    expect(state.pillText).not.toContain('left');

    const sheetH = vp.height * 0.72;
    const barW = Math.min(350, vp.width - 40);
    const barX = (vp.width - barW) / 2;
    expect(state.card, `${label}: photo box`).not.toBeNull();
    expect(state.close, `${label}: close box`).not.toBeNull();
    expect(state.pill, `${label}: pill box`).not.toBeNull();
    expect(state.author, `${label}: author box`).not.toBeNull();
    expect(state.handle, `${label}: handle box`).not.toBeNull();
    expect(state.bar, `${label}: bar box`).not.toBeNull();
    if (
      state.card &&
      state.close &&
      state.pill &&
      state.author &&
      state.handle &&
      state.bar &&
      state.sheet
    ) {
      near(state.card.x, 8, `${label}: photo x`, 0.5);
      near(state.card.y, 8, `${label}: photo y`, 0.5);
      near(state.card.w, vp.width - 16, `${label}: photo w`, 0.5);
      near(state.card.h, vp.height - 16, `${label}: photo h`, 0.5);
      near(state.close.x, vp.width - 58, `${label}: close x`, 0.5);
      near(state.close.y, 14, `${label}: close y`, 0.5);
      near(state.close.w, 44, `${label}: close w`, 0.5);
      near(state.close.h, 44, `${label}: close h`, 0.5);
      near(state.pill.x, 21, `${label}: pill x`, 0.7);
      near(state.pill.y, 21, `${label}: pill y`, 0.7);
      expect(state.pill.right, `${label}: pill clear of close`).toBeLessThan(state.close.x - 8);
      near(state.handle.h, 44, `${label}: handle h`, 0.5);
      near(state.handle.x + state.handle.w / 2, vp.width / 2, `${label}: handle centered`, 1.5);
      near(state.handle.y, vp.height - 150, `${label}: handle y`, 1);
      near(state.bar.x, barX, `${label}: bar x`, 0.7);
      near(state.bar.y, vp.height - 94, `${label}: bar y`, 0.7);
      near(state.bar.w, barW, `${label}: bar w`, 0.7);
      near(state.bar.h, 64, `${label}: bar h`, 0.5);
      expect(state.author.bottom, `${label}: author sits above handle`).toBeLessThan(
        state.handle.y - 8,
      );
      expect(state.author.x, `${label}: author inside photo`).toBeGreaterThanOrEqual(state.card.x);
      expect(state.author.right, `${label}: author inside photo`).toBeLessThanOrEqual(
        state.card.right + 0.5,
      );
      near(state.sheet.x, 0, `${label}: closed sheet x`, 0.5);
      near(state.sheet.y, vp.height, `${label}: closed sheet below viewport`, 1);
      near(state.sheet.h, sheetH, `${label}: closed sheet h`, 1);
    }
    expect(state.detent, `${label}: photo detent`).toBe('photo');
    expect(state.visibility, `${label}: closed sheet hidden`).toBe('hidden');
    expect(state.inert, `${label}: closed sheet inert`).toBe(true);
    expect(state.cardTouch, `${label}: photo touch-action pan-x`).toBe('pan-x');
    expect(state.trackTouch, `${label}: track available at photo detent`).toBe('auto');

    // Open the 72% chat sheet: 28% photo peek, comments scroll inside, bar
    // stays floating above both sheet and keyboard-short shell.
    await slide.locator('.chat-handle').click();
    await page.waitForTimeout(350);
    const open = await page.evaluate(() => {
      const box = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      };
      const selected = document.querySelector<HTMLElement>('.expanded-slide--selected');
      const sheet = selected?.querySelector<HTMLElement>('.stories-comments');
      const inner = selected?.querySelector<HTMLElement>('.expanded-inner');
      return {
        sheet: box('.expanded-slide--selected .stories-comments'),
        chatScroll: box('.expanded-slide--selected .chat-scroll'),
        bar: box('.expanded-slide--selected .comment-bar'),
        close: box('.expanded-slide--selected .photo-close'),
        detent: inner?.dataset.detent,
        visibility: sheet ? getComputedStyle(sheet).visibility : null,
        inert: sheet ? (sheet as HTMLElement).inert : null,
        handleOpacity: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.chat-handle')!).opacity
          : null,
        cardTouch: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.story-card--expanded')!).touchAction
          : null,
        trackTouch: document.querySelector<HTMLElement>('.expanded-track')
          ? getComputedStyle(document.querySelector<HTMLElement>('.expanded-track')!).touchAction
          : null,
        chatOverflowY: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.chat-scroll')!).overflowY
          : null,
        chatPaddingBottom: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.chat-scroll')!).paddingBottom
          : null,
        docWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        docScroll: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
      };
    });
    expect(open.detent, `${label}: comments detent`).toBe('comments');
    expect(open.visibility, `${label}: open sheet visible`).toBe('visible');
    expect(open.inert, `${label}: open sheet not inert`).toBe(false);
    expect(open.handleOpacity, `${label}: handle hidden at comments detent`).toBe('0');
    expect(open.cardTouch, `${label}: peek pan-y`).toBe('pan-y');
    expect(open.trackTouch, `${label}: track pan-y while sheet open`).toBe('pan-y');
    expect(open.chatOverflowY, `${label}: chat-scroll overflow`).toBe('auto');
    expect(open.chatPaddingBottom, `${label}: chat-scroll clears bar`).toBe('106px');
    expect(open.docWidth, `${label}: open no horizontal overflow`).toBeLessThanOrEqual(
      open.innerWidth,
    );
    expect(open.docScroll, `${label}: open doc height`).toBe(open.innerHeight);
    expect(open.sheet, `${label}: open sheet box`).not.toBeNull();
    expect(open.chatScroll, `${label}: chat-scroll box`).not.toBeNull();
    expect(open.bar, `${label}: open bar box`).not.toBeNull();
    expect(open.close, `${label}: open close box`).not.toBeNull();
    if (open.sheet && open.chatScroll && open.bar && open.close) {
      near(open.sheet.x, 0, `${label}: sheet x`, 0.5);
      near(open.sheet.y, vp.height - sheetH, `${label}: sheet y`, 1);
      near(open.sheet.w, vp.width, `${label}: sheet w`, 0.5);
      near(open.sheet.h, sheetH, `${label}: sheet h`, 1);
      near(open.chatScroll.h, sheetH - 66, `${label}: chat-scroll h`, 2);
      near(open.bar.x, barX, `${label}: open bar x`, 0.7);
      near(open.bar.y, vp.height - 94, `${label}: open bar y`, 0.7);
      near(open.bar.w, barW, `${label}: open bar w`, 0.7);
      near(open.bar.h, 64, `${label}: open bar h`, 0.5);
      // Floating close sits on the 28% photo peek above the sheet.
      expect(open.close.y + open.close.h, `${label}: close remains on peek`).toBeLessThan(
        open.sheet.y,
      );
      // Photo peek is the top 28% minus the 8px photo inset.
      near(vp.height * 0.28, sheetH === 0 ? 0 : vp.height - sheetH, `${label}: 28% peek`, 10);
    }
  }
});

test('D44 comment errors, offline and timeout roll back pending bubbles and preserve retry state', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  const slide = page.locator('.expanded-slide--selected');
  const form = slide.locator('.comment-bar');
  const input = slide.locator('#comment-text');
  const submissionInput = form.locator('input[name="submissionId"]');
  const submissionId = await submissionInput.inputValue();
  const isStoryPost = (url: URL) => url.origin === ORIGIN && url.pathname === '/stories';
  await expect(slide).toHaveAttribute('data-comments-loaded', 'true');
  await expect(slide.locator('.sheet-count')).not.toHaveText('');
  const baselineCount = await slide.locator('.comment-row').count();
  const baselineCountLabel = (await slide.locator('.sheet-count').textContent()) ?? '';

  for (const failure of [
    {
      label: 'server error',
      handler: async (route: import('@playwright/test').Route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'InternalError', message: 'request failed' }),
        }),
    },
    {
      label: 'offline',
      handler: async (route: import('@playwright/test').Route) => route.abort('failed'),
    },
  ]) {
    const draft = `d44 comment ${failure.label} ${Date.now()}`;
    await page.route(isStoryPost, failure.handler);
    await input.fill(draft);
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('alert')).toHaveText("Couldn't add your comment. Try again.");
    await expect(input).toHaveValue(draft);
    await expect(submissionInput).toHaveValue(submissionId);
    await expect(slide.locator('.comment-row')).toHaveCount(baselineCount);
    await expect(slide.locator('.comment-row').filter({ hasText: draft })).toHaveCount(0);
    await expect(slide.locator('.sheet-count')).toHaveText(baselineCountLabel);
    await page.unroute(isStoryPost);
  }

  const timeoutDraft = `d44 comment timeout ${Date.now()}`;
  let timedOutRequest = false;
  await page.route(isStoryPost, async () => {
    timedOutRequest = true;
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  });
  await input.fill(timeoutDraft);
  await form.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('alert')).toHaveText("Couldn't add your comment. Try again.", {
    timeout: 20_000,
  });
  expect(timedOutRequest).toBe(true);
  await expect(input).toHaveValue(timeoutDraft);
  await expect(submissionInput).toHaveValue(submissionId);
  await expect(slide.locator('.comment-row')).toHaveCount(baselineCount);
  await expect(slide.locator('.comment-row').filter({ hasText: timeoutDraft })).toHaveCount(0);
  await page.unroute(isStoryPost);
});

test('mobile comment post lands with the chat sheet open at the newest message', async ({
  page,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  const form = slide.locator('.comment-bar');
  const storyUri = await form.locator('input[name="storyUri"]').inputValue();
  const storyCid = await form.locator('input[name="storyCid"]').inputValue();
  expect(storyUri).toBe(
    `at:space/${members.bob.did}/space.chatmo.community/self/${members.bob.did}/space.chatmo.story/3n4tvsdxz2222`,
  );
  expect(storyCid).toBeTruthy();

  // Server redirect target: same canonical route, chat-anchor fragment.
  const rawText = `redirect landing ${Date.now()}`;
  const post = await page.request.post(`${ORIGIN}/stories`, {
    form: {
      intent: 'comment',
      storyUri,
      storyCid,
      text: rawText,
    },
    maxRedirects: 0,
  });
  expect(post.status()).toBe(302);
  const location = post.headers()['location'] ?? '';
  expect(location).toContain(`/stories?story=${encodeURIComponent(bobKey)}&carousel=1#story-chat-`);
  const landingUrl = new URL(location, ORIGIN).toString();
  await page.goto('about:blank');
  await page.goto(landingUrl);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const landed = page.locator('.expanded-slide--selected');
  await expect(landed.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  await expectSheetSettled(landed);
  const landedBubble = landed.locator('.chat-bubble').filter({ hasText: rawText });
  await expect(landedBubble).toBeVisible();
  await expect
    .poll(async () => {
      const bubble = await landedBubble.boundingBox();
      const bar = await landed.locator('.comment-bar').boundingBox();
      if (!bubble || !bar) return Number.POSITIVE_INFINITY;
      return bubble.y + bubble.height - bar.y;
    })
    .toBeLessThan(0);
  const bubbleBox = await landedBubble.boundingBox();
  const barBox = await landed.locator('.comment-bar').boundingBox();
  expect(bubbleBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (bubbleBox && barBox) {
    expect(bubbleBox.y + bubbleBox.height).toBeLessThan(barBox.y);
    expect(bubbleBox.y).toBeGreaterThan(236);
  }
  const scrollState = await landed.locator('.chat-scroll').evaluate((el) => ({
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  if (scrollState.scrollHeight > scrollState.clientHeight + 1) {
    expect(scrollState.scrollTop).toBeGreaterThan(0);
  }
  await expectSlideCentered(page, landed);

  // UI POST: fill the floating bar and send; the sheet opens on the new
  // newest message and keep the canonical carousel URL/hash.
  const uiText = `mobile post landing ${Date.now()}`;
  await landed.locator('#comment-text').fill(uiText);
  await landed.locator('.comment-send').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const after = page.locator('.expanded-slide--selected');
  await expect(after.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  await expectSheetSettled(after);
  const uiBubble = after.locator('.chat-bubble').filter({ hasText: uiText });
  await expect(uiBubble).toBeVisible();
  await expect
    .poll(async () => {
      const bubble = await uiBubble.boundingBox();
      const bar = await after.locator('.comment-bar').boundingBox();
      if (!bubble || !bar) return Number.POSITIVE_INFINITY;
      return bubble.y + bubble.height - bar.y;
    })
    .toBeLessThan(0);
  const afterBubbleBox = await uiBubble.boundingBox();
  const afterBarBox = await after.locator('.comment-bar').boundingBox();
  expect(afterBubbleBox).not.toBeNull();
  expect(afterBarBox).not.toBeNull();
  if (afterBubbleBox && afterBarBox) {
    expect(afterBubbleBox.y + afterBubbleBox.height).toBeLessThan(afterBarBox.y);
  }
  await expectSlideCentered(page, after);
});

test('no-JS story chat fallback opens via :target and posts a comment', async ({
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
    const slide = noJs.locator('.expanded-slide--selected');
    await expect(slide.locator('.story-card--expanded')).toBeVisible();
    const chatId = await slide.locator('.stories-comments').getAttribute('id');
    const photoId = await slide.locator('.story-card--expanded').getAttribute('id');
    expect(chatId).toMatch(/^story-chat-/);
    expect(photoId).toMatch(/^story-photo-/);
    await expect(slide.locator('.chat-handle')).toHaveAttribute('href', `#${chatId}`);
    await expect(slide.locator('.sheet-collapse')).toHaveAttribute('href', `#${photoId}`);
    // Closed sheet is visibility:hidden (no JS inert attribute is rendered).
    expect(await slide.locator('.stories-comments').evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
    expect(await slide.locator('.stories-comments').getAttribute('inert')).toBeNull();

    // No-JS anchor fallback: #story-chat-<slug> opens the sheet via :target
    // (visible/focusable); the handle hides.
    await noJs.goto(`/stories?story=${encodeURIComponent(bobKey)}&carousel=1#${chatId ?? ''}`);
    const targeted = noJs.locator('.expanded-slide--selected');
    await expect(targeted.locator('.stories-comments')).toBeVisible();
    expect(
      await targeted.locator('.stories-comments').evaluate((el) => getComputedStyle(el).visibility),
    ).toBe('visible');
    await expect(targeted.locator('.chat-scroll')).toHaveAttribute('tabindex', '0');
    await expect
      .poll(async () =>
        Number.parseFloat(
          await targeted.locator('.chat-handle').evaluate((el) => getComputedStyle(el).opacity),
        ),
      )
      .toBe(0);
    expect(
      await targeted.locator('.chat-handle').evaluate((el) => ({
        opacity: getComputedStyle(el).opacity,
        pointerEvents: getComputedStyle(el).pointerEvents,
      })),
    ).toEqual({ opacity: '0', pointerEvents: 'none' });

    // Collapse anchor returns to #story-photo-<slug> and closes the sheet.
    await targeted.locator('.sheet-collapse').click();
    await expect.poll(() => new URL(noJs.url()).hash).toBe(`#${photoId}`);
    await expect
      .poll(() =>
        targeted.locator('.stories-comments').evaluate((el) => getComputedStyle(el).visibility),
      )
      .toBe('hidden');
    // Handle anchor opens it again.
    await targeted.locator('.chat-handle').click();
    await expect.poll(() => new URL(noJs.url()).hash).toBe(`#${chatId}`);
    await expect(targeted.locator('.stories-comments')).toBeVisible();

    // No-JS form POST still records the comment and redirects to the chat
    // anchor so :target lands the sheet open with the new message.
    const text = `no-js comment ${Date.now()}`;
    const nativePost = noJs.waitForResponse(
      (response) => response.url().startsWith(`${ORIGIN}/stories`) && response.request().method() === 'POST',
    );
    await targeted.locator('#comment-text').fill(text);
    await targeted.locator('.comment-send').click();
    expect((await nativePost).status()).toBe(302);
    await expect.poll(() => new URL(noJs.url()).hash).toBe(`#${chatId}`);
    await expect(noJs.locator('.expanded-slide--selected .stories-comments')).toBeVisible();
    await expect(
      noJs.locator('.expanded-slide--selected .chat-bubble').filter({ hasText: text }),
    ).toBeVisible();
  } finally {
    await noJsContext.close();
  }
});
