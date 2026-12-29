// D46 live /stories rail: circular StoryCarousel collapsed state, centered
// active card, locked shell, and empty/expired/composer states across sizes.
import { test, expect } from '@playwright/test';
import { chooseStoryFile, expectDocumentLocked, signIn } from './helpers';

test('story carousel first card starts centered at desktop and mobile widths', async ({ page }) => {
  await signIn(page, 'alice');
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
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
    expect(geometry.cardTouch, `${label}: card touch-action`).toBe('pan-y');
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
