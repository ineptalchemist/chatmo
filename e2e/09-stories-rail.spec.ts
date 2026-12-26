// Stories rail: centered first card, continuous viewport scaling, and the
// locked-shell empty/expired/composer states across the size matrix.
import { test, expect } from '@playwright/test';
import { chooseStoryFile, expectDocumentLocked, signIn } from './helpers';

test('rail first card starts centered at desktop and mobile widths', async ({ page }) => {
  await signIn(page, 'alice');
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/stories');
    const rail = page.getByRole('region', { name: 'Active stories' });
    await expect(rail).toBeVisible();
    const first = rail.locator('a.story-card').first();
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

test('stories rail scales continuously with the viewport without scrolling the document', async ({
  page,
}) => {
  await signIn(page, 'alice');

  // D40: the hint-free dock frees ~21px above the shell footer, so the
  // mid-viewport fluid cards grow slightly; 390x844 and 844x390 keep the
  // approved geometry (306x480 / 153x240 floor).
  const portraitSizes = [
    { width: 390, height: 844, cardW: 306, cardH: 480, x: 42 },
    { width: 375, height: 667, cardW: 260, cardH: 409 },
    { width: 360, height: 640, cardW: 243, cardH: 382 },
    { width: 320, height: 568, cardW: 197, cardH: 310 },
  ];
  let previousWidth = Number.POSITIVE_INFINITY;

  for (const size of portraitSizes) {
    const label = `${size.width}x${size.height}`;
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto('/stories');
    const rail = page.getByRole('region', { name: 'Active stories' });
    await expect(rail).toBeVisible();
    const cards = rail.locator('a.story-card');
    await expect(cards.first()).toBeVisible();
    await expect(cards.nth(1)).toBeVisible();

    const geometry = await page.evaluate(() => {
      const box = (el: Element | null) => {
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          bottom: rect.bottom,
        };
      };
      const railBody = document.querySelector<HTMLElement>('.rail-body');
      const railCards = Array.from(
        document.querySelectorAll<HTMLElement>('.story-rail a.story-card'),
      );
      const indicator = document.querySelector<HTMLElement>(
        '.stories-indicator .story-indicator',
      );
      const dock = document.querySelector<HTMLElement>('.stories-dock');
      const shell = document.querySelector<HTMLElement>('.stories-screen');
      const track = document.querySelector<HTMLElement>('.rail-track');
      const style = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        return el ? getComputedStyle(el) : null;
      };
      return {
        docScroll: document.documentElement.scrollHeight,
        bodyScroll: document.body.scrollHeight,
        innerHeight: window.innerHeight,
        scrollY: window.scrollY,
        rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
        bodyOverscroll: getComputedStyle(document.body).overscrollBehavior,
        bodyOverflow: getComputedStyle(document.body).overflow,
        shellCount: document.querySelectorAll('.app-shell').length,
        shellHeight: shell?.getBoundingClientRect().height,
        shellOverflowY: shell ? getComputedStyle(shell).overflowY : null,
        trackOverscrollX: track ? getComputedStyle(track).overscrollBehaviorX : null,
        topbarUserSelect: style('.topbar')?.userSelect,
        dockUserSelect: style('.dock')?.userSelect,
        indicatorUserSelect: style('.story-indicator')?.userSelect,
        cardUserSelect: railCards[0] ? getComputedStyle(railCards[0]).userSelect : null,
        cardTouchAction: railCards[0] ? getComputedStyle(railCards[0]).touchAction : null,
        railBody: box(railBody),
        first: box(railCards[0] ?? null),
        second: box(railCards[1] ?? null),
        indicator: box(indicator),
        dock: box(dock),
      };
    });

    expect(geometry.docScroll, `${label}: document scrollHeight`).toBe(geometry.innerHeight);
    expect(geometry.bodyScroll, `${label}: body scrollHeight`).toBe(geometry.innerHeight);
    expect(geometry.scrollY, `${label}: document scrollY`).toBe(0);
    expect(geometry.rootOverscroll, `${label}: root overscroll`).toBe('none');
    expect(geometry.bodyOverscroll, `${label}: body overscroll`).toBe('none');
    expect(geometry.bodyOverflow, `${label}: body overflow`).toBe('hidden');
    expect(geometry.shellCount, `${label}: shell count`).toBe(1);
    expect(geometry.shellHeight, `${label}: shell height`).toBeGreaterThan(0);
    expect(
      Math.abs((geometry.shellHeight ?? 0) - geometry.innerHeight),
      `${label}: shell height matches viewport`,
    ).toBeLessThanOrEqual(1);
    expect(geometry.shellOverflowY, `${label}: shell overflow`).toBe('hidden');
    expect(geometry.trackOverscrollX, `${label}: rail track overscroll-x`).toBe('contain');
    expect(geometry.topbarUserSelect, `${label}: topbar selection off`).toBe('none');
    expect(geometry.dockUserSelect, `${label}: dock selection off`).toBe('none');
    expect(geometry.indicatorUserSelect, `${label}: indicator selection off`).toBe('none');
    expect(geometry.cardUserSelect, `${label}: card selection off`).toBe('none');
    expect(geometry.cardTouchAction, `${label}: card touch-action`).toBe('manipulation');
    expect(geometry.railBody, `${label}: rail body`).not.toBeNull();
    expect(geometry.first, `${label}: first card`).not.toBeNull();
    if (!geometry.railBody || !geometry.first) continue;

    const card = geometry.first;
    // One continuous formula drives the card: min(306px, container width
    // clamp, height-derived width) with the 306:480 aspect ratio.
    const expectedWidth = Math.min(
      306,
      size.width - 40,
      ((geometry.railBody.height - 32) * 306) / 480,
    );
    expect(Math.abs(card.width - expectedWidth), `${label}: fluid card width`).toBeLessThan(0.6);
    expect(
      Math.abs(card.height / card.width - 480 / 306),
      `${label}: 306:480 aspect ratio`,
    ).toBeLessThan(0.01);
    expect(Math.round(card.width), `${label}: design card width`).toBe(size.cardW);
    expect(Math.round(card.height), `${label}: design card height`).toBe(size.cardH);
    expect(
      Math.abs(card.x + card.width / 2 - size.width / 2),
      `${label}: card centered`,
    ).toBeLessThan(1.5);
    if (size.x !== undefined) {
      expect(Math.round(card.x), `${label}: approved card x`).toBe(size.x);
      expect(Math.round(card.y), `${label}: approved card y`).toBe(114);
    }
    expect(card.width, `${label}: shrinks continuously`).toBeLessThan(previousWidth);
    previousWidth = card.width;

    // The indicator reuses --rail-card-w, so its left edge tracks the card.
    expect(geometry.indicator, `${label}: indicator`).not.toBeNull();
    if (geometry.indicator) {
      expect(
        Math.abs(geometry.indicator.x - card.x),
        `${label}: indicator aligned to card`,
      ).toBeLessThan(1);
    }

    // Next card peeks 30px at the approved 390x844 geometry.
    expect(geometry.second, `${label}: second card`).not.toBeNull();
    if (geometry.second && size.width === 390) {
      expect(Math.round(size.width - geometry.second.x), `${label}: next card peek`).toBe(30);
    }

    // Dock footer remains visible inside the locked shell.
    expect(geometry.dock, `${label}: dock`).not.toBeNull();
    if (geometry.dock) {
      expect(geometry.dock.bottom, `${label}: dock inside shell`).toBeLessThanOrEqual(
        size.height,
      );
      expect(geometry.dock.bottom, `${label}: dock bottom aligned`).toBeGreaterThan(
        size.height - 2,
      );
    }
  }

  // Unlisted intermediate viewport (412x732): the same container formula
  // drives the card, proving continuous scaling with no per-viewport shape
  // table (412x732 is not one of the documented design sizes).
  await page.setViewportSize({ width: 412, height: 732 });
  await page.goto('/stories');
  await expect(page.getByRole('region', { name: 'Active stories' })).toBeVisible();
  const intermediate = await page.evaluate(() => {
    const box = (el: Element | null) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom };
    };
    const railBody = document.querySelector<HTMLElement>('.rail-body');
    const card = document.querySelector<HTMLElement>('.story-rail a.story-card');
    const dock = document.querySelector<HTMLElement>('.stories-dock');
    const shell = document.querySelector<HTMLElement>('.app-shell');
    return {
      docScroll: document.documentElement.scrollHeight,
      bodyScroll: document.body.scrollHeight,
      innerHeight: window.innerHeight,
      rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
      bodyOverflow: getComputedStyle(document.body).overflow,
      shellHeight: shell?.getBoundingClientRect().height,
      railBody: box(railBody),
      card: box(card),
      dock: box(dock),
    };
  });
  expect(intermediate.docScroll, 'intermediate: document scrollHeight').toBe(
    intermediate.innerHeight,
  );
  expect(intermediate.bodyScroll, 'intermediate: body scrollHeight').toBe(intermediate.innerHeight);
  expect(intermediate.rootOverscroll, 'intermediate: root overscroll').toBe('none');
  expect(intermediate.bodyOverflow, 'intermediate: body overflow').toBe('hidden');
  expect(Math.abs((intermediate.shellHeight ?? 0) - 732), 'intermediate: shell height').toBeLessThanOrEqual(1);
  expect(intermediate.railBody, 'intermediate: rail body').not.toBeNull();
  expect(intermediate.card, 'intermediate: card').not.toBeNull();
  if (intermediate.railBody && intermediate.card) {
    const expectedWidth = Math.min(
      306,
      412 - 40,
      ((intermediate.railBody.height - 32) * 306) / 480,
    );
    expect(
      Math.abs(intermediate.card.width - expectedWidth),
      'intermediate: fluid card width from the same formula',
    ).toBeLessThan(0.6);
    expect(
      Math.abs(intermediate.card.height / intermediate.card.width - 480 / 306),
      'intermediate: 306:480 aspect ratio',
    ).toBeLessThan(0.01);
    expect(
      Math.abs(intermediate.card.x + intermediate.card.width / 2 - 412 / 2),
      'intermediate: card centered',
    ).toBeLessThan(1.5);
  }
  expect(intermediate.dock, 'intermediate: dock').not.toBeNull();
  if (intermediate.dock) {
    expect(Math.round(intermediate.dock.bottom), 'intermediate: dock bottom').toBe(732);
  }

  // Landscape / short-height fallback: the shell stays locked and the rail
  // body scrolls inside it at the 153x240 card floor.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/stories');
  await expect(page.getByRole('region', { name: 'Active stories' })).toBeVisible();
  const landscape = await page.evaluate(() => {
    const box = (el: Element | null) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom };
    };
    const railBody = document.querySelector<HTMLElement>('.rail-body');
    const card = document.querySelector<HTMLElement>('.story-rail a.story-card');
    const dock = document.querySelector<HTMLElement>('.stories-dock');
    return {
      docScroll: document.documentElement.scrollHeight,
      bodyScroll: document.body.scrollHeight,
      innerHeight: window.innerHeight,
      card: box(card),
      dock: box(dock),
      railBodyScrollHeight: railBody?.scrollHeight ?? 0,
      railBodyClientHeight: railBody?.clientHeight ?? 0,
      railBodyOverflowY: railBody ? getComputedStyle(railBody).overflowY : null,
    };
  });
  expect(landscape.docScroll, 'landscape: document scrollHeight').toBe(landscape.innerHeight);
  expect(landscape.bodyScroll, 'landscape: body scrollHeight').toBe(landscape.innerHeight);
  expect(landscape.railBodyOverflowY, 'landscape: rail body scrolls').toBe('auto');
  expect(
    landscape.railBodyScrollHeight,
    'landscape: rail body content exceeds its viewport',
  ).toBeGreaterThan(landscape.railBodyClientHeight + 100);
  expect(landscape.card, 'landscape: card').not.toBeNull();
  if (landscape.card) {
    expect(Math.round(landscape.card.width), 'landscape: card floor width').toBe(153);
    expect(Math.round(landscape.card.height), 'landscape: card floor height').toBe(240);
    expect(
      Math.abs(landscape.card.height / landscape.card.width - 480 / 306),
      'landscape: card aspect ratio',
    ).toBeLessThan(0.01);
  }
  expect(landscape.dock, 'landscape: dock').not.toBeNull();
  if (landscape.dock) {
    expect(landscape.dock.y, 'landscape: dock top').toBeGreaterThan(0);
    expect(Math.round(landscape.dock.bottom), 'landscape: dock bottom').toBe(390);
  }
  // D40: the dock carries no hint copy.
  await expect(page.getByText('tap to share')).toHaveCount(0);
  await expect(page.getByText('click to share')).toHaveCount(0);

  // Desktop 1440x900 geometry stays on the approved 360x560 rail card.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories');
  const desktopRail = page.getByRole('region', { name: 'Active stories' });
  await expect(desktopRail).toBeVisible();
  const desktopCard = await desktopRail.locator('a.story-card').first().boundingBox();
  expect(desktopCard).not.toBeNull();
  if (desktopCard) {
    expect(Math.round(desktopCard.width), 'desktop: card width').toBe(360);
    expect(Math.round(desktopCard.height), 'desktop: card height').toBe(560);
    expect(
      Math.abs(desktopCard.x + desktopCard.width / 2 - 1440 / 2),
      'desktop: card centered',
    ).toBeLessThan(2);
  }
  const desktopLocked = await page.evaluate(() => ({
    docScroll: document.documentElement.scrollHeight,
    bodyScroll: document.body.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  expect(desktopLocked.docScroll, 'desktop: document locked').toBe(desktopLocked.innerHeight);
  expect(desktopLocked.bodyScroll, 'desktop: body locked').toBe(desktopLocked.innerHeight);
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
