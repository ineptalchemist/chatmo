import { chromium } from '../../../../../node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/nix/store/nfgw7q4h5kawqkh1jz51km3mpiibcdqa-chromium-159.0.8154.107/bin/chromium',
  args: ['--no-sandbox'],
});

const viewports = [
  { width: 320, height: 844 },
  { width: 390, height: 844 },
  { width: 720, height: 900 },
  { width: 1440, height: 900 },
];

const results = [];
try {
  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });
    await page.goto('http://127.0.0.1:4173/design/experiments/retro-futurist/demo/#stories');
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      window.__storyActions = [];
      document.addEventListener('chatmo:blueprint-action', (event) => window.__storyActions.push(event.detail));
    });

    await page.locator('#story-1').click();
    await page.waitForTimeout(560);

    const opened = await page.evaluate(() => {
      const dialog = document.querySelector('#story-viewer');
      const card = document.querySelector('#expanded-story-card');
      const rect = card.getBoundingClientRect();
      return {
        open: dialog.open,
        title: document.querySelector('#expanded-story-title').textContent,
        scene: document.querySelector('#expanded-story-scene .scene')?.className,
        position: document.querySelector('#expanded-story-position').textContent,
        previousDisabled: document.querySelector('.story-viewer__arrow--previous').disabled,
        nextDisabled: document.querySelector('.story-viewer__arrow--next').disabled,
        activeId: document.querySelector('.story[aria-current="true"]')?.id,
        focusClass: document.activeElement?.className,
        bodyLocked: document.body.classList.contains('story-viewer-open'),
        overflow: document.documentElement.scrollWidth - innerWidth,
        card: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      };
    });
    assert.equal(opened.open, true);
    assert.equal(opened.title, 'maya');
    assert.match(opened.scene, /scene--one/);
    assert.equal(opened.position, '1 / 7');
    assert.equal(opened.previousDisabled, true);
    assert.equal(opened.nextDisabled, false);
    assert.equal(opened.activeId, 'story-1');
    assert.match(opened.focusClass, /story-viewer__close/);
    assert.equal(opened.bodyLocked, true);
    assert.equal(opened.overflow, 0);
    assert.ok(opened.card.left >= 0 && opened.card.top >= 0 && opened.card.right <= viewport.width && opened.card.bottom <= viewport.height);

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(280);
    assert.equal(await page.locator('#expanded-story-position').textContent(), '2 / 7');
    assert.equal(await page.locator('#expanded-story-title').textContent(), 'sol');
    assert.equal(await page.locator('.story[aria-current="true"]').getAttribute('id'), 'story-2');

    await page.locator('.story-viewer__arrow--next').click();
    await page.waitForTimeout(280);
    assert.equal(await page.locator('#expanded-story-position').textContent(), '3 / 7');

    await page.locator('[data-expanded-index="6"]').click();
    await page.waitForTimeout(280);
    assert.equal(await page.locator('#expanded-story-position').textContent(), '7 / 7');
    assert.equal(await page.locator('#expanded-story-title').textContent(), 'aya');
    assert.equal(await page.locator('.story-viewer__arrow--next').isDisabled(), true);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#expanded-story-position').textContent(), '7 / 7');
    await page.locator('#expanded-story-comments').click();
    const commentsOpen = await page.evaluate(() => ({
      open: document.querySelector('#story-viewer').open,
      event: window.__storyActions.findLast(({ action }) => action === 'story.comments'),
    }));
    assert.equal(commentsOpen.open, true);
    assert.equal(commentsOpen.event.storyId, 'story-7');
    assert.equal(commentsOpen.event.comments, 6);

    await page.locator('.story-viewer__close').click();
    await page.waitForFunction(() => !document.querySelector('#story-viewer').open);
    const closed = await page.evaluate(() => ({
      open: document.querySelector('#story-viewer').open,
      focusId: document.activeElement?.id,
      hash: location.hash,
      bodyLocked: document.body.classList.contains('story-viewer-open'),
      actions: window.__storyActions.map(({ action }) => action),
    }));
    assert.equal(closed.open, false);
    assert.equal(closed.focusId, 'story-7');
    assert.equal(closed.hash, '#stories');
    assert.equal(closed.bodyLocked, false);
    assert.ok(closed.actions.includes('story.open'));
    assert.ok(closed.actions.includes('story.expand'));
    assert.ok(closed.actions.includes('story.expand.select'));
    assert.ok(closed.actions.includes('story.collapse'));

    await page.locator('#story-7').click();
    await page.waitForTimeout(560);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#story-viewer').open);
    assert.equal(await page.locator('#story-viewer').evaluate((dialog) => dialog.open), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'story-7');

    await page.locator('#story-7').click();
    await page.waitForTimeout(560);
    await page.mouse.click(1, 1);
    await page.waitForFunction(() => !document.querySelector('#story-viewer').open);
    assert.equal(await page.locator('#story-viewer').evaluate((dialog) => dialog.open), false);

    assert.deepEqual(errors, []);
    results.push({ viewport: `${viewport.width}x${viewport.height}`, card: opened.card, errors: errors.length });
    await page.close();
  }

  const reducedPage = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await reducedPage.goto('http://127.0.0.1:4173/design/experiments/retro-futurist/demo/#stories');
  await reducedPage.evaluate(() => document.fonts.ready);
  await reducedPage.locator('#story-1').click();
  await reducedPage.waitForTimeout(40);
  const reduced = await reducedPage.evaluate(() => ({
    open: document.querySelector('#story-viewer').open,
    running: document.querySelector('#story-viewer').getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length,
    preference: document.documentElement.dataset.reducedMotion,
  }));
  assert.equal(reduced.open, true);
  assert.equal(reduced.running, 0);
  assert.equal(reduced.preference, 'true');
  await reducedPage.keyboard.press('Escape');
  await reducedPage.waitForFunction(() => !document.querySelector('#story-viewer').open);
  assert.equal(await reducedPage.locator('#story-viewer').evaluate((dialog) => dialog.open), false);
  results.push({ viewport: '390x844 reduced-motion', runningAnimations: reduced.running });

  console.log(JSON.stringify({ ok: true, results }, null, 2));
} finally {
  await browser.close();
}
