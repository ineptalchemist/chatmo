// Auth and session flows: signed-out redirects, cookie rejection, fixed
// sign-in notices, OAuth callback browser binding and sign-out replay.
import { test, expect } from '@playwright/test';
import { ORIGIN, fixtureMembers, signIn, signOut } from './helpers';

test('signed-out visit redirects to /', async ({ page }) => {
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'create your space', level: 2 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'chatmo home' })).toContainText('chatmo');
  await expect(page).toHaveTitle('chatmo — sign in');
  await expect(page.getByLabel('Atmosphere handle')).toBeVisible();
  await expect(page.getByRole('button', { name: 'blast off' })).toBeVisible();
  await expect(page.locator('form[action="/login"]')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);

  // The profile hub is signed-in only too; /friends retires to /profile.
  for (const path of ['/profile', '/friends']) {
    await page.goto(path);
    await expect(page).toHaveURL(`${ORIGIN}/`);
    await expect(page.getByRole('heading', { name: 'create your space', level: 2 })).toBeVisible();
  }
});

test('a raw did cookie does not authenticate', async ({ page, context }) => {
  const did = process.env.CHATMO_E2E_DID;
  if (!did) throw new Error('CHATMO_E2E_DID is not set: globalSetup did not run');
  await context.addCookies([{ name: 'did', value: did, url: ORIGIN }]);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'create your space' })).toBeVisible();
});

test('an unknown sid cookie does not authenticate', async ({ page, context }) => {
  await context.addCookies([{ name: 'sid', value: 'not-a-real-session', url: ORIGIN }]);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'create your space' })).toBeVisible();
});

test('sign-in markers render fixed friendly notices and never reflect query text', async ({
  page,
}) => {
  await page.goto('/?error=signin');
  const main = page.locator('main');
  await expect(main.getByRole('alert')).toHaveText(
    "we couldn't finish signing you in. try again.",
  );
  await page.goto('/?error=handle');
  await expect(main.getByRole('alert')).toHaveText('enter your handle to continue.');
  await page.goto('/?error=handle-not-found');
  await expect(main.getByRole('alert')).toHaveText(
    "couldn't find that handle — check the spelling.",
  );
  await page.goto('/?signedout=1');
  await expect(main.getByRole('status')).toHaveText("you've been signed out.");
  await expect(main.getByRole('alert')).toHaveCount(0);

  // Arbitrary query text and unknown codes render nothing (no reflection).
  await page.goto('/?error=not-a-real-code');
  await expect(main.getByRole('alert')).toHaveCount(0);
  await page.goto('/?error=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
  await expect(main.getByRole('alert')).toHaveCount(0);
  await expect(main).not.toContainText('<script>');

  // Server failure paths redirect to the same fixed markers.
  const emptyHandle = await page.request.post('/login', {
    form: { handle: '   ' },
    maxRedirects: 0,
  });
  expect(emptyHandle.status()).toBe(303);
  expect(emptyHandle.headers().location).toMatch(/\/\?error=handle$/);
  const failedCallback = await page.request.get('/oauth/callback?state=bad&code=bad', {
    maxRedirects: 0,
  });
  expect(failedCallback.status()).toBe(302);
  expect(failedCallback.headers().location).toMatch(/\/\?error=signin$/);
});

test('the OAuth callback only completes in the browser that started the sign-in', async ({
  browser,
}) => {
  const member = fixtureMembers().alice;
  const starter = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await starter.newPage();
  await page.goto(`${ORIGIN}/`);
  await page.locator('input[name=handle]').fill(member.did);

  let callbackUrl = '';
  // Intercept the PDS's redirect endpoint (not the callback itself, which is a
  // server redirect hop): capture the would-be callback URL without visiting
  // it, so the starter browser keeps its oauth_bind cookie and the code is
  // still unexchanged.
  await page.route('**/oauth/authorize/redirect*', async (route) => {
    const requested = new URL(route.request().url());
    const target = new URL(requested.searchParams.get('redirect_uri') ?? '');
    for (const key of ['iss', 'state', 'code']) {
      const value = requested.searchParams.get(key);
      if (value !== null) target.searchParams.set(key, value);
    }
    callbackUrl = target.toString();
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'captured' });
  });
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
  await expect.poll(() => callbackUrl).toContain('/oauth/callback?');
  await page.unroute('**/oauth/authorize/redirect*');

  const bindCookie = (await starter.cookies(ORIGIN)).find((c) => c.name === 'oauth_bind');
  expect(bindCookie).toBeDefined();
  expect(bindCookie?.httpOnly).toBe(true);
  expect(bindCookie?.sameSite).toBe('Lax');
  expect(bindCookie?.secure).toBe(true);

  // A browser without the binding cookie cannot complete the attacker's flow.
  const victim = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const replay = await victim.request.get(callbackUrl, { maxRedirects: 0 });
    expect(replay.status()).toBe(302);
    expect(replay.headers().location).toMatch(/\/\?error=signin$/);
    expect((await victim.cookies(ORIGIN)).find((c) => c.name === 'sid')).toBeUndefined();
  } finally {
    await victim.close();
  }

  // A wrong binding cookie is rejected the same way.
  const tampered = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    await tampered.addCookies([
      { name: 'oauth_bind', value: 'not-the-binding-token', url: ORIGIN },
    ]);
    const replay = await tampered.request.get(callbackUrl, { maxRedirects: 0 });
    expect(replay.status()).toBe(302);
    expect(replay.headers().location).toMatch(/\/\?error=signin$/);
    expect((await tampered.cookies(ORIGIN)).find((c) => c.name === 'sid')).toBeUndefined();
  } finally {
    await tampered.close();
  }

  // The starter browser still has its matching cookie: the rejected attempts
  // did not exchange the code, so the legitimate callback succeeds and clears
  // both the binding cookie and the session flow's temporary state.
  const matched = await starter.request.get(callbackUrl, { maxRedirects: 0 });
  expect(matched.status()).toBe(302);
  expect(matched.headers().location).toBe(`${ORIGIN}/stories`);
  const starterCookies = await starter.cookies(ORIGIN);
  expect(starterCookies.find((c) => c.name === 'sid')).toBeDefined();
  expect(starterCookies.find((c) => c.name === 'oauth_bind')).toBeUndefined();
  await starter.close();
});

test('sign-out ends the session and an old sid cannot be replayed', async ({ page, context }) => {
  const members = fixtureMembers();
  const validCid = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';
  await signIn(page);
  const signedInCookies = await context.cookies(ORIGIN);
  const oldSid = signedInCookies.find((cookie) => cookie.name === 'sid')?.value;
  expect(oldSid).toBeDefined();
  // /stories renders its own full-screen shell: no Base Nav or Sign out here.
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
  // D35 hides the dock's friends label; the profile settings tab holds Sign out.
  await page.goto('/profile?tab=settings');
  await expect(page).toHaveURL(`${ORIGIN}/profile?tab=settings`);
  await expect(page.getByRole('button', { name: /^sign out$/i })).toBeVisible();
  await signOut(page);
  const cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.name === 'sid')).toBeUndefined();
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);

  // Replaying the signed-out sid is rejected: the server-side session row is
  // gone, not just the browser cookie.
  await context.addCookies([{ name: 'sid', value: oldSid ?? '', url: ORIGIN }]);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  const rejectedMedia = await page.request.get(`/media/${members.bob.did}/${validCid}`);
  expect(rejectedMedia.status()).toBe(401);
  expect(await rejectedMedia.text()).toBe('sign in first');
});
