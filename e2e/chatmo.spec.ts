import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';

const ORIGIN = process.env.CHATMO_ORIGIN ?? 'https://chatmo.localtest.me';
// Trust the local mkcert CA for raw https requests instead of disabling
// certificate validation.
const DEV_CA_PATH = process.env.CHATMO_DEV_CA;
const DEV_CA = DEV_CA_PATH ? readFileSync(DEV_CA_PATH) : undefined;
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
  const raw = process.env.CHATMO_E2E_MEMBERS;
  if (!raw) throw new Error('CHATMO_E2E_MEMBERS is not set: globalSetup did not run');
  const list = JSON.parse(raw) as Member[];
  const out: Record<string, Member> = {};
  for (const m of list) out[m.handle.replace(/\.test$/, '')] = m;
  return out;
}

async function signIn(page: Page, who = 'alice') {
  const member = fixtureMembers()[who];
  if (!member) throw new Error(`unknown e2e member ${who}`);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'come on in' })).toBeVisible();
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

async function expectDocumentLocked(page: Page, label: string): Promise<void> {
  const state = await page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('.app-shell');
    const shellStyle = shell ? getComputedStyle(shell) : null;
    const scrollers = Array.from(
      document.querySelectorAll<HTMLElement>('.compose-body, .stories-empty-wrap'),
    );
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
      shellPosition: shellStyle?.position,
      shellOverflowY: shellStyle?.overflowY,
      shellOverscroll: shellStyle?.overscrollBehavior,
      scrollers: scrollers.map((el) => {
        const cs = getComputedStyle(el);
        return {
          overflowY: cs.overflowY,
          overscrollBehavior: cs.overscrollBehavior,
          scrollPaddingBottom: cs.scrollPaddingBottom,
        };
      }),
    };
  });
  expect(state.docScroll, `${label}: document scrollHeight`).toBe(state.innerHeight);
  expect(state.bodyScroll, `${label}: body scrollHeight`).toBe(state.innerHeight);
  expect(state.scrollY, `${label}: document scrollY`).toBe(0);
  expect(state.rootOverscroll, `${label}: root overscroll`).toBe('none');
  expect(state.bodyOverscroll, `${label}: body overscroll`).toBe('none');
  expect(state.bodyOverflow, `${label}: body overflow`).toBe('hidden');
  expect(state.shellCount, `${label}: shell count`).toBe(1);
  expect(state.shellPosition, `${label}: shell position`).toBe('fixed');
  expect(state.shellOverflowY, `${label}: shell overflow`).toBe('hidden');
  expect(state.shellOverscroll, `${label}: shell overscroll`).toBe('none');
  expect(state.shellHeight, `${label}: shell height`).toBeGreaterThan(0);
  expect(
    Math.abs((state.shellHeight ?? 0) - state.innerHeight),
    `${label}: shell height matches viewport`,
  ).toBeLessThanOrEqual(1);
  for (const scroller of state.scrollers) {
    expect(scroller.overflowY, `${label}: inner scroller overflow`).toBe('auto');
    expect(scroller.overscrollBehavior, `${label}: inner scroller overscroll`).toBe('contain');
    expect(
      Number.parseFloat(scroller.scrollPaddingBottom),
      `${label}: inner scroller scroll-padding-bottom`,
    ).toBeGreaterThan(0);
  }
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
  await expect(page.getByRole('heading', { name: 'your circle', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/?signedout=1`);
  await expect(page.getByRole('heading', { name: 'come on in' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText("you've been signed out.");
}

function storyKeyFromHref(href: string): string | null {
  return new URL(href, ORIGIN).searchParams.get('story');
}

async function railStoryKeys(page: Page): Promise<string[]> {
  const links = page.getByRole('region', { name: 'Active stories' }).locator('a.story-card');
  await expect(links.first()).toBeVisible();
  const hrefs = await links.evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
  return hrefs.map(storyKeyFromHref).filter((key): key is string => Boolean(key));
}

async function ownStoryKey(page: Page): Promise<string> {
  const link = page
    .getByRole('region', { name: 'Active stories' })
    .locator('a.story-card')
    .filter({ hasText: 'your story' })
    .first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  const key = href ? storyKeyFromHref(href) : null;
  expect(key).toBeTruthy();
  return key ?? '';
}

async function openStory(page: Page, key: string): Promise<void> {
  await page.goto(`/stories?story=${encodeURIComponent(key)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
}

function rawRequest(
  method: 'GET' | 'POST',
  path: string,
  headers: Record<string, string> = {},
  body = '',
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        hostname: '127.0.0.1',
        port: 443,
        path,
        method,
        ...(DEV_CA ? { ca: DEV_CA } : {}),
        servername: new URL(ORIGIN).hostname,
        headers: { ...headers, ...(body ? { 'content-length': String(body.length) } : {}) },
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
            headers: Object.fromEntries(
              Object.entries(res.headers).map(([key, value]) => [
                key,
                Array.isArray(value) ? value.join(', ') : String(value ?? ''),
              ]),
            ),
            body: text,
          });
        });
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('signed-out visit redirects to /', async ({ page }) => {
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'come on in', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'chatmo home' })).toContainText('chatmo');
  await expect(page).toHaveTitle('chatmo — sign in');
  await expect(page.getByLabel('Atmosphere handle')).toBeVisible();
  await expect(page.getByRole('button', { name: 'continue' })).toBeVisible();
  await expect(page.locator('form[action="/login"]')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);

  // /friends is signed-in only too.
  await page.goto('/friends');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'come on in', level: 1 })).toBeVisible();
});

test('mobile app shell locks the document and tracks the viewport on every route', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const expectLocked = async (label: string) => {
    const state = await page.evaluate(() => {
      const shell = document.querySelector<HTMLElement>('.app-shell');
      const shellStyle = shell ? getComputedStyle(shell) : null;
      return {
        docScroll: document.documentElement.scrollHeight,
        bodyScroll: document.body.scrollHeight,
        innerHeight: window.innerHeight,
        rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
        bodyOverscroll: getComputedStyle(document.body).overscrollBehavior,
        bodyOverflow: getComputedStyle(document.body).overflow,
        shells: document.querySelectorAll('.app-shell').length,
        shellPosition: shellStyle?.position,
        shellOverflowY: shellStyle?.overflowY,
        shellOverscroll: shellStyle?.overscrollBehavior,
        shellHeight: shell?.getBoundingClientRect().height,
        appHeight: document.documentElement.style.getPropertyValue('--app-height'),
      };
    });
    expect(state.docScroll, `${label}: document scrollHeight`).toBe(state.innerHeight);
    expect(state.bodyScroll, `${label}: body scrollHeight`).toBe(state.innerHeight);
    expect(state.rootOverscroll, `${label}: root overscroll`).toBe('none');
    expect(state.bodyOverscroll, `${label}: body overscroll`).toBe('none');
    expect(state.bodyOverflow, `${label}: body overflow`).toBe('hidden');
    expect(state.shells, `${label}: shell count`).toBe(1);
    expect(state.shellPosition, `${label}: shell position`).toBe('fixed');
    expect(state.shellOverflowY, `${label}: shell overflow`).toBe('hidden');
    expect(state.shellOverscroll, `${label}: shell overscroll`).toBe('none');
    expect(state.shellHeight, `${label}: shell height`).toBeGreaterThan(0);
    expect(Math.abs((state.shellHeight ?? 0) - state.innerHeight), `${label}: shell height`).toBeLessThanOrEqual(1);
    expect(state.appHeight, `${label}: --app-height`).toBe(`${state.innerHeight}px`);
  };

  const expectHead = async () => {
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      'content',
      'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content',
    );
    const themeColors = await page
      .locator('meta[name="theme-color"]')
      .evaluateAll((metas) =>
        metas.map((meta) => ({
          media: meta.getAttribute('media'),
          content: meta.getAttribute('content'),
        })),
      );
    expect(themeColors).toEqual([
      { media: '(prefers-color-scheme: light)', content: '#FAF4ED' },
      { media: '(prefers-color-scheme: dark)', content: '#191724' },
    ]);
  };

  const shellViewports = [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 360, height: 640 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ];

  for (const viewport of shellViewports) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expectHead();
    await expectLocked(`sign-in ${viewport.width}x${viewport.height}`);
    await page.goto('/this-page-does-not-exist');
    await expectLocked(`404 signed out ${viewport.width}x${viewport.height}`);
    await page.goto('/500');
    await expectLocked(`500 ${viewport.width}x${viewport.height}`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const members = fixtureMembers();
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  for (const viewport of shellViewports) {
    await page.setViewportSize(viewport);
    await page.goto('/stories');
    await expectLocked(`stories ${viewport.width}x${viewport.height}`);
    await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
    await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
    await expect(page.locator('.expanded-slide--selected')).toBeVisible();
    await expectLocked(`expanded ${viewport.width}x${viewport.height}`);
    await page.goto('/stories?compose=1');
    await expectLocked(`composer ${viewport.width}x${viewport.height}`);
    await page.goto('/friends');
    await expectLocked(`friends ${viewport.width}x${viewport.height}`);
    await page.goto('/this-page-does-not-exist');
    await expectLocked(`404 signed in ${viewport.width}x${viewport.height}`);
    await page.goto('/500');
    await expectLocked(`500 signed in ${viewport.width}x${viewport.height}`);
  }
});

test('mobile touch polish exposes manipulation, selection and reduced-motion contract', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  // Signed-out login: touch-action on controls, selection rules, inner scroller.
  await page.goto('/');
  const loginStyles = await page.evaluate(() => {
    const style = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      return el ? getComputedStyle(el) : null;
    };
    return {
      rootTouchAction: getComputedStyle(document.documentElement).touchAction,
      bodyTouchAction: getComputedStyle(document.body).touchAction,
      handle: style('#handle')
        ? {
            touchAction: style('#handle')?.touchAction,
            userSelect: style('#handle')?.userSelect,
            fontSize: style('#handle')?.fontSize,
          }
        : null,
      submitTouchAction: style('.sign-in__submit')?.touchAction,
      brandTouchAction: style('.brand')?.touchAction,
      topbarUserSelect: style('.topbar')?.userSelect,
      page: style('.page')
        ? {
            overflowY: style('.page')?.overflowY,
            overscrollBehavior: style('.page')?.overscrollBehavior,
            scrollPaddingBottom: style('.page')?.scrollPaddingBottom,
          }
        : null,
    };
  });
  expect(loginStyles.rootTouchAction).not.toBe('none');
  expect(loginStyles.bodyTouchAction).not.toBe('none');
  expect(loginStyles.handle?.touchAction).toBe('manipulation');
  expect(loginStyles.handle?.userSelect).toBe('text');
  expect(loginStyles.handle?.fontSize).toBe('16px');
  expect(loginStyles.submitTouchAction).toBe('manipulation');
  expect(loginStyles.brandTouchAction).toBe('manipulation');
  expect(loginStyles.topbarUserSelect).toBe('none');
  expect(loginStyles.page?.overflowY).toBe('auto');
  expect(loginStyles.page?.overscrollBehavior).toBe('contain');
  expect(Number.parseFloat(loginStyles.page?.scrollPaddingBottom ?? '0')).toBeGreaterThan(0);

  // Error screen: chrome opt-out, error copy selectable, pressed state and
  // focus ring preserved while the CTA is held down.
  await page.goto('/500');
  const errorStyles = await page.evaluate(() => {
    const style = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      return el ? getComputedStyle(el) : null;
    };
    return {
      topbarUserSelect: style('.error-topbar')?.userSelect,
      copyUserSelect: style('.error-copy')?.userSelect,
      ctaTouchAction: style('.error-cta')?.touchAction,
      stageOverscroll: style('.error-stage')?.overscrollBehavior,
      stageScrollPaddingBottom: style('.error-stage')?.scrollPaddingBottom,
    };
  });
  expect(errorStyles.topbarUserSelect).toBe('none');
  expect(errorStyles.copyUserSelect).toBe('text');
  expect(errorStyles.ctaTouchAction).toBe('manipulation');
  expect(errorStyles.stageOverscroll).toBe('contain');
  expect(Number.parseFloat(errorStyles.stageScrollPaddingBottom ?? '0')).toBeGreaterThan(0);

  const ctaBox = await page.locator('.error-cta').boundingBox();
  expect(ctaBox).not.toBeNull();
  if (ctaBox) {
    await page.mouse.move(ctaBox.x + ctaBox.width / 2, ctaBox.y + ctaBox.height / 2);
    await page.mouse.down();
    await expect
      .poll(
        async () => {
          const filter = await page
            .locator('.error-cta')
            .evaluate((el) => getComputedStyle(el).filter);
          const match = filter.match(/brightness\(([\d.]+)\)/);
          return match ? Number.parseFloat(match[1] ?? '1') : 1;
        },
        { timeout: 2000 },
      )
      .toBeLessThan(0.96);
    await page.mouse.move(1, 1);
    await page.mouse.up();
  }
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const focusedOutline = await page.evaluate(() => {
    const active = document.activeElement;
    if (!active) return null;
    const cs = getComputedStyle(active);
    return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
  });
  expect(focusedOutline?.outlineStyle).not.toBe('none');
  expect(Number.parseFloat(focusedOutline?.outlineWidth ?? '0')).toBeGreaterThan(0);

  // Reduced motion keeps the global instant-transition rule.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const reduced = await page.evaluate(() => {
    const raw = getComputedStyle(document.querySelector('.sign-in__submit') as HTMLElement)
      .transitionDuration.split(',')
      .map((value) => value.trim());
    const durationsMs = raw.map((value) => {
      if (value.endsWith('ms')) return Number.parseFloat(value);
      if (value.endsWith('s')) return Number.parseFloat(value) * 1000;
      return Number.POSITIVE_INFINITY;
    });
    return {
      raw,
      durationsMs,
      scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
    };
  });
  expect(reduced.raw.length).toBeGreaterThan(0);
  expect(
    reduced.durationsMs.every((value) => value <= 0.02),
    `reduced durations: ${reduced.raw.join(', ')}`,
  ).toBe(true);
  expect(reduced.scrollBehavior).toBe('auto');
  await page.emulateMedia({ reducedMotion: null });
});

test('friends, login and error screens keep geometry, inner scroll and safe-area chrome', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const px = (value: string) => Number.parseFloat(value);
  const innerScroller = async (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        overflowY: cs.overflowY,
        overscrollBehavior: cs.overscrollBehavior,
        paddingTop: cs.paddingTop,
        paddingRight: cs.paddingRight,
        paddingBottom: cs.paddingBottom,
        paddingLeft: cs.paddingLeft,
        scrollPaddingBottom: cs.scrollPaddingBottom,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
      };
    });
  const chrome = async (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        position: cs.position,
        display: cs.display,
        justifyContent: cs.justifyContent,
        flex: cs.flex,
        paddingBottom: cs.paddingBottom,
      };
    });
  const locked = () =>
    page.evaluate(() => ({
      doc: document.documentElement.scrollHeight,
      body: document.body.scrollHeight,
      inner: window.innerHeight,
    }));

  // Login: 390x844 approved geometry, internal scroll and safe padding.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const loginPage = await innerScroller('.page');
  expect(loginPage.overflowY).toBe('auto');
  expect(loginPage.overscrollBehavior).toBe('contain');
  expect(px(loginPage.paddingTop)).toBeCloseTo(22, 1);
  expect(px(loginPage.paddingRight)).toBeCloseTo(20, 1);
  expect(px(loginPage.paddingBottom)).toBeCloseTo(50, 1);
  expect(px(loginPage.paddingLeft)).toBeCloseTo(20, 1);
  let box = await page.locator('.postcard').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(20);
    expect(Math.round(box.y)).toBe(76);
    expect(Math.round(box.width)).toBe(350);
    expect(Math.round(box.height)).toBe(320);
  }
  box = await page.locator('.sign-in').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(20);
    expect(Math.round(box.y)).toBe(412);
    expect(Math.round(box.width)).toBe(350);
  }
  // The 390x844 frame content exceeds the shell by a few pixels: it scrolls
  // inside .page, not the document.
  expect(loginPage.scrollHeight).toBeGreaterThan(loginPage.clientHeight);
  expect(await page.locator('.page').evaluate((el) => (el.scrollTop = el.scrollHeight))).toBeGreaterThan(0);
  expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });
  await expect(page.locator('#handle')).toHaveAttribute('autocomplete', 'username');
  await expect(page.locator('#handle')).toHaveAttribute('autocapitalize', 'none');
  await expect(page.locator('#handle')).toHaveAttribute('autocorrect', 'off');
  await expect(page.locator('#handle')).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('#handle')).toHaveAttribute('enterkeyhint', 'go');

  // Login alerts/notices and short viewports stay inside the shell.
  for (const path of ['/?error=signin', '/?signedout=1']) {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 375, height: 667 },
      { width: 360, height: 640 },
      { width: 320, height: 568 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(page.locator('.sign-in__alert, .sign-in__notice')).toBeVisible();
      const scroller = await innerScroller('.page');
      expect(scroller.overflowY).toBe('auto');
      expect(scroller.overscrollBehavior).toBe('contain');
      expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
      expect(await locked()).toEqual({
        doc: viewport.height,
        body: viewport.height,
        inner: viewport.height,
      });
    }
  }

  // Desktop login 1440x900 geometry is unchanged.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const desktopLoginPage = await innerScroller('.page');
  expect(px(desktopLoginPage.paddingTop)).toBeCloseTo(32, 1);
  expect(px(desktopLoginPage.paddingLeft)).toBeCloseTo(56, 1);
  expect(px(desktopLoginPage.paddingBottom)).toBeCloseTo(48, 1);
  box = await page.locator('.postcard').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(56);
    expect(Math.round(box.y)).toBe(112);
    expect(Math.round(box.width)).toBe(640);
    expect(Math.round(box.height)).toBe(700);
  }
  box = await page.locator('.sign-in').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(816);
    expect(Math.round(box.y)).toBe(250);
    expect(Math.round(box.width)).toBe(448);
  }

  // Error 404 signed out and 500: shell lock, flex stage, centered card.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/this-page-does-not-exist', '/500']) {
    await page.goto(path);
    const stage = await innerScroller('.error-stage');
    expect(stage.overflowY).toBe('auto');
    expect(stage.overscrollBehavior).toBe('contain');
    expect(px(stage.paddingTop)).toBeCloseTo(48, 1);
    expect(px(stage.paddingRight)).toBeCloseTo(20, 1);
    expect(px(stage.paddingBottom)).toBeCloseTo(48, 1);
    expect(await page.locator('.error-stage').evaluate((el) => getComputedStyle(el).flexGrow)).toBe('1');
    box = await page.locator('.error-card').boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(Math.round(box.x + box.width / 2)).toBe(195);
      expect(Math.round(box.y + box.height / 2)).toBe(422);
    }
    expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });
  }
  // Stage scrolls internally when a short viewport plus extra content overflows.
  await page.setViewportSize({ width: 320, height: 420 });
  await page.goto('/500');
  await page.locator('.error-stage').evaluate((el) => {
    const spacer = document.createElement('div');
    spacer.style.cssText = 'flex: none; height: 400px;';
    el.append(spacer);
  });
  const shortStage = await innerScroller('.error-stage');
  expect(shortStage.scrollHeight).toBeGreaterThan(shortStage.clientHeight);
  expect(
    await page.locator('.error-stage').evaluate((el) => (el.scrollTop = el.scrollHeight)),
  ).toBeGreaterThan(0);
  expect(await locked()).toEqual({ doc: 420, body: 420, inner: 420 });

  // Friends: dave starts empty, then has a pending invite.
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'dave');
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'no mutuals yet' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mutuals', level: 2, exact: true })).toHaveCount(0);
  let dock = await page.locator('.friends-dock .dock').boundingBox();
  expect(dock).not.toBeNull();
  if (dock) expect(Math.round(dock.y)).toBe(736);
  let friendsPage = await innerScroller('.page');
  expect(friendsPage.overflowY).toBe('auto');
  expect(friendsPage.overscrollBehavior).toBe('contain');
  expect(px(friendsPage.paddingTop)).toBeCloseTo(22, 1);
  expect(px(friendsPage.paddingRight)).toBeCloseTo(20, 1);
  expect(px(friendsPage.paddingBottom)).toBeCloseTo(24, 1);
  expect(px(friendsPage.scrollPaddingBottom)).toBeCloseTo(24, 1);
  const dockFooter = await chrome('.friends-dock');
  expect(dockFooter.position).toBe('static');
  expect(dockFooter.display).toBe('flex');
  expect(dockFooter.justifyContent).toBe('center');
  expect(px(dockFooter.paddingBottom)).toBeCloseTo(23, 1);
  await expect(page.locator('#invite-handle')).toHaveAttribute('autocorrect', 'off');
  await expect(page.locator('#invite-handle')).toHaveAttribute('enterkeyhint', 'send');

  await page.locator('#invite-handle').fill('alice.test');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByRole('heading', { name: 'Pending invites', level: 2 })).toBeVisible();
  await expect(page.locator('.person-row--pending')).toHaveCount(1);
  // Pending invite rows show @handle with the full DID in the title; no
  // public avatar exists for Alice (Dave is not mutual yet), so the initial
  // chip fallback remains.
  const pendingRow = page.locator('.person-row--pending');
  const pendingAlice = fixtureMembers().alice;
  await expect(pendingRow.locator('.person__did')).toHaveText('@alice.test');
  await expect(pendingRow.locator('.person__did')).toHaveAttribute('title', pendingAlice.did);
  await expect(pendingRow.locator('img.avatar')).toHaveCount(0);
  await expect(pendingRow.locator('.avatar')).toHaveText('A');
  // A long pending list overflows inside .page while the dock footer stays put.
  await page.locator('.rows-card').evaluate((el) => {
    const row = el.querySelector('li');
    if (!row) return;
    for (let i = 0; i < 20; i += 1) el.append(row.cloneNode(true));
  });
  friendsPage = await innerScroller('.page');
  expect(friendsPage.scrollHeight).toBeGreaterThan(friendsPage.clientHeight);
  expect(
    await page.locator('.page').evaluate((el) => (el.scrollTop = el.scrollHeight)),
  ).toBeGreaterThan(0);
  expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });
  dock = await page.locator('.friends-dock .dock').boundingBox();
  expect(dock).not.toBeNull();
  if (dock) expect(Math.round(dock.y)).toBe(736);

  // Sign out dave and return to the sign-in notice.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/?signedout=1`);
  await expect(page.getByRole('status')).toHaveText("you've been signed out.");

  // Alice: incoming invite + mutuals, then decline to restore state.
  await signIn(page, 'alice');
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'Invitations for you', level: 2 })).toBeVisible();
  await expect(page.locator('.person-row--invite')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Mutuals', level: 2, exact: true })).toBeVisible();
  await expect(page.locator('.person-row--mutual')).toHaveCount(2);
  const inviteRow = page.locator('.person-row--invite');
  const members = fixtureMembers();
  // Incoming invite from Dave: handle from identity, no avatar -> chip with D.
  await expect(inviteRow.locator('.person__handle')).toHaveText('@dave.test');
  await expect(inviteRow.locator('.person__handle')).toHaveAttribute('title', members.dave.did);
  await expect(inviteRow.locator('img.avatar')).toHaveCount(0);
  await expect(inviteRow.locator('.avatar')).toHaveText('D');
  // Mutuals show @handle plus proxied avatar images from the seeded profiles.
  const bobRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${members.bob.did}"]`) });
  const bobAvatar = bobRow.locator('img.avatar');
  await expect(bobRow.locator('.person__handle')).toHaveText('@bob.test');
  await expect(bobAvatar).toHaveAttribute('src', `/avatar/${members.bob.did}`);
  await expect
    .poll(() => bobAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const carolRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${members.carol.did}"]`) });
  await expect(carolRow.locator('.person__handle')).toHaveText('@carol.test');
  await expect(carolRow.locator('img.avatar')).toHaveAttribute('src', `/avatar/${members.carol.did}`);
  await inviteRow.getByRole('button', { name: 'decline' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByRole('heading', { name: 'Invitations for you', level: 2 })).toHaveCount(0);
  await expect(page.locator('.person-row--mutual')).toHaveCount(2);
  let layoutBox = await page.locator('.friends-layout').boundingBox();
  expect(layoutBox).not.toBeNull();
  if (layoutBox) {
    expect(Math.round(layoutBox.x)).toBe(20);
    expect(Math.round(layoutBox.y)).toBe(77);
    expect(Math.round(layoutBox.width)).toBe(350);
  }

  // A long mutuals list scrolls inside .page, not the document, above the dock.
  await page.locator('.rows-card--mutuals').evaluate((el) => {
    const row = el.querySelector('li');
    if (!row) return;
    for (let i = 0; i < 20; i += 1) el.append(row.cloneNode(true));
  });
  friendsPage = await innerScroller('.page');
  expect(friendsPage.scrollHeight).toBeGreaterThan(friendsPage.clientHeight);
  expect(
    await page.locator('.page').evaluate((el) => (el.scrollTop = el.scrollHeight)),
  ).toBeGreaterThan(0);
  expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });
  dock = await page.locator('.friends-dock .dock').boundingBox();
  expect(dock).not.toBeNull();
  if (dock) expect(Math.round(dock.y)).toBe(736);

  // Desktop friends 1440x900 geometry is unchanged (dock y=792, 2 columns).
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/friends');
  dock = await page.locator('.friends-dock .dock').boundingBox();
  expect(dock).not.toBeNull();
  if (dock) {
    expect(Math.round(dock.y)).toBe(792);
    expect(Math.round(dock.x)).toBe(577);
    expect(Math.round(dock.width)).toBe(286);
  }
  const desktopFriendsPage = await innerScroller('.page');
  expect(px(desktopFriendsPage.paddingTop)).toBeCloseTo(32, 1);
  expect(px(desktopFriendsPage.paddingLeft)).toBeCloseTo(56, 1);
  expect(px(desktopFriendsPage.paddingBottom)).toBeCloseTo(48, 1);
  layoutBox = await page.locator('.friends-layout').boundingBox();
  expect(layoutBox).not.toBeNull();
  if (layoutBox) {
    expect(Math.round(layoutBox.x)).toBe(56);
    expect(Math.round(layoutBox.y)).toBe(112);
    expect(Math.round(layoutBox.width)).toBe(1208);
  }
  box = await page.locator('.circle-lists').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.round(box.x)).toBe(504);
    expect(Math.round(box.width)).toBe(760);
  }

  // Signed-in 404 keeps the top-right sign-out pill on a 44px hit target.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/this-page-does-not-exist');
  const signOut = page.locator('.error-topbar .sign-out');
  await expect(signOut).toBeVisible();
  const signOutBox = await signOut.boundingBox();
  expect(signOutBox).not.toBeNull();
  if (signOutBox) expect(Math.round(signOutBox.height)).toBeGreaterThanOrEqual(44);
  expect(await locked()).toEqual({ doc: 844, body: 844, inner: 844 });
});

test('a raw did cookie does not authenticate', async ({ page, context }) => {
  const did = process.env.CHATMO_E2E_DID;
  if (!did) throw new Error('CHATMO_E2E_DID is not set: globalSetup did not run');
  await context.addCookies([{ name: 'did', value: did, url: ORIGIN }]);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'come on in' })).toBeVisible();
});

test('an unknown sid cookie does not authenticate', async ({ page, context }) => {
  await context.addCookies([{ name: 'sid', value: 'not-a-real-session', url: ORIGIN }]);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'come on in' })).toBeVisible();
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
  for (const path of ['/login', '/logout', '/friends']) {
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
  for (const path of ['/stories', '/friends']) {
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
  const image = page.locator('.expanded-slide--selected img.story-image');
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

test('an unknown path renders the styled 404 with a way back in both states', async ({
  page,
}) => {
  const signedOut = await page.goto('/this-page-does-not-exist');
  expect(signedOut?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Lost in the circle', level: 1 }),
  ).toBeVisible();
  const signedOutCta = page.getByRole('link', { name: 'Sign in' });
  await expect(signedOutCta).toBeVisible();
  await expect(signedOutCta).toHaveAttribute('href', '/');
  await expect(page.locator('form[action="/logout"]')).toHaveCount(0);
  await expect(page.locator('main')).toContainText("This page isn't part of chatmo.");
  expect(await page.locator('main').innerText()).not.toMatch(
    /\b(private|confidential)\b/i,
  );

  await signIn(page, 'alice');
  const signedIn = await page.goto('/this-page-does-not-exist');
  expect(signedIn?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Lost in the circle', level: 1 }),
  ).toBeVisible();
  const signedInCta = page.getByRole('link', { name: 'Back to stories' });
  await expect(signedInCta).toBeVisible();
  await expect(signedInCta).toHaveAttribute('href', '/stories');
  const signOutForm = page.locator('form[action="/logout"]');
  await expect(signOutForm).toHaveAttribute('method', /post/i);
  await expect(signOutForm.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('decorative sparkles render as groups, never a lone sparkle', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'chatmo home' }).locator('svg')).toHaveCount(2);
  await expect(page.locator('.topbar__sparkles svg')).toHaveCount(2);
  await expect(page.locator('.sign-in__sparkles svg')).toHaveCount(2);
  await expect(page.locator('.sign-in__eyebrow svg')).toHaveCount(2);
  await page.goto('/this-page-does-not-exist');
  await expect(page.locator('.error-topbar .wordmark svg')).toHaveCount(2);
  await expect(page.locator('.error-sparkles svg')).toHaveCount(3);
  await page.goto('/dev/stories?screen=empty');
  await expect(page.locator('.topbar .wordmark svg')).toHaveCount(2);
  await expect(page.locator('.stories-empty svg')).toHaveCount(3);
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

  // Replaying the signed-out sid is rejected: the server-side session row is
  // gone, not just the browser cookie.
  await context.addCookies([{ name: 'sid', value: oldSid ?? '', url: ORIGIN }]);
  await page.goto('/stories');
  await expect(page).toHaveURL(`${ORIGIN}/`);
  const rejectedMedia = await page.request.get(`/media/${members.bob.did}/${validCid}`);
  expect(rejectedMedia.status()).toBe(401);
  expect(await rejectedMedia.text()).toBe('sign in first');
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
  const storyImage = page.locator('.expanded-slide--selected img.story-image');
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

test('stories no-mutuals state stays inside the locked shell at target sizes', async ({
  page,
}) => {
  // Runs before the story-upload flow gives Dave his own active story, while
  // the seeded fixture still has no mutuals and no stories for him.
  await signIn(page, 'dave');
  for (const size of [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 360, height: 640 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ]) {
    const label = `${size.width}x${size.height}`;
    await page.setViewportSize(size);
    await page.goto('/stories');
    await expect(page.getByRole('heading', { name: 'Your circle is empty' })).toBeVisible();
    await expect(page.locator('.stories-empty-wrap')).toBeVisible();
    await expectDocumentLocked(page, `no-mutuals ${label}`);
    await expect(page.getByRole('navigation', { name: 'Stories navigation' })).toBeVisible();
  }
  // Leave no dave session behind: the story-upload flow expects to own his
  // only app session so signing out queues his half of the handshake later.
  await signOut(page);
});

test('story uploads are checked by image content, with fixed error copy', async ({ page }) => {
  // Use dave (no seeded mutuals) so the accepted story does not change the
  // carousel state later tests assert on for alice's circle.
  await signIn(page, 'dave');
  await page.getByRole('link', { name: 'Share a story' }).click();
  await expect(page).toHaveURL(/\/stories\?compose=1$/);

  // Non-image bytes declared image/png are rejected; the raw validation
  // message is not shown.
  await page.locator('#story-image').setInputFiles({
    name: 'not-an-image.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?compose=1$/);
  await expect(page.getByRole('alert')).toHaveText(
    "That file isn't a JPEG, PNG or WebP image.",
  );

  // Real PNG bytes labelled application/octet-stream are accepted because the
  // server detects the type from the bytes, not the browser MIME string.
  const caption = `sniffed story ${Date.now()}`;
  await page.locator('#story-image').setInputFiles({
    name: 'story.bin',
    mimeType: 'application/octet-stream',
    buffer: PNG_BYTES,
  });
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(page.locator('.expanded-slide--selected .story-card--expanded')).toContainText(
    caption,
  );
  // Leave no dave app session behind so the queued-handshake test below can
  // revoke his OAuth grant by signing out his only session.
  await signOut(page);
});

test('friend action validation errors use fixed copy', async ({ page }) => {
  await signIn(page, 'alice');
  await page.goto('/friends');
  await page.locator('#invite-handle').fill('not a valid handle');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByRole('alert')).toHaveText('enter a valid handle or DID.');
});

test('sign-in shows mutuals stories with images and comments', async ({ page }) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  await expect(page.getByRole('heading', { name: 'Stories', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'chatmo stories' })).toContainText('chatmo');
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
  await expect(comments.locator('.comment-name').filter({ hasText: 'Carol' })).toBeVisible();
  // Story author rows and comments show the member's @handle and proxied
  // avatar image fetched from their profile (no third-party URLs in HTML).
  await expect(card.locator('.author-name')).toHaveText('Bob');
  await expect(card.locator('.author-handle')).toHaveText('@bob.test');
  const cardAvatar = card.locator('img.avatar');
  await expect(cardAvatar).toHaveAttribute('src', `/avatar/${members.bob.did}`);
  await expect
    .poll(() => cardAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const carolComment = comments
    .locator('.comment-row')
    .filter({ hasText: 'That fog looks magical!' });
  await expect(carolComment.locator('.comment-name')).toHaveText('Carol');
  await expect(carolComment.locator('.comment-handle')).toHaveText('@carol.test');
  const commentAvatar = carolComment.locator('img.comment-avatar');
  await expect(commentAvatar).toHaveAttribute('src', `/avatar/${members.carol.did}`);
  await expect
    .poll(() => commentAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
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
  const captionInput = page.locator('#story-caption');
  await expect(captionInput).toHaveAttribute('enterkeyhint', 'done');
  await expect(captionInput).toHaveAttribute('autocapitalize', 'sentences');
  await expect(captionInput).toHaveAttribute('autocomplete', 'off');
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
  const ownCommentText = `e2e own comment ${Date.now()}`;
  await expect(slide.locator('#comment-text')).toBeVisible();
  await expect(slide.locator('.comment-note')).toHaveCount(0);
  await slide.locator('#comment-text').fill(ownCommentText);
  await slide.locator('.comment-send').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(page.locator('.expanded-slide--selected .stories-comments')).toContainText(
    ownCommentText,
  );
  await expectSlideCentered(page, page.locator('.expanded-slide--selected'));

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

test('mobile expanded scrolls inside its stage and pins the comment bar', async ({ page }) => {
  const members = fixtureMembers();
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(tolerance);
  };

  // Deterministic fixture preview (5 comments on the first slide, no comments
  // on the next): comments keep their 254px inner scroll + overscroll contain
  // and the bar stays pinned while both the comments and the stage scroll.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/stories?screen=mobile-expanded');
  await expect(page.locator('.frame')).toBeVisible();
  const previewComments = page.locator('.expanded-slide').first().locator('.stories-comments');
  const previewBar = page.locator('.expanded-slide').first().locator('.comment-bar');
  const previewCommentsBox = await previewComments.boundingBox();
  const previewBarBox = await previewBar.boundingBox();
  expect(previewCommentsBox).not.toBeNull();
  expect(previewBarBox).not.toBeNull();
  if (previewCommentsBox && previewBarBox) {
    near(previewCommentsBox.width, 349.77, 'preview comments width');
    near(previewBarBox.x, 20, 'preview bar x');
    near(previewBarBox.y, 750, 'preview bar y');
    near(previewBarBox.width, 350, 'preview bar width');
    near(previewBarBox.height, 64, 'preview bar height');
  }
  const previewScrollState = await previewComments.evaluate((el) => ({
    overflowY: getComputedStyle(el).overflowY,
    overscroll: getComputedStyle(el).overscrollBehavior,
    maxHeight: getComputedStyle(el).maxHeight,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(previewScrollState.overflowY).toBe('auto');
  expect(previewScrollState.overscroll).toBe('contain');
  expect(previewScrollState.maxHeight).toBe('254px');
  expect(previewScrollState.scrollHeight).toBeGreaterThan(previewScrollState.clientHeight);
  await previewComments.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(async () => Math.abs(((await previewBar.boundingBox())?.y ?? Infinity) - 750))
    .toBeLessThan(1);
  // Zero comments on the next slide still fills the card width (fluid).
  const secondSlide = page.locator('.expanded-slide').nth(1);
  const secondCard = await secondSlide.locator('.story-card--expanded').boundingBox();
  const secondComments = secondSlide.locator('.stories-comments');
  await expect(secondComments).toContainText('No comments yet.');
  const secondCommentsBox = await secondComments.boundingBox();
  expect(secondCard).not.toBeNull();
  expect(secondCommentsBox).not.toBeNull();
  if (secondCard && secondCommentsBox) {
    near(secondCommentsBox.width, secondCard.width, 'zero-comment panel width');
  }

  // Own story with a long caption: the same comment bar sits in the sticky
  // footer slot, and the caption wraps inside the fluid card. Use dave
  // (no seeded mutuals) so posting this story does not add another own-story
  // slide to alice's shared carousel, and sign him out again afterwards.
  await signIn(page, 'dave');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/stories?compose=1');
  const caption = `long caption ${Date.now()} ${'golden hour above the violet ridge '.repeat(7)}`.slice(0, 180).trim();
  await page.locator('#story-image').setInputFiles({
    name: 'story.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const ownSlide = page.locator('.expanded-slide--selected');
  const ownInner = ownSlide.locator('.expanded-inner');
  const ownBar = ownSlide.locator('.comment-bar');
  await expect(ownBar).toBeVisible();
  await expect(ownSlide.locator('.comment-note')).toHaveCount(0);
  await expect(ownSlide.locator('#comment-text')).toBeVisible();
  const ownCaption = ownSlide.locator('.story-card--expanded .caption');
  await expect(ownCaption).toContainText(caption);
  const ownCaptionState = await ownCaption.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    height: el.getBoundingClientRect().height,
    lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
  }));
  expect(ownCaptionState.scrollWidth).toBeLessThanOrEqual(ownCaptionState.clientWidth + 1);
  expect(ownCaptionState.height).toBeGreaterThan(ownCaptionState.lineHeight * 1.5);
  const ownCardBox = await ownSlide.locator('.story-card--expanded').boundingBox();
  const ownBarBox = await ownBar.boundingBox();
  expect(ownCardBox).not.toBeNull();
  expect(ownBarBox).not.toBeNull();
  if (ownCardBox && ownBarBox) {
    near(ownCardBox.x, 20.11, 'own card x');
    near(ownCardBox.width, 349.77, 'own card width');
    near(ownCardBox.height, 623.58, 'own card height');
    near(ownBarBox.x, 20, 'own bar x');
    near(ownBarBox.y, 750, 'own bar y');
    near(ownBarBox.width, 350, 'own bar width');
    near(ownBarBox.height, 64, 'own bar height');
  }
  expect(
    await ownBar.evaluate((el) => getComputedStyle(el).position),
  ).toBe('sticky');
  const ownInnerState = await ownInner.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    overflowY: getComputedStyle(el).overflowY,
    overscroll: getComputedStyle(el).overscrollBehavior,
    scrollPaddingBottom: getComputedStyle(el).scrollPaddingBottom,
  }));
  expect(ownInnerState.overflowY).toBe('auto');
  expect(ownInnerState.overscroll).toBe('contain');
  expect(ownInnerState.scrollPaddingBottom).toBe('114px');
  expect(ownInnerState.scrollHeight).toBeGreaterThan(ownInnerState.clientHeight);

  // Sign dave out (revoking his OAuth session) before the alice checks below
  // and the later mutual/invite flow.
  await signOut(page);
  await signIn(page, 'alice');

  // Fluid bed at the approved 390x844 size and continuous scaling at the
  // other mobile sizes + landscape (same formula, no per-size shapes).
  const matrix = [
    {
      width: 390,
      height: 844,
      card: { x: 20.11, y: 106.39, width: 349.77, height: 623.58 },
      bar: { x: 20, y: 750, width: 350, height: 64 },
    },
    {
      width: 375,
      height: 667,
      card: { x: 62.25, y: 106.39, width: 250.5, height: 446.59 },
      bar: { x: 20, y: 573, width: 335, height: 64 },
    },
    {
      width: 360,
      height: 640,
      card: { x: 60, y: 106.39, width: 240, height: 427.88 },
      bar: { x: 20, y: 546, width: 320, height: 64 },
    },
    {
      width: 320,
      height: 568,
      card: { x: 40, y: 106.39, width: 240, height: 427.88 },
      bar: { x: 20, y: 474, width: 280, height: 64 },
    },
    {
      width: 844,
      height: 390,
      card: { x: 302, y: 106.39, width: 240, height: 427.88 },
      bar: { x: 247, y: 296, width: 350, height: 64 },
    },
  ];
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  for (const expected of matrix) {
    const label = `${expected.width}x${expected.height}`;
    await page.setViewportSize({ width: expected.width, height: expected.height });
    await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
    await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
    const slide = page.locator('.expanded-slide--selected');
    await expect(slide.locator('.story-card--expanded')).toBeVisible();
    const lock = await page.evaluate(() => {
      const shell = document.querySelector<HTMLElement>('.app-shell');
      const shellStyle = shell ? getComputedStyle(shell) : null;
      const track = document.querySelector<HTMLElement>('.expanded-track');
      return {
        doc: document.documentElement.scrollHeight,
        body: document.body.scrollHeight,
        innerHeight: window.innerHeight,
        docWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
        bodyOverscroll: getComputedStyle(document.body).overscrollBehavior,
        bodyOverflow: getComputedStyle(document.body).overflow,
        shellCount: document.querySelectorAll('.app-shell').length,
        shellHeight: shell?.getBoundingClientRect().height,
        shellOverflowY: shellStyle?.overflowY,
        shellOverscroll: shellStyle?.overscrollBehavior,
        trackOverscrollX: track ? getComputedStyle(track).overscrollBehaviorX : null,
      };
    });
    expect(lock.doc, `${label}: document scrollHeight`).toBe(lock.innerHeight);
    expect(lock.body, `${label}: body scrollHeight`).toBe(lock.innerHeight);
    expect(lock.docWidth, `${label}: document scrollWidth`).toBeLessThanOrEqual(lock.innerWidth);
    expect(lock.rootOverscroll, `${label}: root overscroll`).toBe('none');
    expect(lock.bodyOverscroll, `${label}: body overscroll`).toBe('none');
    expect(lock.bodyOverflow, `${label}: body overflow`).toBe('hidden');
    expect(lock.shellCount, `${label}: shell count`).toBe(1);
    expect(lock.shellHeight, `${label}: shell height`).toBeGreaterThan(0);
    expect(
      Math.abs((lock.shellHeight ?? 0) - lock.innerHeight),
      `${label}: shell height matches viewport`,
    ).toBeLessThanOrEqual(1);
    expect(lock.shellOverflowY, `${label}: shell overflow`).toBe('hidden');
    expect(lock.shellOverscroll, `${label}: shell overscroll`).toBe('none');
    expect(lock.trackOverscrollX, `${label}: expanded track overscroll-x`).toBe('contain');
    const touch = await slide.evaluate((el) => {
      const style = (selector: string) => {
        const node = el.querySelector<HTMLElement>(selector);
        return node ? getComputedStyle(node) : null;
      };
      return {
        commentsSelect: style('.stories-comments')?.userSelect,
        commentTextSelect: style('.comment-text')?.userSelect,
        captionSelect: style('.story-card--expanded .caption')?.userSelect,
        inputTouch: style('input.comment-input')?.touchAction,
        inputSelect: style('input.comment-input')?.userSelect,
        sendTouch: style('.comment-send')?.touchAction,
      };
    });
    expect(touch.commentsSelect, `${label}: comments selectable`).toBe('text');
    expect(touch.commentTextSelect, `${label}: comment text selectable`).toBe('text');
    expect(touch.captionSelect, `${label}: caption selectable`).toBe('text');
    expect(touch.inputTouch, `${label}: comment input touch-action`).toBe('manipulation');
    expect(touch.inputSelect, `${label}: comment input selectable`).toBe('text');
    expect(touch.sendTouch, `${label}: comment send touch-action`).toBe('manipulation');

    const inner = slide.locator('.expanded-inner');
    const innerState = await inner.evaluate((el) => ({
      overflowY: getComputedStyle(el).overflowY,
      overscroll: getComputedStyle(el).overscrollBehavior,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
    }));
    expect(innerState.overflowY, `${label}: inner overflow`).toBe('auto');
    expect(innerState.overscroll, `${label}: inner overscroll`).toBe('contain');
    expect(innerState.scrollHeight, `${label}: inner overflow height`).toBeGreaterThan(
      innerState.clientHeight,
    );
    expect(innerState.scrollTop, `${label}: initial inner scrollTop`).toBe(0);

    const cardBox = await slide.locator('.story-card--expanded').boundingBox();
    const commentsBox = await slide.locator('.stories-comments').boundingBox();
    const bar = slide.locator('.comment-bar');
    const barBox = await bar.boundingBox();
    const stageBox = await slide.locator('.expanded-stage').boundingBox();
    expect(cardBox, `${label}: card box`).not.toBeNull();
    expect(commentsBox, `${label}: comments box`).not.toBeNull();
    expect(barBox, `${label}: bar box`).not.toBeNull();
    expect(stageBox, `${label}: stage box`).not.toBeNull();
    // The same continuous formula drives every size; the reference table
    // below only checks the approved design measurements, not per-size shapes.
    if (cardBox && stageBox) {
      const fluidCardW = Math.min(
        stageBox.width - 40,
        Math.max(240, Math.min(350, ((stageBox.height - 130) * 350) / 624)),
      );
      near(cardBox.width, fluidCardW, `${label} fluid formula card width`, 1.5);
      expect(
        Math.abs(cardBox.height / cardBox.width - 624 / 350),
        `${label}: 350:624 aspect ratio`,
      ).toBeLessThan(0.01);
    }
    if (cardBox && commentsBox && barBox) {
      near(cardBox.x, expected.card.x, `${label} card x`);
      near(cardBox.y, expected.card.y, `${label} card y`);
      near(cardBox.width, expected.card.width, `${label} card width`);
      near(cardBox.height, expected.card.height, `${label} card height`);
      near(commentsBox.width, expected.card.width, `${label} comments width`);
      near(barBox.x, expected.bar.x, `${label} bar x`);
      near(barBox.y, expected.bar.y, `${label} bar y`);
      near(barBox.width, expected.bar.width, `${label} bar width`);
      near(barBox.height, expected.bar.height, `${label} bar height`);
      expect(barBox.y + barBox.height, `${label}: bar within viewport`).toBeLessThanOrEqual(
        expected.height + 1,
      );
      if (stageBox) {
        near(
          barBox.width,
          Math.min(350, stageBox.width - 40),
          `${label} fluid bar width`,
          1.5,
        );
      }
    }
    expect(await bar.evaluate((el) => getComputedStyle(el).position), `${label}: bar position`).toBe(
      'sticky',
    );
    const input = bar.locator('input.comment-input');
    await expect(input).toHaveAttribute('enterkeyhint', 'send');
    await expect(input).toHaveAttribute('autocorrect', 'off');
    await expect(input).toHaveAttribute('autocapitalize', 'sentences');
    expect(await input.evaluate((el) => getComputedStyle(el).fontSize), `${label}: touch input`).toBe(
      '16px',
    );

    // Scroll the stage content: the card/comments move, the bar stays pinned.
    const beforeCardY = cardBox?.y ?? 0;
    const beforeBarY = barBox?.y ?? 0;
    await inner.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(() => inner.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const afterCardBox = await slide.locator('.story-card--expanded').boundingBox();
    const afterBarBox = await bar.boundingBox();
    expect(afterCardBox, `${label}: scrolled card box`).not.toBeNull();
    expect(afterBarBox, `${label}: scrolled bar box`).not.toBeNull();
    if (afterCardBox && afterBarBox) {
      expect(afterCardBox.y, `${label}: card scrolled`).toBeLessThan(beforeCardY - 10);
      near(afterBarBox.y, beforeBarY, `${label} sticky bar y`);
    }
  }

  // Unlisted intermediate viewport (412x732): continuous formula, same
  // aspect ratio, centered sticky bar and locked document (no per-viewport
  // shape table involved).
  await page.setViewportSize({ width: 412, height: 732 });
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const intermediateSlide = page.locator('.expanded-slide--selected');
  await expect(intermediateSlide.locator('.story-card--expanded')).toBeVisible();
  const intermediateState = await page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('.app-shell');
    return {
      doc: document.documentElement.scrollHeight,
      body: document.body.scrollHeight,
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      docWidth: document.documentElement.scrollWidth,
      rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
      bodyOverflow: getComputedStyle(document.body).overflow,
      shellHeight: shell?.getBoundingClientRect().height,
    };
  });
  expect(intermediateState.doc, 'expanded intermediate: document scrollHeight').toBe(
    intermediateState.innerHeight,
  );
  expect(intermediateState.body, 'expanded intermediate: body scrollHeight').toBe(
    intermediateState.innerHeight,
  );
  expect(intermediateState.docWidth, 'expanded intermediate: no horizontal overflow').toBeLessThanOrEqual(
    intermediateState.innerWidth,
  );
  expect(intermediateState.rootOverscroll, 'expanded intermediate: root overscroll').toBe('none');
  expect(intermediateState.bodyOverflow, 'expanded intermediate: body overflow').toBe('hidden');
  expect(Math.abs((intermediateState.shellHeight ?? 0) - 732), 'expanded intermediate: shell height').toBeLessThanOrEqual(1);
  const intermediateCard = await intermediateSlide
    .locator('.story-card--expanded')
    .boundingBox();
  const intermediateBar = await intermediateSlide.locator('.comment-bar').boundingBox();
  const intermediateStage = await intermediateSlide.locator('.expanded-stage').boundingBox();
  expect(intermediateCard, 'expanded intermediate: card').not.toBeNull();
  expect(intermediateBar, 'expanded intermediate: bar').not.toBeNull();
  expect(intermediateStage, 'expanded intermediate: stage').not.toBeNull();
  if (intermediateCard && intermediateBar && intermediateStage) {
    const fluidCardW = Math.min(
      intermediateStage.width - 40,
      Math.max(240, Math.min(350, ((intermediateStage.height - 130) * 350) / 624)),
    );
    near(intermediateCard.width, fluidCardW, 'expanded intermediate: fluid card width', 1.5);
    expect(
      Math.abs(intermediateCard.height / intermediateCard.width - 624 / 350),
      'expanded intermediate: 350:624 aspect ratio',
    ).toBeLessThan(0.01);
    near(
      intermediateCard.x + intermediateCard.width / 2,
      412 / 2,
      'expanded intermediate: card centered',
      1.5,
    );
    near(
      intermediateBar.width,
      Math.min(350, intermediateStage.width - 40),
      'expanded intermediate: fluid bar width',
      1.5,
    );
    near(intermediateBar.x + intermediateBar.width / 2, 412 / 2, 'expanded intermediate: bar centered', 1.5);
    near(intermediateBar.y, 732 - 94, 'expanded intermediate: bar y');
  }

  // Keyboard-open approximation: a shorter visible viewport shrinks the shell,
  // the inner scrollport and the height-aware card while the bar stays pinned.
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const shortSlide = page.locator('.expanded-slide--selected');
  await shortSlide.locator('input.comment-input').focus();
  const shortCard = await shortSlide.locator('.story-card--expanded').boundingBox();
  const shortBar = await shortSlide.locator('.comment-bar').boundingBox();
  expect(shortCard).not.toBeNull();
  expect(shortBar).not.toBeNull();
  if (shortCard && shortBar) {
    near(shortCard.width, 240, 'short viewport card width');
    near(shortCard.height, 427.88, 'short viewport card height');
    near(shortBar.x, 20, 'short viewport bar x');
    near(shortBar.y, 406, 'short viewport bar y');
    near(shortBar.width, 350, 'short viewport bar width');
  }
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

test('invite by handle, queued handshake, mutual stories, comments and unfriend both sides', async ({
  page,
}) => {
  // Capture Alice's current own story, then leave her page so Dave can invite
  // her. The story-upload test signs Dave out, so his only app session is the
  // one below; signing out revokes his OAuth grant and forces his half of the
  // membership handshake to queue when Alice accepts.
  await signIn(page, 'alice');
  await page.goto('/stories');
  const aliceStoryKey = await ownStoryKey(page);
  const aliceDid = aliceStoryKey.split('/')[0];
  await signOut(page);

  await signIn(page, 'dave');
  await page.goto('/stories');
  const daveStoryKey = await ownStoryKey(page);
  const daveDid = daveStoryKey.split('/')[0];
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'your circle', level: 1 })).toBeVisible();
  // Top-right sign-out and the shared dock's active friends link.
  const signOutForm = page.locator('header .sign-out-form');
  await expect(signOutForm).toHaveAttribute('method', /post/i);
  await expect(signOutForm).toHaveAttribute('action', '/logout');
  await expect(signOutForm.getByRole('button', { name: 'Sign out' })).toBeVisible();
  const dock = page.getByRole('navigation', { name: 'Stories navigation' });
  await expect(dock.getByRole('link', { name: 'friends' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(dock.getByRole('link', { name: 'gallery' })).not.toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByLabel('Handle or DID')).toHaveAttribute('id', 'invite-handle');
  await page.locator('#invite-handle').fill('alice.test');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByRole('heading', { name: 'Pending invites', level: 2 })).toBeVisible();
  await expect(page.locator(`.person-row--pending .person__did[title="${aliceDid}"]`)).toBeVisible();

  // Dave signs out (revoking his stored OAuth session) before Alice accepts,
  // so acceptance applies Alice's half and queues Dave's half.
  await signOut(page);

  await signIn(page, 'alice');
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'Invitations for you', level: 2 })).toBeVisible();
  const inviteRow = page
    .locator('.person-row--invite')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(inviteRow).toBeVisible();
  await inviteRow.getByRole('button', { name: 'accept' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(page.getByRole('heading', { name: 'Mutuals', level: 2 })).toBeVisible();
  const aliceMutuals = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(aliceMutuals).toBeVisible();

  // Dave's queued half means Alice cannot see his story yet.
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(daveStoryKey);
  await signOut(page);

  // Dave's next signed-in visit applies his queued membership half, then both
  // feeds show the other account's story.
  await signIn(page, 'dave');
  await page.goto('/friends');
  await expect(
    page
      .locator('.person-row--mutual')
      .filter({ has: page.locator(`.person__handle[title="${aliceDid}"]`) }),
  ).toBeVisible();
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(aliceStoryKey);
  await signOut(page);

  // Alice sees Dave's story, its media loads, and she comments in his space.
  await signIn(page, 'alice');
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(daveStoryKey);
  await openStory(page, daveStoryKey);
  const daveSlide = page.locator('.expanded-slide--selected');
  await expect(daveSlide.locator('.story-card--expanded')).toBeVisible();
  const daveImage = daveSlide.locator('img.story-image');
  await expect(daveImage).toBeVisible();
  await expect
    .poll(() => daveImage.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const aliceCommentText = `alice on dave ${Date.now()}`;
  await page.locator('#comment-text').fill(aliceCommentText);
  await daveSlide.getByRole('button', { name: 'Send comment' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const daveComments = page.locator('.expanded-slide--selected .stories-comments');
  await expect(daveComments.getByText(aliceCommentText)).toBeVisible();
  await expect(
    page.locator('.expanded-slide--selected .comment-row').filter({ hasText: aliceCommentText }).locator('.comment-name'),
  ).toHaveText('Alice');
  await signOut(page);

  // Dave sees Alice's story, media serves through /media/..., and he comments
  // in her space. He then signs out, revoking his OAuth grant again.
  await signIn(page, 'dave');
  await page.goto('/stories');
  expect(await railStoryKeys(page)).toContain(aliceStoryKey);
  await openStory(page, aliceStoryKey);
  const aliceSlide = page.locator('.expanded-slide--selected');
  await expect(aliceSlide.locator('.story-card--expanded')).toBeVisible();
  const aliceImage = aliceSlide.locator('img.story-image');
  await expect(aliceImage).toBeVisible();
  await expect
    .poll(() => aliceImage.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const aliceMediaSrc = await aliceImage.getAttribute('src');
  expect(aliceMediaSrc).toMatch(/^\/media\/did:plc:[^/]+\/bafkrei[a-z0-9]+$/);
  const mutualMedia = await page.request.get(aliceMediaSrc ?? '');
  expect(mutualMedia.status()).toBe(200);
  expect(mutualMedia.headers()['content-type']).toMatch(/^image\//);
  expect((await mutualMedia.body()).byteLength).toBeGreaterThan(0);
  const daveCommentText = `dave on alice ${Date.now()}`;
  await page.locator('#comment-text').fill(daveCommentText);
  await aliceSlide.getByRole('button', { name: 'Send comment' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const aliceComments = page.locator('.expanded-slide--selected .stories-comments');
  await expect(aliceComments.getByText(daveCommentText)).toBeVisible();
  await expect(
    page.locator('.expanded-slide--selected .comment-row').filter({ hasText: daveCommentText }).locator('.comment-name'),
  ).toHaveText('Dave');
  await signOut(page);

  // Alice sees Dave's comment on her own story, then unfriends Dave. Her own
  // roster clears immediately, her feed drops Dave's story and his comment is
  // no longer listed; Dave's removal half is queued because he signed out.
  await signIn(page, 'alice');
  await page.goto('/stories');
  await openStory(page, aliceStoryKey);
  await expect(
    page.locator('.expanded-slide--selected .stories-comments').getByText(daveCommentText),
  ).toBeVisible();
  await page.goto('/friends');
  const daveRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(daveRow).toBeVisible();
  await daveRow.getByRole('button', { name: 'remove' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/friends`);
  await expect(
    page.locator('.person-row--mutual').filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) }),
  ).toHaveCount(0);
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(daveStoryKey);
  await openStory(page, aliceStoryKey);
  await expect(
    page.locator('.expanded-slide--selected .stories-comments').getByText(daveCommentText),
  ).toHaveCount(0);
  await signOut(page);

  // Dave's next visit clears the queued removal: his roster and feed are
  // own-only and Alice's blob is denied to the non-mutual.
  await signIn(page, 'dave');
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'your circle', level: 1 })).toBeVisible();
  await expect(
    page.locator('.person-row--mutual').filter({ has: page.locator(`.person__handle[title="${aliceDid}"]`) }),
  ).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'no mutuals yet' })).toBeVisible();
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(aliceStoryKey);
  const nonMutualMedia = await page.request.get(aliceMediaSrc ?? '');
  expect(nonMutualMedia.status()).toBe(404);
  expect(await nonMutualMedia.text()).toBe('not found');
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

test('stories rail scales continuously with the viewport without scrolling the document', async ({
  page,
}) => {
  await signIn(page, 'alice');

  const portraitSizes = [
    { width: 390, height: 844, cardW: 306, cardH: 480, x: 42 },
    { width: 375, height: 667, cardW: 247, cardH: 387 },
    { width: 360, height: 640, cardW: 230, cardH: 360 },
    { width: 320, height: 568, cardW: 184, cardH: 288 },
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
  await expect(page.getByText('tap to share')).toBeVisible();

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

    await page.goto('/stories?compose=1');
    await expect(page.locator('.compose-body')).toBeVisible();
    await expectDocumentLocked(page, `composer ${label}`);

    await page.goto('/stories?story=did:plc:expired/expired-story');
    await expect(
      page.getByRole('heading', { name: 'This story has expired' }),
    ).toBeVisible();
    await expectDocumentLocked(page, `expired ${label}`);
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
  const firstComments = await firstSlide.locator('.stories-comments').innerText();
  const secondComments = await secondSlide.locator('.stories-comments').innerText();
  expect(secondComments).not.toBe(firstComments);

  // Next jumps to the adjacent slide anchor: centered, distinct story and
  // comments; pointing back moves to the first slide again.
  await carousel.locator('a.expanded-arrow--next').click();
  await expect(page).toHaveURL(new RegExp(`#${secondId ?? ''}$`));
  await expectSlideCentered(page, secondSlide);
  await expect(secondSlide).toHaveAttribute('data-active', 'true');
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
});

test('desktop expanded carousel is a continuous scroll-focus track with near-fullscreen expand', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'alice');

  // Post alice's own story so the carousel has a first (own), a middle and a
  // last slide regardless of test ordering.
  await page.getByRole('link', { name: 'Share a story' }).click();
  await expect(page).toHaveURL(/\/stories\?compose=1$/);
  const caption = `j11 continuous story ${Date.now()}`;
  await page.locator('#story-image').setInputFiles({
    name: 'story.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  // No decorative fake peeks anymore: neighbors are real slides in one track.
  await expect(page.locator('.expanded-peeks')).toHaveCount(0);
  await expect(page.locator('.expanded-peek')).toHaveCount(0);

  const carousel = page.locator('.expanded-carousel');
  const track = carousel.locator('.expanded-track');
  const slides = page.locator('.expanded-slide');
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

  // Mobile 390 expanded stays the full-width swipe slide: 350x624 card at
  // x=20, no horizontal overflow and no desktop dimming.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/stories?story=${encodeURIComponent(firstKey ?? '')}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const mobileSlide = page.locator('.expanded-slide--selected');
  await expect(mobileSlide).toHaveAttribute('data-active', 'true');
  await expectSlideCentered(page, mobileSlide);
  const mobileCard = await cardBox(mobileSlide);
  expect(Math.round(mobileCard.x)).toBe(20);
  expect(mobileCard.y).toBeGreaterThan(106.1);
  expect(mobileCard.y).toBeLessThan(106.7);
  expect(Math.round(mobileCard.width)).toBe(350);
  expect(Math.round(mobileCard.height)).toBe(624);
  expect((await styleOf(mobileSlide)).opacity).toBe(1);
  expect(await page.locator('.expanded-peeks').count()).toBe(0);
  expect(await page.locator('.expanded-peek').count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
