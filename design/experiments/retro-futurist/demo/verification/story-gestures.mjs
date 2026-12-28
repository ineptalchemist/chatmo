import { chromium } from '../../../../../node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/nix/store/nfgw7q4h5kawqkh1jz51km3mpiibcdqa-chromium-159.0.8154.107/bin/chromium',
  args: ['--no-sandbox'],
});

const url = 'http://127.0.0.1:4173/design/experiments/retro-futurist/demo/#stories';
const sleep = (page, ms) => page.waitForTimeout(ms);

async function mouseSwipe(page, start, end, steps = 10) {
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let index = 1; index <= steps; index += 1) {
    await page.mouse.move(
      start.x + ((end.x - start.x) * index) / steps,
      start.y + ((end.y - start.y) * index) / steps,
    );
  }
  await page.mouse.up();
}

async function touchSwipe(client, start, end, steps = 10) {
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: start.x, y: start.y, id: 1, radiusX: 2, radiusY: 2, force: 1 }],
  });
  for (let index = 1; index <= steps; index += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{
        x: start.x + ((end.x - start.x) * index) / steps,
        y: start.y + ((end.y - start.y) * index) / steps,
        id: 1,
        radiusX: 2,
        radiusY: 2,
        force: 1,
      }],
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const results = [];
try {
  for (const viewport of [
    { width: 320, height: 844 },
    { width: 390, height: 844 },
    { width: 720, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#story-1').click();
    await sleep(page, 560);
    await page.locator('#expanded-story-comments').click();
    await sleep(page, 430);

    const chat = await page.evaluate(() => {
      const deck = document.querySelector('#expanded-story-deck');
      const card = document.querySelector('#expanded-story-card').getBoundingClientRect();
      const panel = document.querySelector('#expanded-story-chat').getBoundingClientRect();
      const composer = document.querySelector('#expanded-story-chat-form').getBoundingClientRect();
      return {
        open: deck.dataset.chatOpen,
        ariaHidden: document.querySelector('#expanded-story-chat').getAttribute('aria-hidden'),
        inert: document.querySelector('#expanded-story-chat').inert,
        items: document.querySelectorAll('.story-viewer__chat-item').length,
        focusClass: document.activeElement?.className,
        deck: deck.getBoundingClientRect().toJSON(),
        card: card.toJSON(),
        panel: panel.toJSON(),
        composer: composer.toJSON(),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    assert.equal(chat.open, 'true');
    assert.equal(chat.ariaHidden, 'false');
    assert.equal(chat.inert, false);
    assert.equal(chat.items, 3);
    assert.match(chat.focusClass, /story-viewer__chat-close/);
    assert.equal(chat.overflow, 0);
    assert.ok(chat.deck.left >= 0 && chat.deck.right <= viewport.width);
    assert.ok(chat.panel.top >= chat.deck.top && chat.panel.bottom <= chat.deck.bottom + 1);
    assert.ok(chat.composer.bottom <= chat.panel.bottom + 1);

    await page.locator('.story-viewer__chat-close').click();
    await sleep(page, 430);
    assert.equal(await page.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'false');
    assert.deepEqual(errors, []);
    results.push({ viewport: `${viewport.width}x${viewport.height}`, chat });
    await page.close();
  }

  const desktopPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const desktopErrors = [];
  desktopPage.on('pageerror', (error) => desktopErrors.push(`pageerror: ${error.message}`));
  desktopPage.on('console', (message) => {
    if (message.type() === 'error') desktopErrors.push(`console: ${message.text()}`);
  });
  await desktopPage.goto(url);
  await desktopPage.locator('#story-1').click();
  await sleep(desktopPage, 560);
  await desktopPage.evaluate(() => {
    window.__desktopActions = [];
    document.addEventListener('chatmo:blueprint-action', (event) => window.__desktopActions.push(event.detail));
  });
  let desktopCard = await desktopPage.locator('#expanded-story-card').boundingBox();
  await mouseSwipe(
    desktopPage,
    { x: desktopCard.x + desktopCard.width * .78, y: desktopCard.y + desktopCard.height * .45 },
    { x: desktopCard.x + desktopCard.width * .18, y: desktopCard.y + desktopCard.height * .45 },
  );
  await sleep(desktopPage, 120);
  assert.equal(await desktopPage.locator('#expanded-story-position').textContent(), '1 / 7');

  desktopCard = await desktopPage.locator('#expanded-story-card').boundingBox();
  await desktopPage.mouse.move(desktopCard.x + desktopCard.width * .6, desktopCard.y + desktopCard.height * .45);
  await desktopPage.mouse.wheel(180, 0);
  await sleep(desktopPage, 420);
  assert.equal(await desktopPage.locator('#expanded-story-position').textContent(), '2 / 7');

  desktopCard = await desktopPage.locator('#expanded-story-card').boundingBox();
  await desktopPage.mouse.move(desktopCard.x + desktopCard.width * .6, desktopCard.y + desktopCard.height * .45);
  await desktopPage.keyboard.down('Shift');
  await desktopPage.mouse.wheel(0, 180);
  await desktopPage.keyboard.up('Shift');
  await sleep(desktopPage, 420);
  assert.equal(await desktopPage.locator('#expanded-story-position').textContent(), '3 / 7');

  desktopCard = await desktopPage.locator('#expanded-story-card').boundingBox();
  await desktopPage.mouse.move(desktopCard.x + desktopCard.width * .6, desktopCard.y + desktopCard.height * .45);
  await desktopPage.mouse.wheel(0, 150);
  await sleep(desktopPage, 420);
  assert.equal(await desktopPage.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'true');
  await desktopPage.locator('#expanded-story-chat-list').focus();
  await desktopPage.keyboard.press('ArrowDown');
  assert.equal(await desktopPage.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'true');
  const chatWheel = await desktopPage.locator('#expanded-story-chat-list').evaluate((list) => {
    const event = new WheelEvent('wheel', { deltaY: -120, cancelable: true, bubbles: true });
    list.dispatchEvent(event);
    return {
      prevented: event.defaultPrevented,
      chat: document.querySelector('#expanded-story-deck').dataset.chatOpen,
    };
  });
  assert.deepEqual(chatWheel, { prevented: false, chat: 'true' });

  desktopCard = await desktopPage.locator('#expanded-story-card').boundingBox();
  await desktopPage.mouse.move(desktopCard.x + desktopCard.width * .6, desktopCard.y + desktopCard.height * .5);
  await desktopPage.mouse.wheel(0, -150);
  await sleep(desktopPage, 420);
  assert.equal(await desktopPage.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'false');

  const lineWheel = await desktopPage.evaluate(() => {
    const card = document.querySelector('#expanded-story-card');
    const event = new WheelEvent('wheel', {
      deltaMode: 1,
      deltaY: 3,
      cancelable: true,
      bubbles: true,
    });
    card.dispatchEvent(event);
    return { prevented: event.defaultPrevented, chat: document.querySelector('#expanded-story-deck').dataset.chatOpen };
  });
  assert.deepEqual(lineWheel, { prevented: true, chat: 'true' });
  await sleep(desktopPage, 420);
  await desktopPage.locator('#expanded-story-comments').click();
  await sleep(desktopPage, 420);

  const pinch = await desktopPage.evaluate(() => {
    const card = document.querySelector('#expanded-story-card');
    const event = new WheelEvent('wheel', {
      deltaMode: 0,
      deltaY: 120,
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    card.dispatchEvent(event);
    return { prevented: event.defaultPrevented, chat: document.querySelector('#expanded-story-deck').dataset.chatOpen };
  });
  assert.deepEqual(pinch, { prevented: false, chat: 'false' });

  const desktopActions = await desktopPage.evaluate(() => window.__desktopActions.map(({ action }) => action));
  assert.equal(desktopActions.filter((action) => action === 'story.expand.wheel').length, 2);
  assert.deepEqual(desktopErrors, []);
  results.push({ viewport: '1440x900 mouse + touchpad', wheelActions: desktopActions.filter((action) => action.includes('wheel') || action.includes('chat')), errors: 0 });
  await desktopPage.close();

  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    window.__gestureActions = [];
    document.addEventListener('chatmo:blueprint-action', (event) => window.__gestureActions.push(event.detail));
  });
  await page.locator('#story-1').click();
  await sleep(page, 560);

  let card = await page.locator('#expanded-story-card').boundingBox();
  await mouseSwipe(
    page,
    { x: card.x + card.width * .78, y: card.y + card.height * .42 },
    { x: card.x + card.width * .18, y: card.y + card.height * .42 },
  );
  await sleep(page, 120);
  assert.equal(await page.locator('#expanded-story-position').textContent(), '1 / 7');
  assert.equal(await page.evaluate(() => document.querySelector('#expanded-story-deck').style.getPropertyValue('--viewer-drag-x')), '');

  const client = await page.context().newCDPSession(page);
  card = await page.locator('#expanded-story-card').boundingBox();
  await touchSwipe(
    client,
    { x: card.x + card.width * .78, y: card.y + card.height * .42 },
    { x: card.x + card.width * .18, y: card.y + card.height * .42 },
  );
  await sleep(page, 520);
  assert.equal(await page.locator('#expanded-story-position').textContent(), '2 / 7');
  assert.equal(await page.locator('#expanded-story-title').textContent(), 'sol');

  card = await page.locator('#expanded-story-card').boundingBox();
  await touchSwipe(
    client,
    { x: card.x + card.width * .18, y: card.y + card.height * .42 },
    { x: card.x + card.width * .78, y: card.y + card.height * .42 },
  );
  await sleep(page, 520);
  assert.equal(await page.locator('#expanded-story-position').textContent(), '1 / 7');

  card = await page.locator('#expanded-story-card').boundingBox();
  await touchSwipe(
    client,
    { x: card.x + card.width * .18, y: card.y + card.height * .42 },
    { x: card.x + card.width * .78, y: card.y + card.height * .42 },
  );
  await sleep(page, 450);
  assert.equal(await page.locator('#expanded-story-position').textContent(), '1 / 7');

  card = await page.locator('#expanded-story-card').boundingBox();
  await touchSwipe(
    client,
    { x: card.x + card.width * .52, y: card.y + card.height * .68 },
    { x: card.x + card.width * .52, y: card.y + card.height * .38 },
  );
  await sleep(page, 450);
  assert.equal(await page.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'true');
  assert.equal(await page.locator('.story-viewer__chat-item').count(), 3);

  let deck = await page.locator('#expanded-story-deck').boundingBox();
  await touchSwipe(
    client,
    { x: deck.x + deck.width * .52, y: deck.y + deck.height * .24 },
    { x: deck.x + deck.width * .52, y: deck.y + deck.height * .52 },
  );
  await sleep(page, 450);
  assert.equal(await page.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'false');

  card = await page.locator('#expanded-story-card').boundingBox();
  await touchSwipe(
    client,
    { x: card.x + card.width * .52, y: card.y + card.height * .68 },
    { x: card.x + card.width * .52, y: card.y + card.height * .38 },
  );
  await sleep(page, 450);
  assert.equal(await page.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'true');

  deck = await page.locator('#expanded-story-deck').boundingBox();
  await touchSwipe(
    client,
    { x: deck.x + deck.width * .78, y: deck.y + deck.height * .22 },
    { x: deck.x + deck.width * .18, y: deck.y + deck.height * .22 },
  );
  await sleep(page, 520);
  assert.equal(await page.locator('#expanded-story-position').textContent(), '2 / 7');
  assert.equal(await page.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'false');

  await page.keyboard.press('ArrowUp');
  await sleep(page, 430);
  assert.equal(await page.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'true');
  assert.match(await page.evaluate(() => document.activeElement?.className), /story-viewer__chat-close/);
  await page.keyboard.press('ArrowDown');
  await sleep(page, 430);
  assert.equal(await page.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'false');

  await page.locator('#expanded-story-comments').click();
  await sleep(page, 430);
  await page.locator('#expanded-story-reply').fill('this feels like a gentle transition');
  await page.keyboard.press('Enter');
  const submit = await page.evaluate(() => window.__gestureActions.findLast(({ action }) => action === 'story.comment.submit'));
  assert.equal(submit.storyId, 'story-2');
  assert.equal(submit.text, 'this feels like a gentle transition');
  await page.keyboard.press('Escape');
  await sleep(page, 430);
  assert.equal(await page.locator('#story-viewer').evaluate((dialog) => dialog.open), true);
  assert.equal(await page.locator('#expanded-story-deck').getAttribute('data-chat-open'), 'false');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#story-viewer').open);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'story-2');

  const actions = await page.evaluate(() => window.__gestureActions.map(({ action }) => action));
  assert.ok(actions.includes('story.expand.swipe'));
  assert.ok(actions.includes('story.chat.open'));
  assert.ok(actions.includes('story.chat.close'));
  assert.ok(actions.includes('story.comment.submit'));
  assert.deepEqual(errors, []);
  results.push({ viewport: '390x844 touch', swipeActions: actions.filter((action) => action.includes('swipe') || action.includes('chat')), errors: 0 });
  await page.close();

  const reducedPage = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    hasTouch: true,
    isMobile: true,
  });
  await reducedPage.goto(url);
  await reducedPage.locator('#story-1').click();
  await reducedPage.waitForTimeout(20);
  const reducedClient = await reducedPage.context().newCDPSession(reducedPage);
  const reducedCard = await reducedPage.locator('#expanded-story-card').boundingBox();
  await touchSwipe(
    reducedClient,
    { x: reducedCard.x + reducedCard.width * .75, y: reducedCard.y + reducedCard.height * .45 },
    { x: reducedCard.x + reducedCard.width * .2, y: reducedCard.y + reducedCard.height * .45 },
  );
  await reducedPage.waitForTimeout(40);
  assert.equal(await reducedPage.locator('#expanded-story-position').textContent(), '2 / 7');
  const running = await reducedPage.evaluate(() => document.querySelector('#story-viewer').getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length);
  assert.equal(running, 0);
  results.push({ viewport: '390x844 reduced-motion', runningAnimations: running });

  console.log(JSON.stringify({ ok: true, results }, null, 2));
} finally {
  await browser.close();
}
