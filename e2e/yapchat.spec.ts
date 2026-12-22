import { test, expect, type Locator, type Page } from '@playwright/test';

const ORIGIN = process.env.YAPCHAT_ORIGIN ?? 'https://yapchat.localtest.me';
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
  'base64',
);

interface Member {
  handle: string;
  did: string;
  password: string;
}

function fixtureMembers(): Record<string, Member> {
  const raw = process.env.YAPCHAT_E2E_MEMBERS;
  if (!raw) throw new Error('YAPCHAT_E2E_MEMBERS is not set: globalSetup did not run');
  const list = JSON.parse(raw) as Member[];
  const out: Record<string, Member> = {};
  for (const m of list) out[m.handle.replace(/\.test$/, '')] = m;
  return out;
}

async function signIn(page: Page, who = 'alice') {
  const member = fixtureMembers()[who];
  if (!member) throw new Error(`unknown e2e member ${who}`);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.locator('input[name=handle]').fill(member.did);
  await page.locator('form[action="/login"] button[type=submit]').click();

  const identifier = page.locator('input[name=identifier]');
  await expect(identifier).toBeVisible({ timeout: 30_000 });
  if (await identifier.isEditable()) await identifier.fill(member.did);
  await page.locator('input[name=password]').fill(member.password);
  await page.getByRole('button', { name: /^sign in$/i }).click();

  const trust = page.locator('input[type=checkbox]');
  const authorize = page.getByRole('button', { name: /authorize/i });
  await expect(authorize).toBeVisible({ timeout: 30_000 });
  if (await trust.count()) await trust.first().check();
  await expect(authorize).toBeEnabled({ timeout: 30_000 });
  await authorize.click();

  await page.waitForURL((url) => url.origin === ORIGIN && url.pathname === '/stories', {
    timeout: 30_000,
  });
}

async function horizontalCenterDelta(page: Page, target: Locator): Promise<number> {
  const box = await target.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) return Number.POSITIVE_INFINITY;
  return Math.abs(box.x + box.width / 2 - viewport.width / 2);
}

async function expectSlideCentered(page: Page, slide: Locator): Promise<void> {
  const card = slide.locator('.story-card--expanded');
  await expect(card).toBeVisible();
  await expect.poll(() => horizontalCenterDelta(page, card)).toBeLessThan(2);
}

async function duplicateDomIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id);
    return Array.from(new Set(ids.filter((id, index) => ids.indexOf(id) !== index)));
  });
}

async function signOut(page: Page) {
  // /stories is a bare full-screen shell with no Base Nav; sign-out lives in
  // the /friends chrome, reached from the stories dock.
  if (new URL(page.url()).pathname !== '/friends') {
    const dockFriends = page
      .getByRole('navigation', { name: 'Stories navigation' })
      .getByRole('link', { name: 'friends' });
    if (await dockFriends.count()) await dockFriends.click();
    else await page.goto('/friends');
    await expect(page).toHaveURL(`${ORIGIN}/friends`);
  }
  await expect(page.getByRole('heading', { name: 'Friends', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

test('signed-out visit redirects to /', async ({ page }) => {
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('form[action="/login"]')).toBeVisible();
});

test('a raw did cookie does not authenticate', async ({ page, context }) => {
  const did = process.env.YAPCHAT_E2E_DID;
  if (!did) throw new Error('YAPCHAT_E2E_DID is not set: globalSetup did not run');
  await context.addCookies([{ name: 'did', value: did, url: ORIGIN }]);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('an unknown sid cookie does not authenticate', async ({ page, context }) => {
  await context.addCookies([{ name: 'sid', value: 'not-a-real-session', url: ORIGIN }]);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('sign-out ends the session', async ({ page, context }) => {
  await signIn(page);
  // /stories renders its own full-screen shell: no Base Nav or Sign out here.
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
  await page
    .getByRole('navigation', { name: 'Stories navigation' })
    .getByRole('link', { name: 'friends' })
    .click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await signOut(page);
  const cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.name === 'sid')).toBeUndefined();
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
});

test('sign-in shows mutuals stories with images and comments', async ({ page }) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  await expect(page.getByRole('heading', { name: 'Stories', level: 1 })).toBeVisible();
  // Bare shell: only the stories top bar, no old Base Nav/wordmark.
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
  await expect(page.locator('header.container')).toHaveCount(0);
  const rail = page.getByRole('region', { name: 'Active stories' });
  await expect(rail).toBeVisible();
  const storyLinks = rail.locator('a.story-card[href^="/stories?story="]');
  await expect(storyLinks.first()).toBeVisible();
  expect(await storyLinks.count()).toBeGreaterThanOrEqual(2);
  await expect(page.getByText('2 from your circle')).toBeVisible();

  // Open Bob's seeded story directly to check its image and comments. A clean
  // `?story=` URL redirects once to the centered carousel URL.
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  await expect(slide).toHaveClass(/expanded-slide--selected/);
  const card = slide.locator('.story-card--expanded');
  await expect(card).toBeVisible();
  const image = card.locator('img.story-image');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('src', /^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const comments = slide.locator('.stories-comments');
  await expect(comments).toBeVisible();
  await expect(comments.getByText('That fog looks magical!')).toBeVisible();
  await expect(comments.getByText('Wish I had seen it before work.')).toBeVisible();
  await expect(comments.getByText('Carol')).toBeVisible();
  await expect(page.locator('#comment-text')).toHaveCount(1);
  // D25: the expanded card has no drop shadow, the right-edge scrim is gone,
  // and comments sit in a native-scroll panel inside the card's bottom-right.
  await expect(card.locator('.scrim--right')).toHaveCount(0);
  expect(await card.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
  expect(await comments.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
  const cardBox = await card.boundingBox();
  const panelBox = await comments.boundingBox();
  expect(cardBox).not.toBeNull();
  expect(panelBox).not.toBeNull();
  if (cardBox && panelBox) {
    expect(panelBox.x).toBeGreaterThan(cardBox.x);
    expect(panelBox.y).toBeGreaterThan(cardBox.y);
    const rightInset = cardBox.x + cardBox.width - (panelBox.x + panelBox.width);
    const bottomInset = cardBox.y + cardBox.height - (panelBox.y + panelBox.height);
    expect(rightInset).toBeGreaterThan(23);
    expect(rightInset).toBeLessThan(27);
    expect(bottomInset).toBeGreaterThan(19);
    expect(bottomInset).toBeLessThan(23);
  }
  await expectSlideCentered(page, slide);
  expect(await duplicateDomIds(page)).toEqual([]);
});

test('posting a story shows it in your story and viewers', async ({ page }) => {
  await signIn(page, 'alice');
  // The dock camera opens the composer route.
  await page.getByRole('link', { name: 'Share a story' }).click();
  await expect(page).toHaveURL(/\/stories\?compose=1$/);
  await expect(page.getByRole('heading', { name: 'Share a story' })).toBeVisible();
  const caption = `e2e story ${Date.now()}`;
  await page.locator('#story-image').setInputFiles({
    name: 'story.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  const card = slide.locator('.story-card--expanded');
  await expect(card).toBeVisible();
  const image = card.locator('img.story-image');
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(card).toContainText('your story');
  await expect(card).toContainText(caption);
  await expect(
    page.getByText('Comments on your story appear as friends leave them'),
  ).toBeVisible();
  await expect(page.locator('#comment-text')).toHaveCount(0);
  await expectSlideCentered(page, slide);

  // Back in the rail the own story is the first "your story" card.
  await page.getByRole('link', { name: 'Close story' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  const ownCard = page
    .getByRole('region', { name: 'Active stories' })
    .locator('a.story-card')
    .first();
  await expect(ownCard).toContainText('your story');
  await expect(ownCard).toContainText(caption);
});

test('a mutual can comment on a story', async ({ page }) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  const text = `e2e comment ${Date.now()}`;
  await page.locator('#comment-text').fill(text);
  await page
    .locator('.expanded-slide--selected')
    .getByRole('button', { name: 'Send comment' })
    .click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  const comments = slide.locator('.stories-comments');
  await expect(comments.getByText(text)).toBeVisible();
  // Alice's profile was synced into Bob's space for display.
  const row = comments.locator('.comment-row').filter({ hasText: text });
  await expect(row.locator('.comment-name')).toHaveText('Alice');
  await expectSlideCentered(page, slide);
});

test('invite by handle, accept, become mutuals, and remove', async ({ page }) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'Friends', level: 1 })).toBeVisible();
  await page.locator('#invite-handle').fill('dave.test');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByText('Pending invites you sent')).toBeVisible();
  await expect(page.getByText(members.dave.did, { exact: false }).first()).toBeVisible();

  await signOut(page);
  await signIn(page, 'dave');
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'Invitations for you' })).toBeVisible();
  await expect(page.getByText(members.alice.did, { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByRole('heading', { name: 'Mutuals', level: 2 })).toBeVisible();
  await expect(page.getByText(members.alice.did, { exact: false }).first()).toBeVisible();

  await signOut(page);
  await signIn(page, 'alice');
  await page.goto('/friends');
  const daveRow = page.locator('.row-item').filter({ hasText: members.dave.did });
  await expect(daveRow).toBeVisible();
  await daveRow.getByRole('button', { name: 'Remove' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByText(members.dave.did, { exact: false })).toHaveCount(0);
});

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

test('expanded carousel opens on the selected story and clamps next/prev at the ends', async ({
  page,
}) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  // A clean ?story= deep link redirects once to the centered carousel URL.
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  const slides = page.locator('.expanded-slide');
  expect(await slides.count()).toBeGreaterThanOrEqual(2);
  const selected = page.locator('.expanded-slide--selected');
  await expect(selected).toContainText('Bob');
  await expectSlideCentered(page, selected);
  expect(await duplicateDomIds(page)).toEqual([]);

  // Bob's seeded story is the oldest, so it is the last slide: clamped next,
  // with a previous target. The last slide is the selected one after the
  // deep link.
  const lastSlide = slides.last();
  await expect(lastSlide).toHaveAttribute(
    'data-story-key',
    `${members.bob.did}/3n4tvsdxz2222`,
  );
  await expect(lastSlide).toHaveClass(/expanded-slide--selected/);
  await expect(lastSlide.locator('a.expanded-arrow--next')).toHaveCount(0);
  await expect(lastSlide.locator('a.expanded-arrow--prev')).toHaveCount(1);

  // Open the first slide with a clean deep link: it is centered and has no
  // previous target.
  const firstKey = await slides.first().getAttribute('data-story-key');
  expect(firstKey).toBeTruthy();
  await page.goto(`/stories?story=${encodeURIComponent(firstKey ?? '')}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const firstSlide = page.locator('.expanded-slide').first();
  const secondSlide = page.locator('.expanded-slide').nth(1);
  await expect(firstSlide).toHaveClass(/expanded-slide--selected/);
  await expectSlideCentered(page, firstSlide);
  await expect(firstSlide.locator('a.expanded-arrow--prev')).toHaveCount(0);
  const firstId = await firstSlide.getAttribute('id');
  const secondId = await secondSlide.getAttribute('id');
  const firstComments = await firstSlide.locator('.stories-comments').innerText();
  const secondComments = await secondSlide.locator('.stories-comments').innerText();
  expect(secondComments).not.toBe(firstComments);

  // Next jumps to the adjacent slide anchor: centered, distinct story and
  // comments; pointing back moves to the first slide again.
  await firstSlide.locator('a.expanded-arrow--next').click();
  await expect(page).toHaveURL(new RegExp(`#${secondId ?? ''}$`));
  await expectSlideCentered(page, secondSlide);
  await expect(secondSlide.locator('.stories-comments')).toBeVisible();
  await expect(secondSlide.locator('a.expanded-arrow--prev')).toHaveCount(1);
  await secondSlide.locator('a.expanded-arrow--prev').click();
  await expect(page).toHaveURL(new RegExp(`#${firstId ?? ''}$`));
  await expectSlideCentered(page, firstSlide);
});
