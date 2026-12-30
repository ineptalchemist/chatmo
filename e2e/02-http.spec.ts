// HTTP surface: origin-based auth redirects, the 413 body cap (declared and
// chunked), security headers/caching, and the /media + /avatar blob routes.
import { test, expect } from '@playwright/test';
import { request as httpsRequest } from 'node:https';
import { ORIGIN, DEV_CA, fixtureMembers, rawRequest, signIn } from './helpers';

test('server redirects use CHATMO_ORIGIN, not the request Host header', async () => {
  // Send requests to the dev server over loopback with a spoofed Host header.
  // Auth redirects must still use the configured origin (chatmo.localtest.me),
  // never the request URL built from the Host header. /login is deliberately
  // not covered here (its error redirect is the separate #72 fix).
  const logout = await rawRequest(
    'POST',
    '/logout',
    { host: 'localhost', 'content-type': 'application/x-www-form-urlencoded' },
    '',
  );
  expect(logout.status).toBe(302);
  expect(logout.headers.location).toBe(`${ORIGIN}/?signedout=1`);

  const callback = await rawRequest('GET', '/oauth/callback?state=bad&code=bad', {
    host: 'localhost',
  });
  expect(callback.status).toBe(302);
  expect(callback.headers.location).toBe(`${ORIGIN}/?error=signin`);
});

function postChunked(
  path: string,
  body: string,
): Promise<{ status: number; contentType: string; body: string }> {
  const origin = new URL(ORIGIN);
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        hostname: origin.hostname,
        port: Number(origin.port || 443),
        path,
        method: 'POST',
        ...(DEV_CA ? { ca: DEV_CA } : {}),
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'transfer-encoding': 'chunked',
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            contentType: String(res.headers['content-type'] ?? ''),
            body: text,
          });
        });
      },
    );
    req.on('error', reject);
    // Write in pieces without a Content-Length header so the cap must hold
    // for a streamed/chunked body too.
    const chunkSize = 8 * 1024;
    for (let i = 0; i < body.length; i += chunkSize) {
      req.write(body.slice(i, i + chunkSize));
    }
    req.end();
  });
}

test('oversized form posts are rejected with a plain 413, including chunked bodies', async ({
  page,
}) => {
  const tooBig = 'handle='.padEnd(70 * 1024, 'a');
  for (const path of [
    '/login',
    '/logout',
    '/profile',
    '/settings',
    '/settings/sessions',
    '/messages',
    '/messages/did:plc:example',
  ]) {
    const declared = await page.request.post(path, {
      data: tooBig,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      maxRedirects: 0,
    });
    expect(declared.status()).toBe(413);
    expect(declared.headers()['content-type']).toBe('text/plain; charset=utf-8');
    expect(await declared.text()).toBe('payload too large');

    const chunked = await postChunked(path, tooBig);
    expect(chunked.status).toBe(413);
    expect(chunked.contentType).toBe('text/plain; charset=utf-8');
    expect(chunked.body).toBe('payload too large');
  }

  // A small chunked body still reaches the route handler.
  const smallChunked = await postChunked('/login', 'handle=+');
  expect(smallChunked.status).toBe(303);
  const small = await page.request.post('/login', {
    form: { handle: '   ' },
    maxRedirects: 0,
  });
  expect(small.status()).toBe(303);
  expect(small.headers().location).toMatch(/\/\?error=handle$/);
});

test('dev story-scene fixtures are allowlisted GET-only PNGs served from the dev route', async ({
  page,
}) => {
  for (const name of ['dusk.png', 'sea.png', 'garden.png']) {
    const response = await page.request.get(`/dev/story-scenes/${name}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('image/png');
    expect(response.headers()['cache-control']).toBe('no-cache');
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    const body = await response.body();
    expect(body.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(body.byteLength).toBeGreaterThan(1000);
  }

  for (const name of ['README.md', 'other.png', 'missing.png']) {
    const response = await page.request.get(`/dev/story-scenes/${name}`);
    expect(response.status()).toBe(404);
    expect(await response.text()).toBe('not found');
  }

  const post = await page.request.post('/dev/story-scenes/dusk.png', {
    data: 'x',
    headers: { 'content-type': 'text/plain' },
  });
  expect(post.status()).toBe(405);
  expect(post.headers()['allow']).toBe('GET');
});

test('security headers cover pages, redirects, errors and keep media caching', async ({
  page,
}) => {
  const expectBaseline = (headers: Record<string, string>, csp: string) => {
    expect(headers['content-security-policy']).toBe(csp);
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('same-origin');
  };

  const home = await page.goto('/');
  expect(home?.status()).toBe(200);
  expectBaseline(home?.headers() ?? {}, "frame-ancestors 'none'");
  expect(home?.headers()['cache-control']).toBe('private, no-store');

  const notFound = await page.goto('/this-page-does-not-exist');
  expect(notFound?.status()).toBe(404);
  expectBaseline(notFound?.headers() ?? {}, "frame-ancestors 'none'");
  expect(notFound?.headers()['cache-control']).toBe('private, no-store');

  const redirect = await page.request.get('/stories', { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  expectBaseline(redirect.headers(), "frame-ancestors 'none'");

  await signIn(page, 'alice');
  for (const path of ['/stories', '/profile', '/home/alice.test']) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    expectBaseline(response?.headers() ?? {}, "frame-ancestors 'none'");
    expect(response?.headers()['cache-control']).toBe('private, no-store');
  }

  // The media route keeps its stricter CSP and private, no-cache caching while
  // gaining frame-ancestors + frame denial from the middleware.
  const members = fixtureMembers();
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const image = page.locator('.story-carousel__card[data-active="true"] .story-carousel__image');
  await expect(image).toBeVisible();
  const src = await image.getAttribute('src');
  expect(src).toMatch(/^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  const media = await page.request.get(src ?? '');
  expect(media.status()).toBe(200);
  const mediaHeaders = media.headers();
  expectBaseline(mediaHeaders, "default-src 'none'; frame-ancestors 'none'");
  expect(mediaHeaders['cache-control']).toBe('private, no-cache');
  const etag = mediaHeaders['etag'];
  expect(etag).toBeTruthy();
  const notModified = await page.request.get(src ?? '', {
    headers: { 'if-none-match': etag ?? '' },
  });
  expect(notModified.status()).toBe(304);
  expectBaseline(notModified.headers(), "default-src 'none'; frame-ancestors 'none'");
  expect(notModified.headers()['cache-control']).toBe('private, no-cache');
});

test('blob route refuses missing sessions, malformed requests and non-mutual repos', async ({
  page,
}) => {
  const members = fixtureMembers();
  const validCid = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';

  const anonymous = await page.request.get(`/media/${members.bob.did}/${validCid}`);
  expect(anonymous.status()).toBe(401);
  expect(anonymous.headers()['content-type']).toBe('text/plain; charset=utf-8');
  expect(await anonymous.text()).toBe('sign in first');

  const anonymousAvatar = await page.request.get(`/avatar/${members.bob.did}`);
  expect(anonymousAvatar.status()).toBe(401);
  expect(anonymousAvatar.headers()['content-type']).toBe('text/plain; charset=utf-8');
  expect(await anonymousAvatar.text()).toBe('sign in first');

  await signIn(page, 'alice');
  // Avatar proxy: DID-scoped only (query strings are ignored), validated
  // bytes, image content-type and media-route cache/revalidation semantics.
  expect((await page.request.get('/avatar/not-a-did')).status()).toBe(400);
  const bobAvatar = await page.request.get(
    `/avatar/${members.bob.did}?url=${encodeURIComponent('https://evil.example/x.png')}`,
  );
  expect(bobAvatar.status()).toBe(200);
  expect(bobAvatar.headers()['content-type']).toBe('image/png');
  expect(bobAvatar.headers()['cache-control']).toBe('private, no-cache');
  expect(bobAvatar.headers()['x-content-type-options']).toBe('nosniff');
  expect(bobAvatar.headers()['x-frame-options']).toBe('DENY');
  expect(bobAvatar.headers()['content-security-policy']).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
  const avatarEtag = bobAvatar.headers()['etag'];
  expect(avatarEtag).toBeTruthy();
  expect((await bobAvatar.body()).byteLength).toBeGreaterThan(0);
  const avatarNotModified = await page.request.get(`/avatar/${members.bob.did}`, {
    headers: { 'if-none-match': avatarEtag ?? '' },
  });
  expect(avatarNotModified.status()).toBe(304);
  expect(avatarNotModified.headers()['cache-control']).toBe('private, no-cache');
  expect(avatarNotModified.headers()['content-security-policy']).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
  // Alice is not a mutual of Dave, and Dave has no public Bluesky avatar.
  const missingAvatar = await page.request.get(`/avatar/${members.dave.did}`);
  expect(missingAvatar.status()).toBe(404);
  expect(await missingAvatar.text()).toBe('not found');
  // Alice and Bob are seeded mutuals: Bob's story blob loads through the
  // personal-space path.
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const storyImage = page.locator('.story-carousel__card[data-active="true"] .story-carousel__image');
  await expect(storyImage).toBeVisible();
  const bobBlob = await storyImage.getAttribute('src');
  expect(bobBlob).toMatch(/^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  const allowed = await page.request.get(bobBlob ?? '');
  expect(allowed.status()).toBe(200);

  // Malformed path parameters are refused before any session/blob work.
  expect((await page.request.get(`/media/not-a-did/${validCid}`)).status()).toBe(400);
  expect((await page.request.get(`/media/${members.bob.did}/not-a-cid`)).status()).toBe(400);

  // An unknown blob CID answers 404 for a mutual repo.
  const unknown = await page.request.get(`/media/${members.bob.did}/${validCid}`);
  expect(unknown.status()).toBe(404);
  expect(await unknown.text()).toBe('not found');

  // Alice is not a mutual of Dave: Dave's repo cannot serve Bob's blob CID
  // through the retained legacy shared-space fallback.
  const nonMutual = await page.request.get(
    `/media/${members.dave.did}/${bobBlob?.split('/').pop() ?? ''}`,
  );
  expect(nonMutual.status()).toBe(404);
  expect(await nonMutual.text()).toBe('not found');
});

test('public privacy and terms pages load signed out, carry baseline headers, and are linked', async ({
  page,
}) => {
  const expectBaseline = (headers: Record<string, string>) => {
    expect(headers['content-security-policy']).toBe("frame-ancestors 'none'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('same-origin');
    expect(headers['cache-control']).toBe('private, no-store');
  };

  for (const [path, other] of [
    ['/privacy', '/terms'],
    ['/terms', '/privacy'],
  ] as const) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    expect(response?.headers()['content-type']).toMatch(/^text\/html/);
    expectBaseline(response?.headers() ?? {});
    await expect(page.locator('h1')).toHaveCount(1);
    const nav = page.locator('.legal-footer__links');
    await expect(nav.locator(`a[href="${path}"]`)).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator(`a[href="${other}"]`)).toBeVisible();
    await expect(page.locator('a.brand[href="/"]')).toBeVisible();
  }

  // Signed-out landing links both policies and opens the contact card from its footer.
  await page.goto('/');
  await expect(page.locator('a[href="/privacy"]').first()).toBeVisible();
  await expect(page.locator('a[href="/terms"]').first()).toBeVisible();
  const card = page.locator('#contact-card');
  await expect(card).toBeHidden();
  await page.locator('[data-contact-trigger]').first().click();
  await expect(card).toBeVisible();
  const cardFeedback = card.locator('[data-feedback-prompt]');
  await expect(cardFeedback).toBeVisible();
  await expect(cardFeedback).toHaveAttribute(
    'href',
    'mailto:liminal.architect@proton.me?subject=chatmo%20feedback',
  );
  await expect(card.locator('p.contact-menu__role')).toHaveText('creator');
  await expect(card.locator('a[href="mailto:liminal.architect@proton.me"]')).toBeVisible();
  await expect(
    card.locator('a[href="https://bsky.app/profile/chromacollector.bsky.social"]'),
  ).toContainText('@chromacollector.bsky.social');
  await expect(card.locator('a[href*="/security/advisories/new"]')).toBeVisible();
  await expect(card.locator('a[href="https://github.com/liminal-digital"]')).toBeVisible();
  await expect(
    card.locator('a[href^="mailto:hello@"], a[href^="mailto:privacy@"], a[href^="mailto:abuse@"]'),
  ).toHaveCount(0);
  await card.locator('button[popovertargetaction="hide"]').click();
  await expect(card).toBeHidden();

  // Legal pages carry the creator contacts and the footer trigger.
  await page.goto('/privacy');
  await expect(page.locator('a[href="mailto:liminal.architect@proton.me"]').first()).toBeVisible();
  await expect(
    page.locator('a[href="https://bsky.app/profile/chromacollector.bsky.social"]').first(),
  ).toBeVisible();
  await page.goto('/terms');
  await expect(page.locator('a[href="mailto:liminal.architect@proton.me"]').first()).toBeVisible();
  await expect(
    page.locator('a[href="https://bsky.app/profile/chromacollector.bsky.social"]').first(),
  ).toBeVisible();
  await expect(page.locator('[data-contact-trigger]')).toBeVisible();

  // Signed-in settings links both policies and carry the feedback prompt.
  await signIn(page, 'alice');
  await page.goto('/settings');
  await expect(page.locator('a[href="/privacy"]').first()).toBeVisible();
  await expect(page.locator('a[href="/terms"]').first()).toBeVisible();
  const settingsFeedback = page.locator('.settings-stage [data-feedback-prompt]');
  await expect(settingsFeedback).toBeVisible();
  await expect(settingsFeedback).toHaveAttribute(
    'href',
    'mailto:liminal.architect@proton.me?subject=chatmo%20feedback',
  );
  await page.goto('/profile?tab=settings');
  const profileFeedback = page.locator('[data-settings-panel] [data-feedback-prompt]');
  await expect(profileFeedback).toBeVisible();
  await expect(profileFeedback).toHaveAttribute(
    'href',
    'mailto:liminal.architect@proton.me?subject=chatmo%20feedback',
  );

  // RFC 9116 security.txt is served publicly and refuses other methods.
  const security = await page.request.get('/.well-known/security.txt');
  expect(security.status()).toBe(200);
  expect(security.headers()['content-type']).toBe('text/plain; charset=utf-8');
  const securityBody = await security.text();
  expect(securityBody).toContain('Contact: https://github.com/liminal-assembly/chatmo/security/advisories/new');
  expect(securityBody).toMatch(/^Expires: /m);
  const postSecurity = await page.request.post('/.well-known/security.txt', { data: 'x' });
  expect(postSecurity.status()).toBe(405);
  expect(postSecurity.headers()['allow']).toBe('GET, HEAD');
});
