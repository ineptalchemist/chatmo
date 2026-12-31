// D46 live /stories rail: circular StoryCarousel collapsed state, centered
// active card, locked shell, and empty/expired/composer states across sizes.
import { test, expect } from '@playwright/test';
import { chooseStoryFile, expectDocumentLocked, signIn } from './helpers';

test('story carousel first card starts centered at desktop and mobile widths', async ({ page }) => {
  await signIn(page, 'alice');
  for (const viewport of [
    { width: 1440, height: 900, cardWidth: 350, cardHeight: 549, wordmarkX: 186, wordmarkSize: '24px' },
    { width: 390, height: 844, cardWidth: 306, cardHeight: 480, wordmarkX: 40, wordmarkSize: '20px' },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/stories');
    const carousel = page.locator('.story-carousel');
    await expect(carousel).toBeVisible();
    await expect(carousel).toHaveAttribute('data-state', 'collapsed');
    const first = carousel.locator('.story-carousel__card[data-current="true"]');
    await expect(first).toBeVisible();
    await expect
      .poll(async () => {
        const box = await first.boundingBox();
        if (!box) return Number.POSITIVE_INFINITY;
        return Math.abs(box.x + box.width / 2 - viewport.width / 2);
      })
      .toBeLessThan(2);
    const box = await first.boundingBox();
    expect(Math.round(box?.width ?? 0)).toBe(viewport.cardWidth);
    expect(Math.round(box?.height ?? 0)).toBe(viewport.cardHeight);

    const wordmark = page.locator('.topbar .wordmark');
    await expect(wordmark).toHaveCSS('font-size', viewport.wordmarkSize);
    const wordmarkBox = await wordmark.boundingBox();
    expect(Math.round(wordmarkBox?.x ?? 0)).toBe(viewport.wordmarkX);
  }
});

test('unfocused rail cards keep the scene placeholder and hide post text until current', async ({
  page,
}) => {
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/stories');
  const carousel = page.locator('.story-carousel');
  await expect(carousel).toBeVisible();
  const current = carousel.locator('.story-carousel__card[data-current="true"]');
  await expect(current).toHaveCount(1);
  const placeholderNodes = carousel.locator(
    '.story-carousel__slot:not(.story-carousel__slot--clone) .story-carousel__placeholder',
  );
  const realSlots = await placeholderNodes.count();
  const placeholderVariants = await placeholderNodes.evaluateAll((nodes) => [
    ...new Set(nodes.map((n) => n.getAttribute('data-placeholder-variant'))),
  ]);
  expect(placeholderVariants.length).toBe(Math.min(realSlots, 3));
  for (const variant of placeholderVariants) {
    expect(['dusk', 'tide', 'bloom']).toContain(variant);
  }
  const currentImage = current.locator('.story-carousel__image');
  const currentCaption = current.locator('.story-carousel__caption');
  await expect
    .poll(() => currentImage.evaluate((el) => el.classList.contains('is-image-ready')))
    .toBe(true);
  await expect
    .poll(() => currentImage.evaluate((el) => Number(getComputedStyle(el).opacity)))
    .toBeGreaterThan(0.99);
  if ((await currentCaption.count()) > 0) {
    await expect
      .poll(() => currentCaption.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBeGreaterThan(0.99);
  }
  await expect(current.locator('.story-carousel__avatar').first()).toBeVisible();

  const unfocused = carousel.locator(
    '.story-carousel__card:not([data-current="true"]), .story-carousel__ghost',
  );
  const unfocusedCount = await unfocused.count();
  expect(unfocusedCount).toBeGreaterThan(0);
  for (let index = 0; index < unfocusedCount; index += 1) {
    const card = unfocused.nth(index);
    await expect
      .poll(() =>
        card.locator('.story-carousel__image').evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBe(0);
    await expect
      .poll(() =>
        card
          .locator('.story-carousel__placeholder')
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBe(1);
    const caption = card.locator('.story-carousel__caption');
    if ((await caption.count()) > 0) {
      await expect
        .poll(() => caption.evaluate((el) => Number(getComputedStyle(el).opacity)))
        .toBe(0);
    }
    if (await card.isVisible()) {
      await expect(card.locator('.story-carousel__avatar').first()).toBeVisible();
    }
  }

  const initialSlot = current.locator('xpath=ancestor::li[contains(@class,"story-carousel__slot")]');
  const initialKey = await initialSlot.getAttribute('data-story-key');
  const initialIndex = Number(await initialSlot.getAttribute('data-index'));
  const pipCount = await carousel.locator('.story-carousel__pip').count();
  expect(initialKey).toBeTruthy();
  await carousel
    .locator(`.story-carousel__pip[data-carousel-index="${(initialIndex + 1) % pipCount}"]`)
    .click();
  await expect
    .poll(() =>
      carousel
        .locator('.story-carousel__card[data-current="true"]')
        .evaluate(
          (el) => el.closest('.story-carousel__slot')?.getAttribute('data-story-key') ?? '',
        ),
    )
    .not.toBe(initialKey);
  await expect(carousel).toHaveAttribute('data-focus-direction', 'ltr');
  const next = carousel.locator('.story-carousel__card[data-current="true"]');
  await expect
    .poll(() => next.locator('.story-carousel__image').evaluate((el) => el.classList.contains('is-image-ready')))
    .toBe(true);
  await expect
    .poll(() =>
      next.locator('.story-carousel__image').evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBeGreaterThan(0.99);
  await expect
    .poll(() =>
      next.locator('.story-carousel__image').evaluate((el) => getComputedStyle(el).maskImage),
    )
    .toContain('90deg');
  if ((await next.locator('.story-carousel__caption').count()) > 0) {
    await expect
      .poll(() =>
        next
          .locator('.story-carousel__caption')
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBeGreaterThan(0.99);
  }

  const previous = carousel.locator(
    `.story-carousel__slot[data-story-key="${initialKey}"] .story-carousel__card`,
  );
  await expect
    .poll(() =>
      previous
        .locator('.story-carousel__image')
        .evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBeLessThan(0.01);
  if ((await previous.locator('.story-carousel__caption').count()) > 0) {
    await expect
      .poll(() =>
        previous
          .locator('.story-carousel__caption')
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBe(0);
  }

  await carousel
    .locator(`.story-carousel__pip[data-carousel-index="${initialIndex}"]`)
    .click();
  await expect(carousel).toHaveAttribute('data-focus-direction', 'rtl');
  const restored = carousel.locator('.story-carousel__card[data-current="true"]');
  await expect
    .poll(() =>
      restored.locator('.story-carousel__image').evaluate((el) => getComputedStyle(el).maskImage),
    )
    .toContain('270deg');
  await expect
    .poll(() =>
      restored
        .locator('.story-carousel__image')
        .evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBeGreaterThan(0.99);
  // The wipe is a mask-gradient whose stops are driven by the runtime focus
  // handles; a restored card settles fully revealed (wipe start at 100%).
  await expect
    .poll(() =>
      restored
        .locator('.story-carousel__image')
        .evaluate((el) => getComputedStyle(el).getPropertyValue('--sc-focus-wipe-start').trim()),
    )
    .toMatch(/^100(\.0+)?%$/);
  if ((await restored.locator('.story-carousel__caption').count()) > 0) {
    await expect
      .poll(() =>
        restored
          .locator('.story-carousel__caption')
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBeGreaterThan(0.99);
    await expect
      .poll(() =>
        restored
          .locator('.story-carousel__caption')
          .evaluate((el) => getComputedStyle(el).getPropertyValue('--sc-focus-wipe-start').trim()),
      )
      .toMatch(/^100(\.0+)?%$/);
  }
});

test('focused story reveals its photo and caption through the focus wipe during a rail step', async ({
  page,
}) => {
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/stories');
  const carousel = page.locator('.story-carousel');
  const current = carousel.locator('.story-carousel__card[data-current="true"]');
  await expect
    .poll(() =>
      current
        .locator('.story-carousel__image')
        .evaluate((el) => el.classList.contains('is-image-ready')),
    )
    .toBe(true);
  await expect
    .poll(() =>
      current
        .locator('.story-carousel__image')
        .evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBeGreaterThan(0.99);

  const initialSlot = current.locator('xpath=ancestor::li[contains(@class,"story-carousel__slot")]');
  const initialKey = await initialSlot.getAttribute('data-story-key');
  const initialIndex = Number(await initialSlot.getAttribute('data-index'));
  const pipCount = await carousel.locator('.story-carousel__pip').count();
  expect(initialKey).toBeTruthy();
  expect(pipCount).toBeGreaterThan(1);

  // The focused reveal is the runtime focus wipe (--sc-focus-opacity follows
  // each card's center distance through the rail settle), not a time-based CSS
  // keyframe animation. Sample the incoming card's image and caption every
  // animation frame across the step and prove it cross-fades gradually.
  const step = await page.evaluate(
    async ({ index, total }) => {
      const collected: Array<{ image: number; caption: number | null }> = [];
      const root = document.querySelector('.story-carousel');
      const nextPip = root?.querySelector<HTMLElement>(
        `.story-carousel__pip[data-carousel-index="${(index + 1) % total}"]`,
      );
      if (!root || !nextPip) return { collected, keyBefore: '', keyAfter: '' };
      const keyOf = () =>
        root
          .querySelector('.story-carousel__card[data-current="true"]')
          ?.closest('.story-carousel__slot')
          ?.getAttribute('data-story-key') ?? '';
      const keyBefore = keyOf();
      nextPip.click();
      const start = performance.now();
      await new Promise<void>((resolve) => {
        const tick = () => {
          const card = root.querySelector<HTMLElement>(
            '.story-carousel__card[data-current="true"]',
          );
          const image = card?.querySelector<HTMLElement>('.story-carousel__image');
          const caption = card?.querySelector<HTMLElement>('.story-carousel__caption');
          if (image) {
            collected.push({
              image: Number(getComputedStyle(image).opacity),
              caption: caption ? Number(getComputedStyle(caption).opacity) : null,
            });
          }
          if (performance.now() - start < 700) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      return { collected, keyBefore, keyAfter: keyOf() };
    },
    { index: initialIndex, total: pipCount },
  );

  expect(step.keyAfter).not.toBe(step.keyBefore);
  expect(step.keyAfter).not.toBe('');
  expect(step.collected.length).toBeGreaterThan(4);
  const imageSamples = step.collected.map((sample) => sample.image);
  expect(Math.min(...imageSamples)).toBeLessThan(0.1);
  expect(imageSamples.some((value) => value > 0.05 && value < 0.95)).toBe(true);
  expect(Math.max(...imageSamples)).toBeGreaterThan(0.99);
  const captionSamples = step.collected
    .map((sample) => sample.caption)
    .filter((value): value is number => value !== null);
  if (captionSamples.length > 0) {
    expect(captionSamples.some((value) => value > 0.05 && value < 0.95)).toBe(true);
    expect(Math.max(...captionSamples)).toBeGreaterThan(0.99);
  }
  await expect(carousel).toHaveAttribute('data-focus-direction', 'ltr');
  await expect
    .poll(() =>
      page
        .locator('.story-carousel__card[data-current="true"] .story-carousel__image')
        .evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBeGreaterThan(0.99);
});

test('focused story keeps the scene placeholder visible while its photo is still loading', async ({
  page,
}) => {
  await signIn(page, 'alice');
  await page.setViewportSize({ width: 390, height: 844 });
  let releaseMedia: (() => void) | undefined;
  const mediaGate = new Promise<void>((resolve) => {
    releaseMedia = resolve;
  });
  await page.route('**/media/**', async (route) => {
    await mediaGate;
    await route.continue();
  });
  await page.goto('/stories', { waitUntil: 'domcontentloaded' });
  const current = page.locator('.story-carousel__card[data-current="true"]');
  await expect(current).toBeVisible();
  const image = current.locator('.story-carousel__image');
  const placeholder = current.locator('.story-carousel__placeholder');
  const caption = current.locator('.story-carousel__caption');
  await expect(image).toHaveClass(/is-image-loading/);
  await expect(placeholder).toHaveCSS('opacity', '1');
  await expect(image).toHaveCSS('opacity', '0');
  if ((await caption.count()) > 0) {
    await expect(caption).toHaveCSS('opacity', '0');
  }

  releaseMedia?.();
  await expect
    .poll(() => image.evaluate((el) => el.classList.contains('is-image-ready')))
    .toBe(true);
  await expect
    .poll(() => image.evaluate((el) => Number(getComputedStyle(el).opacity)))
    .toBeGreaterThan(0.99);
  if ((await caption.count()) > 0) {
    await expect
      .poll(() => caption.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBeGreaterThan(0.99);
  }
});

test('story carousel scales fluidly without scrolling the document or overflowing', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, 'alice');
  const sizes = [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 360, height: 640 },
    { width: 320, height: 568 },
    { width: 412, height: 732 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ];

  for (const size of sizes) {
    const label = `${size.width}x${size.height}`;
    await page.setViewportSize(size);
    await page.goto('/stories');
    await expect(page.locator('[data-stories-stage="feed"]')).toBeVisible();
    const geometry = await page.evaluate(() => {
      const shell = document.querySelector<HTMLElement>('.stories-screen');
      const card = document.querySelector<HTMLElement>(
        '.story-carousel__card[data-current="true"]',
      );
      const dock = document.querySelector<HTMLElement>('.stories-dock');
      const railBody = document.querySelector<HTMLElement>('.rail-body');
      const rect = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom };
      };
      return {
        docScroll: document.documentElement.scrollHeight,
        bodyScroll: document.body.scrollHeight,
        innerHeight: window.innerHeight,
        innerWidth: window.innerWidth,
        docWidth: document.documentElement.scrollWidth,
        rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
        bodyOverscroll: getComputedStyle(document.body).overscrollBehavior,
        bodyOverflow: getComputedStyle(document.body).overflow,
        shell: rect(shell),
        card: rect(card),
        dock: rect(dock),
        railBody: rect(railBody),
        railBodyOverflowY: railBody ? getComputedStyle(railBody).overflowY : null,
        cardTouch: card ? getComputedStyle(card).touchAction : null,
      };
    });

    expect(geometry.docScroll, `${label}: doc scrollHeight`).toBe(geometry.innerHeight);
    expect(geometry.bodyScroll, `${label}: body scrollHeight`).toBe(geometry.innerHeight);
    expect(geometry.docWidth, `${label}: no horizontal document overflow`).toBeLessThanOrEqual(
      geometry.innerWidth,
    );
    expect(geometry.rootOverscroll, `${label}: root overscroll`).toBe('none');
    expect(geometry.bodyOverscroll, `${label}: body overscroll`).toBe('none');
    expect(geometry.bodyOverflow, `${label}: body overflow`).toBe('hidden');
    expect(geometry.shell, `${label}: shell`).not.toBeNull();
    expect(geometry.card, `${label}: card`).not.toBeNull();
    expect(geometry.dock, `${label}: dock`).not.toBeNull();
    // The current rail card owns vertical drags so swipes expand it in place
    // instead of scrolling the page; non-current cards leave vertical panning
    // to the browser.
    expect(geometry.cardTouch, `${label}: current card touch-action`).toBe('none');
    if (!geometry.shell || !geometry.card || !geometry.dock) continue;
    expect(
      Math.abs(geometry.shell.h - geometry.innerHeight),
      `${label}: shell matches viewport`,
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(geometry.card.h / geometry.card.w - 480 / 306),
      `${label}: 306:480 aspect ratio`,
    ).toBeLessThan(0.02);
    expect(geometry.card.w, `${label}: card width bounded`).toBeGreaterThan(100);
    expect(geometry.card.w, `${label}: card width bounded`).toBeLessThanOrEqual(
      geometry.innerWidth - 20,
    );
    expect(
      Math.abs(geometry.card.x + geometry.card.w / 2 - geometry.innerWidth / 2),
      `${label}: active card centered`,
    ).toBeLessThan(2);
    expect(geometry.dock.bottom, `${label}: dock inside shell`).toBeLessThanOrEqual(
      geometry.innerHeight + 1,
    );
    expect(geometry.dock.bottom, `${label}: dock bottom aligned`).toBeGreaterThan(
      geometry.innerHeight - 3,
    );
    if (size.height <= 559) {
      expect(geometry.railBodyOverflowY, `${label}: short viewport rail scrolls`).toBe('auto');
      expect(geometry.railBody, `${label}: rail body`).not.toBeNull();
      if (geometry.railBody) {
        expect(geometry.card.y, `${label}: short card not clipped above rail`).toBeGreaterThanOrEqual(
          geometry.railBody.y - 1,
        );
      }
      expect(geometry.card.w, `${label}: short card follows workshop 153px floor`).toBeLessThanOrEqual(
        154,
      );
    }
  }
});

test('expanding grows the card from the rail at intermediate viewport heights', async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, 'alice');
  for (const viewport of [
    { width: 1440, height: 800 },
    { width: 375, height: 667 },
  ]) {
    const label = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto('/stories');
    const collapsed = page.locator('.story-carousel__card[data-current="true"]');
    await expect(collapsed).toBeVisible();
    const before = await collapsed.boundingBox();
    expect(before, `${label}: collapsed card`).not.toBeNull();
    await page.locator('.story-carousel__open').first().click();
    const carousel = page.locator('.story-carousel');
    await expect(carousel).toHaveAttribute('data-state', 'expanded');
    const active = page.locator('.story-carousel__card[data-active="true"]');
    await expect(active).toBeVisible();
    await expect
      .poll(async () => (await active.boundingBox())?.width ?? 0)
      .toBeGreaterThan((before?.width ?? 0) + 40);
    await expect
      .poll(async () => (await active.boundingBox())?.height ?? 0)
      .toBeGreaterThan((before?.height ?? 0) + 60);
    const after = await active.boundingBox();
    const dock = await page.locator('.morph-dock').boundingBox();
    expect(after, `${label}: expanded card`).not.toBeNull();
    if (after && dock) {
      expect(after.y, `${label}: expanded card top`).toBeGreaterThanOrEqual(0);
      expect(after.y + after.height, `${label}: expanded card above dock`).toBeLessThanOrEqual(
        dock.y + 1,
      );
    }
  }
});

test('stories empty, expired and composer states stay inside the locked shell', async ({
  page,
}) => {
  await signIn(page, 'alice');
  const sizes = [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 360, height: 640 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ];

  for (const size of sizes) {
    const label = `${size.width}x${size.height}`;
    await page.setViewportSize(size);

    await page.goto('/stories');
    await chooseStoryFile(page);
    await expect(page.locator('.story-composer')).toBeVisible();
    await expectDocumentLocked(page, `composer ${label}`);

    await page.goto('/stories?story=did:plc:expired/expired-story');
    await expect(
      page.getByRole('heading', { name: 'This story has expired' }),
    ).toBeVisible();
    await expectDocumentLocked(page, `expired ${label}`);
  }
});
