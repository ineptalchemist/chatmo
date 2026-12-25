// Desktop expanded story chat panel at 1440x900: geometry, grouping, inner
// scroll, bubble contrast and the empty room, driven by /dev/stories.
import { test, expect } from '@playwright/test';
import { compositeRgb, contrastRatio, duplicateDomIds } from './helpers';

test('desktop expanded chat room panel keeps 1440x900 geometry, grouping and AA', async ({
  page,
}) => {
  const near = (actual: number, expected: number, label: string, tolerance = 1) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/dev/stories?screen=desktop-expanded', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  const slide = page.locator('.expanded-slide--selected');
  const card = slide.locator('.story-card--expanded');
  const panel = slide.locator('.stories-comments--overlay');
  await expect(card).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(page.locator('.topbar')).toBeVisible();

  const cardBox = await card.boundingBox();
  const panelBox = await panel.boundingBox();
  const barBox = await slide.locator('.comment-bar').boundingBox();
  const pillBox = await slide.locator('.time-pill').boundingBox();
  expect(cardBox).not.toBeNull();
  expect(panelBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  expect(pillBox).not.toBeNull();
  if (cardBox && panelBox && barBox && pillBox) {
    near(cardBox.x, 260, 'desktop card x', 1);
    near(cardBox.y, 112, 'desktop card y', 1);
    near(cardBox.width, 920, 'desktop card w', 1);
    near(cardBox.height, 584, 'desktop card h', 1);
    near(panelBox.width, 320, 'desktop panel w', 0.5);
    near(panelBox.height, 220, 'desktop panel max height', 1);
    near(cardBox.x + cardBox.width - (panelBox.x + panelBox.width), 24, 'panel right inset', 0.5);
    near(cardBox.y + cardBox.height - (panelBox.y + panelBox.height), 20, 'panel bottom inset', 0.5);
    near(barBox.x, 260, 'desktop bar x', 1);
    near(barBox.y, 716, 'desktop bar y', 1);
    near(barBox.width, 920, 'desktop bar w', 1);
    near(barBox.height, 64, 'desktop bar h', 1);
    expect(pillBox.x + pillBox.width, 'compact pill top-right').toBeGreaterThan(cardBox.x + cardBox.width - 120);
    expect(pillBox.y, 'pill top inset').toBeGreaterThan(cardBox.y);
  }
  await expect(slide.locator('.photo-close')).toHaveCSS('display', 'none');
  await expect(slide.locator('.chat-handle')).toHaveCSS('display', 'none');
  await expect(slide.locator('.expanded-collapse')).toHaveCSS('display', 'none');
  await expect(slide.locator('.time-pill')).toHaveText('3h');
  await expect(slide.locator('.time-pill')).not.toContainText('left');

  // Chat room echo: story chat header/count, 8 messages, 6 group starts + 2
  // continuation bubbles, relative times and datetime attributes.
  await expect(panel.locator('.sheet-title')).toContainText('story chat');
  await expect(panel.locator('.sheet-title')).toHaveCSS('text-transform', 'uppercase');
  await expect(panel.locator('.sheet-title svg')).toHaveCount(1);
  await expect(panel.locator('.sheet-count')).toHaveText('8 messages');
  await expect(panel.locator('.sheet-grip')).toHaveCSS('display', 'none');
  await expect(panel.locator('.sheet-collapse')).toHaveCSS('display', 'none');
  const rows = await panel.locator('.comment-row').evaluateAll((els) =>
    els.map((el) => ({
      cls: el.className,
      hasMeta: !!el.querySelector('.comment-meta'),
      hasAvatar: !!el.querySelector('.comment-avatar'),
      hasSpacer: !!el.querySelector('.comment-avatar-spacer'),
      name: el.querySelector('.comment-name')?.textContent ?? null,
      time: el.querySelector('.comment-time')?.textContent ?? null,
      datetime: el.querySelector('.comment-time')?.getAttribute('datetime') ?? null,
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
  const panelState = await panel.evaluate((el) => {
    const cs = getComputedStyle(el);
    const scroll = el.querySelector<HTMLElement>('.chat-scroll');
    return {
      overflowY: cs.overflowY,
      maxHeight: cs.maxHeight,
      background: cs.backgroundColor,
      borderRadius: cs.borderRadius,
      chatOverflowY: scroll ? getComputedStyle(scroll).overflowY : null,
      chatOverscroll: scroll ? getComputedStyle(scroll).overscrollBehavior : null,
      clientHeight: scroll?.clientHeight ?? 0,
      scrollHeight: scroll?.scrollHeight ?? 0,
    };
  });
  expect(panelState.overflowY).toBe('hidden');
  expect(panelState.maxHeight).toBe('220px');
  expect(panelState.background).toBe('rgba(25, 23, 36, 0.72)');
  expect(panelState.borderRadius).toBe('20px');
  expect(panelState.chatOverflowY).toBe('auto');
  expect(panelState.chatOverscroll).toBe('contain');
  expect(panelState.scrollHeight).toBeGreaterThan(panelState.clientHeight);
  // Inner scroll works inside the 220px cap.
  await panel.locator('.chat-scroll').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(() => panel.locator('.chat-scroll').evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);

  // Bubble AA: transparent fill + hairline outline over the 72% panel; fixed
  // light text passes 4.5:1 over the worst-case pure-white photo.
  const bubbleStyles = await panel.locator('.chat-bubble').evaluateAll((els) =>
    els.map((el) => {
      const cs = getComputedStyle(el);
      return {
        background: cs.backgroundColor,
        border: cs.borderTopColor,
        color: cs.color,
      };
    }),
  );
  expect(bubbleStyles.length).toBe(8);
  for (const style of bubbleStyles) {
    expect(style.background).toBe('rgba(0, 0, 0, 0)');
    expect(style.border).toBe('rgba(255, 250, 243, 0.28)');
    expect(style.color).toBe('rgb(255, 250, 243)');
  }
  const panelRgb = [25, 23, 36] as [number, number, number];
  const textRgb = [255, 250, 243] as [number, number, number];
  const overWhite = compositeRgb(panelRgb, 0.72, [255, 255, 255]);
  const ratio = contrastRatio(textRgb, overWhite);
  expect(ratio).toBeGreaterThanOrEqual(4.5);
  expect(Number(ratio.toFixed(2))).toBe(6.76);
  expect(await duplicateDomIds(page)).toEqual([]);

  // Empty desktop chat panel uses the same shared copy and stays anchored.
  await page.goto('/dev/stories?screen=desktop-expanded-empty', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const emptySlide = page.locator('.expanded-slide--selected');
  await expect(emptySlide).toHaveAttribute('data-story-key', /theo/);
  const emptyPanel = emptySlide.locator('.stories-comments--overlay');
  await expect(emptyPanel).toBeVisible();
  await expect(emptyPanel.locator('.sheet-count')).toHaveText('0 messages');
  await expect(emptyPanel.locator('.chat-empty-title')).toHaveText('no messages yet');
  await expect(emptyPanel.locator('.chat-empty-body')).toHaveText(
    'start the chat — say something nice.',
  );
  await expect(emptyPanel.locator('.comments-list')).toHaveCount(0);
  const emptyCardBox = await emptySlide.locator('.story-card--expanded').boundingBox();
  const emptyPanelBox = await emptyPanel.boundingBox();
  expect(emptyCardBox).not.toBeNull();
  expect(emptyPanelBox).not.toBeNull();
  if (emptyCardBox && emptyPanelBox) {
    near(emptyPanelBox.width, 320, 'empty panel w', 0.5);
    expect(emptyPanelBox.height, 'empty panel capped').toBeLessThanOrEqual(220.5);
    near(emptyCardBox.x + emptyCardBox.width - (emptyPanelBox.x + emptyPanelBox.width), 24, 'empty panel right', 0.5);
    near(emptyCardBox.y + emptyCardBox.height - (emptyPanelBox.y + emptyPanelBox.height), 20, 'empty panel bottom', 0.5);
  }
  await expect(emptySlide.locator('.comment-input')).toBeVisible();
});
