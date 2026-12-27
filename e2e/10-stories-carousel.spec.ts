// Expanded carousel: selected-slide deep links and clamped next/prev, then
// the desktop continuous scroll-focus track with near-fullscreen expand.
import { test, expect, type Locator } from '@playwright/test';
import {
  chooseStoryFile,
  duplicateDomIds,
  expectSlideCentered,
  fixtureMembers,
  signIn,
} from './helpers';

test('expanded carousel opens on the selected story and clamps next/prev at the ends', async ({
  page,
}) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  // A clean ?story= deep link redirects once to the centered carousel URL.
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  const slides = page.locator('.expanded-slide');
  await expect(slides.first()).toBeVisible();
  expect(await slides.count()).toBeGreaterThanOrEqual(2);
  const carousel = page.locator('.expanded-carousel');
  const selected = page.locator('.expanded-slide--selected');
  await expect(selected).toContainText('Bob');
  await expectSlideCentered(page, selected);
  expect(await duplicateDomIds(page)).toEqual([]);

  // Bob's seeded story is the oldest, so it is the last slide: clamped next
  // (hidden), with a previous target. The last slide is the selected one after
  // the deep link.
  const lastSlide = slides.last();
  await expect(lastSlide).toHaveAttribute(
    'data-story-key',
    `${members.bob.did}/3n4tvsdxz2222`,
  );
  await expect(lastSlide).toHaveClass(/expanded-slide--selected/);
  await expect(lastSlide).toHaveAttribute('data-active', 'true');
  await expect(carousel.locator('a.expanded-arrow--next')).toBeHidden();
  await expect(carousel.locator('a.expanded-arrow--next')).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(carousel.locator('a.expanded-arrow--prev')).toBeVisible();

  // Open the first slide with a clean deep link: it is centered and has no
  // previous target.
  const firstKey = await slides.first().getAttribute('data-story-key');
  expect(firstKey).toBeTruthy();
  await page.goto(`/stories?story=${encodeURIComponent(firstKey ?? '')}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const firstSlide = page.locator('.expanded-slide').first();
  const secondSlide = page.locator('.expanded-slide').nth(1);
  await expect(firstSlide).toHaveClass(/expanded-slide--selected/);
  await expect(firstSlide).toHaveAttribute('data-active', 'true');
  await expectSlideCentered(page, firstSlide);
  await expect(carousel.locator('a.expanded-arrow--prev')).toBeHidden();
  await expect(carousel.locator('a.expanded-arrow--prev')).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  const firstId = await firstSlide.getAttribute('id');
  const secondId = await secondSlide.getAttribute('id');
  await expect(carousel.locator('a.expanded-arrow--next')).toHaveAttribute(
    'href',
    `#${secondId ?? ''}`,
  );
  await expect(firstSlide).toHaveAttribute('data-comments-loaded', 'true');
  await expect(secondSlide).toHaveAttribute('data-comments-loaded', 'false');
  const initialSecondComments = await secondSlide.locator('.stories-comments').innerText();
  expect(initialSecondComments).toContain('no messages yet');

  // Next jumps to the adjacent slide anchor and lazy-loads that slide's
  // comments (do not assume secondSlide is a seeded story when earlier tests
  // posted newer stories).
  await carousel.locator('a.expanded-arrow--next').click();
  await expect(page).toHaveURL(new RegExp(`#${secondId ?? ''}$`));
  await expectSlideCentered(page, secondSlide);
  await expect(secondSlide).toHaveAttribute('data-active', 'true');
  await expect(secondSlide).toHaveAttribute('data-comments-loaded', 'true');
  await expect(secondSlide.locator('.stories-comments')).toBeVisible();
  await expect(carousel.locator('a.expanded-arrow--prev')).toBeVisible();
  await expect(carousel.locator('a.expanded-arrow--prev')).toHaveAttribute(
    'href',
    `#${firstId ?? ''}`,
  );
  await carousel.locator('a.expanded-arrow--prev').click();
  await expect(page).toHaveURL(new RegExp(`#${firstId ?? ''}$`));
  await expect(firstSlide).toHaveAttribute('data-active', 'true');
  await expectSlideCentered(page, firstSlide);

  // Open Carol's seeded story (immediately before Bob's oldest seeded story)
  // and click next to verify lazy-loading deterministically replaces the
  // preserved no-JS empty fallback with seeded comments.
  await page.goto(`/stories?story=${encodeURIComponent(`${members.carol.did}/3n4tzyhj4c222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const bobSlide = page.locator(`.expanded-slide[data-story-key="${members.bob.did}/3n4tvsdxz2222"]`);
  await expect(bobSlide).toHaveAttribute('data-comments-loaded', 'false');
  expect(await bobSlide.locator('.stories-comments').innerText()).toContain('no messages yet');
  await carousel.locator('a.expanded-arrow--next').click();
  await expectSlideCentered(page, bobSlide);
  await expect(bobSlide).toHaveAttribute('data-active', 'true');
  await expect(bobSlide).toHaveAttribute('data-comments-loaded', 'true');
  await expect(bobSlide.locator('.stories-comments')).toBeVisible();
  await expect(bobSlide.locator('.stories-comments')).not.toContainText('no messages yet');
  await expect(bobSlide.locator('.stories-comments')).toContainText('That fog looks magical!');
});

test('desktop expanded carousel is a continuous scroll-focus track with near-fullscreen expand', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'alice');

  // Post alice's own story so the carousel has a first (own), a middle and a
  // last slide regardless of test ordering.
  await chooseStoryFile(page, '#story-image-camera');
  const caption = `j11 continuous story ${Date.now()}`;
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  // No decorative fake peeks anymore: neighbors are real slides in one track.
  await expect(page.locator('.expanded-peeks')).toHaveCount(0);
  await expect(page.locator('.expanded-peek')).toHaveCount(0);

  const carousel = page.locator('.expanded-carousel');
  const track = carousel.locator('.expanded-track');
  const slides = page.locator('.expanded-slide');
  // D37: the expanded slides stream in after the shell; wait for the first
  // streamed slide before counting the track.
  await expect(slides.first()).toBeVisible();
  const slideCount = await slides.count();
  expect(slideCount).toBeGreaterThanOrEqual(3);
  const firstSlide = slides.first();
  const middleSlide = slides.nth(1);
  const thirdSlide = slides.nth(2);
  const secondToLastSlide = slides.nth(slideCount - 2);
  const lastSlide = slides.last();
  const firstKey = await firstSlide.getAttribute('data-story-key');
  const secondKey = await middleSlide.getAttribute('data-story-key');
  const lastKey = await lastSlide.getAttribute('data-story-key');
  const firstId = await firstSlide.getAttribute('id');
  const secondId = await middleSlide.getAttribute('id');
  const thirdId = await thirdSlide.getAttribute('id');
  const secondToLastId = await secondToLastSlide.getAttribute('id');
  const lastId = await lastSlide.getAttribute('id');
  expect(firstKey).toBeTruthy();
  expect(secondKey).toBeTruthy();
  expect(lastKey).toBeTruthy();
  expect(firstId).toBeTruthy();
  expect(secondId).toBeTruthy();
  expect(thirdId).toBeTruthy();
  expect(secondToLastId).toBeTruthy();
  expect(lastId).toBeTruthy();

  const cardBox = async (slide: Locator) => {
    const box = await slide.locator('.story-card--expanded').boundingBox();
    if (!box) throw new Error('missing expanded card box');
    return box;
  };
  const styleOf = (target: Locator) =>
    target.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        opacity: parseFloat(cs.opacity),
        transform: cs.transform,
        filter: cs.filter,
        pointerEvents: cs.pointerEvents,
        boxShadow: cs.boxShadow,
      };
    });
  const noOverflow = () =>
    expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(1440);

  // Centered active slide at 1440: 920x584 card at x=260/y=112, no shadow.
  await expect(firstSlide).toHaveAttribute('data-active', 'true');
  await expectSlideCentered(page, firstSlide);
  const firstCard = await cardBox(firstSlide);
  expect(Math.round(firstCard.x)).toBe(260);
  expect(Math.round(firstCard.y)).toBe(112);
  expect(Math.round(firstCard.width)).toBe(920);
  expect(Math.round(firstCard.height)).toBe(584);
  expect((await styleOf(firstSlide.locator('.story-card--expanded'))).boxShadow).toBe('none');

  // Active vs inactive focus treatment: full opacity/crispness + visible
  // chrome for the centered slide; recessed neighbor with faded chrome.
  const activeStyle = await styleOf(firstSlide);
  expect(activeStyle.opacity).toBe(1);
  expect(activeStyle.filter).toBe('none');
  await expect
    .poll(async () => (await styleOf(middleSlide)).opacity)
    .toBeLessThan(0.7);
  const inactiveStyle = await styleOf(middleSlide);
  expect(inactiveStyle.opacity).toBeGreaterThan(0.5);
  expect(inactiveStyle.transform).toContain('0.93');
  expect(inactiveStyle.filter).toContain('saturate');
  const inactiveComments = await styleOf(middleSlide.locator('.stories-comments'));
  expect(inactiveComments.opacity).toBe(0);
  expect(inactiveComments.pointerEvents).toBe('none');
  expect((await styleOf(middleSlide.locator('.alt-block'))).opacity).toBe(0);
  expect((await styleOf(middleSlide.locator('.comment-bar'))).opacity).toBe(0);
  const activeComments = await styleOf(firstSlide.locator('.stories-comments'));
  expect(activeComments.opacity).toBe(1);
  expect(activeComments.pointerEvents).toBe('auto');
  expect((await styleOf(firstSlide.locator('.alt-block'))).opacity).toBe(1);

  // First slide: next arrow points at slide 2, prev is withheld (clamped);
  // the real next slide is partially visible past the right edge.
  await expect(carousel.locator('a.expanded-arrow--prev')).toBeHidden();
  await expect(carousel.locator('a.expanded-arrow--next')).toBeVisible();
  await expect(carousel.locator('a.expanded-arrow--next')).toHaveAttribute(
    'href',
    `#${secondId ?? ''}`,
  );
  const nextNeighborBox = await cardBox(middleSlide);
  expect(nextNeighborBox.x).toBeGreaterThan(firstCard.x + firstCard.width);
  expect(nextNeighborBox.x).toBeLessThan(1440);
  expect(nextNeighborBox.x + nextNeighborBox.width).toBeGreaterThan(1440);
  expect(await duplicateDomIds(page)).toEqual([]);
  await noOverflow();

  // Clicking the inactive neighbor focuses it: it centers and becomes active
  // with both arrows now pointing at its clamped neighbors, and both real
  // adjacent slides are visible on the left/right of the track.
  await page.mouse.click(1300, 300);
  await expect(middleSlide).toHaveAttribute('data-active', 'true');
  await expect(middleSlide).toHaveClass(/expanded-slide--active/);
  await expectSlideCentered(page, middleSlide);
  await expect.poll(async () => Math.round((await cardBox(middleSlide)).width)).toBe(920);
  await expect(page).toHaveURL(new RegExp(`#${secondId ?? ''}$`));
  await expect.poll(async () => (await styleOf(middleSlide)).opacity).toBe(1);
  const middleCard = await cardBox(middleSlide);
  expect(Math.round(middleCard.x)).toBe(260);
  await expect(carousel.locator('a.expanded-arrow--prev')).toBeVisible();
  await expect(carousel.locator('a.expanded-arrow--prev')).toHaveAttribute(
    'href',
    `#${firstId ?? ''}`,
  );
  await expect(carousel.locator('a.expanded-arrow--next')).toBeVisible();
  await expect(carousel.locator('a.expanded-arrow--next')).toHaveAttribute(
    'href',
    `#${thirdId ?? ''}`,
  );
  const leftNeighbor = await cardBox(firstSlide);
  const rightNeighbor = await cardBox(thirdSlide);
  expect(leftNeighbor.x).toBeLessThan(0);
  expect(leftNeighbor.x + leftNeighbor.width).toBeGreaterThan(0);
  expect(leftNeighbor.x + leftNeighbor.width).toBeLessThan(middleCard.x);
  expect(rightNeighbor.x).toBeGreaterThan(middleCard.x + middleCard.width);
  expect(rightNeighbor.x).toBeLessThan(1440);
  expect(rightNeighbor.x + rightNeighbor.width).toBeGreaterThan(1440);
  expect(await duplicateDomIds(page)).toEqual([]);
  await noOverflow();

  // Native scroll focus: scrolling the track to the end focuses the last
  // slide and clamps the next arrow off.
  await track.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect(lastSlide).toHaveAttribute('data-active', 'true');
  await expectSlideCentered(page, lastSlide);
  await expect(page).toHaveURL(new RegExp(`#${lastId ?? ''}$`));
  await expect(carousel.locator('a.expanded-arrow--next')).toBeHidden();
  await expect(carousel.locator('a.expanded-arrow--prev')).toBeVisible();
  await expect(carousel.locator('a.expanded-arrow--prev')).toHaveAttribute(
    'href',
    `#${secondToLastId ?? ''}`,
  );

  // Keyboard arrows step to the previous slide and back to the last (mutual)
  // slide, which has a live comment bar. Clicking that active card expands
  // to nearly the whole 1440x900 viewport with the comment pill bar still
  // visible below it.
  await page.keyboard.press('ArrowLeft');
  await expect(secondToLastSlide).toHaveAttribute('data-active', 'true');
  await expectSlideCentered(page, secondToLastSlide);
  await page.keyboard.press('ArrowRight');
  await expect(lastSlide).toHaveAttribute('data-active', 'true');
  await expectSlideCentered(page, lastSlide);
  await page.mouse.click(720, 404);
  await expect(carousel).toHaveAttribute('data-fullscreen', 'true');
  await expect
    .poll(async () => {
      const box = await cardBox(lastSlide);
      return box.width > 1100 && box.height > 700;
    })
    .toBe(true);
  await expect.poll(async () => Math.round((await cardBox(lastSlide)).width)).toBe(1320);
  await expect.poll(async () => Math.round((await cardBox(lastSlide)).height)).toBe(780);
  const fullscreenCard = await cardBox(lastSlide);
  expect(Math.round(fullscreenCard.x)).toBe(60);
  expect(Math.round(fullscreenCard.y)).toBe(16);
  const fullscreenBar = lastSlide.locator('.comment-bar');
  await expect(fullscreenBar).toBeVisible();
  const fullscreenBarBox = await fullscreenBar.boundingBox();
  expect(fullscreenBarBox).not.toBeNull();
  if (fullscreenBarBox) {
    expect(fullscreenBarBox.y + fullscreenBarBox.height).toBeLessThanOrEqual(900);
    expect(Math.round(fullscreenBarBox.width)).toBe(1320);
  }
  await expect(lastSlide.locator('.stories-comments')).toBeVisible();
  await expect(lastSlide.locator('.alt-block')).toBeVisible();
  await expect(lastSlide.locator('.expanded-collapse')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exit fullscreen' })).toBeVisible();
  await noOverflow();

  // Escape restores the continuous track cleanly.
  await page.keyboard.press('Escape');
  await expect(carousel).toHaveAttribute('data-fullscreen', 'false');
  await expect.poll(async () => Math.round((await cardBox(lastSlide)).width)).toBe(920);
  await expect.poll(async () => Math.round((await cardBox(lastSlide)).height)).toBe(584);
  const restoredCard = await cardBox(lastSlide);
  expect(Math.round(restoredCard.x)).toBe(260);
  expect(Math.round(restoredCard.y)).toBe(112);
  await expectSlideCentered(page, lastSlide);
  await expect(carousel.locator('a.expanded-arrow--next')).toBeHidden();
  await expect(carousel.locator('a.expanded-arrow--prev')).toBeVisible();
  await expect(lastSlide.locator('.expanded-collapse')).toBeHidden();
  expect(await duplicateDomIds(page)).toEqual([]);
  await noOverflow();

  // Click-to-expand again and restore with the collapse button.
  await page.mouse.click(720, 404);
  await expect(carousel).toHaveAttribute('data-fullscreen', 'true');
  await expect
    .poll(async () => {
      const box = await cardBox(lastSlide);
      return box.width > 1100 && box.height > 700;
    })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit fullscreen' }).click();
  await expect(carousel).toHaveAttribute('data-fullscreen', 'false');
  await expectSlideCentered(page, lastSlide);
  await expect.poll(async () => Math.round((await cardBox(lastSlide)).width)).toBe(920);
  await noOverflow();

  // Desktop rail cards keep the lighter elevation.desktop.card shadow.
  await page.goto('/stories');
  const rail = page.getByRole('region', { name: 'Active stories' });
  await expect(rail).toBeVisible();
  const railShadow = await rail
    .locator('a.story-card')
    .first()
    .evaluate((el) => getComputedStyle(el).boxShadow);
  expect(railShadow).toContain('0px 6px 16px');
  expect(railShadow).toContain('rgba(87, 82, 121, 0.1)');

  // Mobile 390 expanded is the D18 near-full-height photo detent: 374x828 at
  // (8,8), no horizontal overflow and no desktop dimming.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/stories?story=${encodeURIComponent(firstKey ?? '')}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const mobileSlide = page.locator('.expanded-slide--selected');
  await expect(mobileSlide).toHaveAttribute('data-active', 'true');
  await expectSlideCentered(page, mobileSlide);
  const mobileCard = await cardBox(mobileSlide);
  expect(Math.round(mobileCard.x)).toBe(8);
  expect(Math.round(mobileCard.y)).toBe(8);
  expect(Math.round(mobileCard.width)).toBe(374);
  expect(Math.round(mobileCard.height)).toBe(828);
  expect((await styleOf(mobileSlide)).opacity).toBe(1);
  expect(await page.locator('.expanded-peeks').count()).toBe(0);
  expect(await page.locator('.expanded-peek').count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
