import { test, expect, type Page } from '@playwright/test';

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

async function signOut(page: Page) {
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
  const ring = page.locator('.story-ring');
  await expect(ring).toBeVisible();
  const storyLinks = ring.locator('a.ring-link[href^="/stories?story="]');
  await expect(storyLinks.first()).toBeVisible();
  expect(await storyLinks.count()).toBeGreaterThanOrEqual(2);

  // Open Bob's seeded story directly to check its image and comments.
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  const image = page.locator('section[aria-label="Active story"] .viewer-frame img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('src', /^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const comments = page.locator('.comments');
  await expect(comments).toBeVisible();
  await expect(comments.getByText('That fog looks magical!')).toBeVisible();
  await expect(comments.getByText('Wish I had seen it before work.')).toBeVisible();
  await expect(comments.getByText('Carol')).toBeVisible();
});

test('posting a story shows it in your story and viewers', async ({ page }) => {
  await signIn(page, 'alice');
  const caption = `e2e story ${Date.now()}`;
  await page.locator('#story-image').setInputFiles({
    name: 'story.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=/);
  const image = page.locator('section[aria-label="Active story"] .viewer-frame img');
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(page.locator('.own-stories').getByText(caption)).toBeVisible();
  await expect(page.locator('.comments').getByText('Only your mutuals can comment on your story.')).toBeVisible();
});

test('a mutual can comment on a story', async ({ page }) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  const text = `e2e comment ${Date.now()}`;
  await page.locator('#comment-text').fill(text);
  await page.getByRole('button', { name: 'Comment' }).click();
  await expect(page).toHaveURL(/\/stories\?story=/);
  const comments = page.locator('.comments');
  await expect(comments.getByText(text)).toBeVisible();
  // Alice's profile was synced into Bob's space for display.
  const row = comments.locator('.comment-row').filter({ hasText: text });
  await expect(row.locator('.comment-name')).toHaveText('Alice');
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
