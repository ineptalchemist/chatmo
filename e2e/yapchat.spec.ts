import { test, expect, type Page } from '@playwright/test';

const ORIGIN = process.env.YAPCHAT_ORIGIN ?? 'https://yapchat.localtest.me';
const PASSWORD = 'hunter2hunter2';

// Drives the whole OAuth flow against the local PDS fixture: the app's handle
// form -> the PDS login page -> the authorize consent -> /oauth/callback.
async function signIn(page: Page) {
  const did = process.env.YAPCHAT_E2E_DID;
  if (!did) throw new Error('YAPCHAT_E2E_DID is not set: globalSetup did not run');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.locator('input[name=handle]').fill(did);
  await page.locator('form[action="/login"] button[type=submit]').click();

  const identifier = page.locator('input[name=identifier]');
  await expect(identifier).toBeVisible({ timeout: 30_000 });
  if (await identifier.isEditable()) await identifier.fill(did);
  await page.locator('input[name=password]').fill(PASSWORD);
  await page.getByRole('button', { name: /^sign in$/i }).click();

  const trust = page.locator('input[type=checkbox]');
  const authorize = page.getByRole('button', { name: /authorize/i });
  await expect(authorize).toBeVisible({ timeout: 30_000 });
  if (await trust.count()) await trust.first().check();
  await expect(authorize).toBeEnabled({ timeout: 30_000 });
  await authorize.click();

  await page.waitForURL((url) => url.origin === ORIGIN && url.pathname === '/', {
    timeout: 30_000,
  });
}

test('signed-out visit redirects to /', async ({ page }) => {
  await page.goto('/feed');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('form[action="/login"]')).toBeVisible();
});

test('a raw did cookie does not authenticate', async ({ page, context }) => {
  const did = process.env.YAPCHAT_E2E_DID;
  if (!did) throw new Error('YAPCHAT_E2E_DID is not set: globalSetup did not run');
  await context.addCookies([{ name: 'did', value: did, url: ORIGIN }]);
  await page.goto('/feed');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('an unknown sid cookie does not authenticate', async ({ page, context }) => {
  await context.addCookies([{ name: 'sid', value: 'not-a-real-session', url: ORIGIN }]);
  await page.goto('/feed');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('sign-out ends the session', async ({ page, context }) => {
  await signIn(page);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.name === 'sid')).toBeUndefined();
  await page.goto('/feed');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('sign-in lands on the feed', async ({ page }) => {
  await signIn(page);
  // The OAuth callback lands on the signed-in home; its Feed link opens the
  // seeded community feed.
  await expect(page.getByRole('heading', { name: 'yapchat', level: 1 })).toBeVisible();
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Feed' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/feed`);
  await expect(page.getByRole('heading', { name: 'Feed', level: 1 })).toBeVisible();
  await expect(page.locator('.post-card').first()).toBeVisible();
});

test('a new post shows up in the feed', async ({ page }) => {
  await signIn(page);
  const text = `e2e post ${Date.now()}`;
  await page.goto('/post');
  await expect(page.getByRole('heading', { name: 'New post', level: 1 })).toBeVisible();
  await page.locator('textarea[name=text]').fill(text);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/feed`);
  await expect(page.locator('.post-card', { hasText: text })).toBeVisible();
});

test('story ring shows a story', async ({ page }) => {
  await signIn(page);
  await page.goto('/feed');
  const ring = page.locator('.story-ring');
  await expect(ring).toBeVisible();
  await expect(ring.getByRole('heading', { name: 'Stories' })).toBeVisible();
  const storyLinks = ring.locator('a.ring-link[href^="/stories?story="]');
  await expect(storyLinks.first()).toBeVisible();
  expect(await storyLinks.count()).toBeGreaterThan(0);
  await storyLinks.first().click();
  await expect(page.locator('section[aria-label="Active story"] .viewer')).toBeVisible();
  const image = page.locator('section[aria-label="Active story"] .viewer-frame img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('src', /^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
});
