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

async function expectStoryComposerOpen(page: Page): Promise<void> {
  const composer = page.locator('.story-composer[data-open="true"]');
  await expect(composer).toBeVisible();
  await expect(composer).toHaveAttribute('role', 'dialog');
}

async function chooseStoryFile(
  page: Page,
  inputSelector = '#story-image-library',
  buffer: Buffer = PNG_BYTES,
): Promise<void> {
  await page.locator(inputSelector).setInputFiles({
    name: 'story.png',
    mimeType: 'image/png',
    buffer,
  });
  await expectStoryComposerOpen(page);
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

// Wait for the 280ms chat-sheet slide transition to finish before measuring.
async function expectSheetSettled(slide: Locator): Promise<void> {
  await expect(slide.locator('.stories-comments')).toBeVisible();
  await expect
    .poll(() =>
      slide.locator('.stories-comments').evaluate((el) => getComputedStyle(el).transform),
    )
    .toBe('matrix(1, 0, 0, 1, 0, 0)');
}

interface DragOptions {
  steps?: number;
  delayMs?: number;
}

// Deterministic synthetic pointer drag (bubbles through the D18 gesture layer
// exactly like a real pointer without depending on wall-clock timing).
async function pointerDrag(
  page: Page,
  selector: string,
  dx: number,
  dy: number,
  options: DragOptions = {},
): Promise<void> {
  const steps = options.steps ?? 6;
  const delayMs = options.delayMs ?? 0;
  await page.evaluate(
    async ({ selector, dx, dy, steps, delayMs }) => {
      const target = document.querySelector(selector);
      if (!(target instanceof Element)) throw new Error(`pointerDrag target missing: ${selector}`);
      const rect = target.getBoundingClientRect();
      const startX = Math.round(rect.left + rect.width / 2);
      const startY = Math.round(rect.top + rect.height / 2);
      const make = (type: string, x: number, y: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 7,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: x,
          clientY: y,
        });
      target.dispatchEvent(make('pointerdown', startX, startY));
      for (let i = 1; i <= steps; i += 1) {
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
        window.dispatchEvent(
          make('pointermove', startX + (dx * i) / steps, startY + (dy * i) / steps),
        );
      }
      window.dispatchEvent(make('pointerup', startX + dx, startY + dy));
    },
    { selector, dx, dy, steps, delayMs },
  );
}

// Deterministic synthetic touch drag (for the message-list pull-down path).
async function touchDrag(
  page: Page,
  selector: string,
  dx: number,
  dy: number,
): Promise<void> {
  await page.evaluate(
    ({ selector, dx, dy }) => {
      const target = document.querySelector(selector);
      if (!(target instanceof Element)) throw new Error(`touchDrag target missing: ${selector}`);
      const rect = target.getBoundingClientRect();
      const startX = Math.round(rect.left + rect.width / 2);
      const startY = Math.round(rect.top + rect.height / 2);
      const makeTouch = (x: number, y: number) =>
        new Touch({
          identifier: 9,
          target,
          clientX: x,
          clientY: y,
          pageX: x,
          pageY: y,
          screenX: x,
          screenY: y,
        });
      const fire = (type: string, x: number, y: number) => {
        const touch = makeTouch(x, y);
        const active = type === 'touchend' ? [] : [touch];
        target.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            touches: active,
            targetTouches: active,
            changedTouches: [touch],
          }),
        );
      };
      fire('touchstart', startX, startY);
      fire('touchmove', startX + dx * 0.3, startY + dy * 0.3);
      fire('touchmove', startX + dx, startY + dy);
      fire('touchend', startX + dx, startY + dy);
    },
    { selector, dx, dy },
  );
}

function relativeLuminance(rgb: [number, number, number]): number {
  const linear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb.map(linear);
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function compositeRgb(
  foreground: [number, number, number],
  alpha: number,
  background: [number, number, number],
): [number, number, number] {
  return [0, 1, 2].map((index) =>
    Math.round((foreground[index] ?? 0) * alpha + (background[index] ?? 0) * (1 - alpha)),
  ) as [number, number, number];
}

async function expectDocumentLocked(page: Page, label: string): Promise<void> {
  const state = await page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('.app-shell');
    const shellStyle = shell ? getComputedStyle(shell) : null;
    const scrollers = Array.from(
      document.querySelectorAll<HTMLElement>('.composer-scroll, .stories-empty-wrap'),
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
  // /stories has no sign-out control and D35 hides the dock's friends label;
  // Sign out lives in the /profile settings section (#101).
  if (new URL(page.url()).pathname !== '/profile') {
    await page.goto('/profile');
  }
  await expect(page.getByRole('heading', { name: 'your circle', level: 2 })).toBeVisible();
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

  // The profile hub is signed-in only too; /friends retires to /profile.
  for (const path of ['/profile', '/friends']) {
    await page.goto(path);
    await expect(page).toHaveURL(`${ORIGIN}/`);
    await expect(page.getByRole('heading', { name: 'come on in', level: 1 })).toBeVisible();
  }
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
    await page.goto('/stories');
    await chooseStoryFile(page);
    await expectLocked(`composer ${viewport.width}x${viewport.height}`);
    await page.goto('/profile');
    await expectLocked(`profile ${viewport.width}x${viewport.height}`);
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

  // Profile hub: dave starts empty, then has a pending invite.
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'dave');
  await page.goto('/profile');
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

  await page.locator('#invite-handle').fill('bob.test');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Pending invites', level: 2 })).toBeVisible();
  await expect(page.locator('.person-row--pending')).toHaveCount(1);
  // Pending invite rows show @handle with the full DID in the title; no
  // public avatar exists for Bob (Dave is not mutual yet), so the initial
  // chip fallback remains.
  const pendingRow = page.locator('.person-row--pending');
  const pendingBob = fixtureMembers().bob;
  await expect(pendingRow.locator('.person__did')).toHaveText('@bob.test');
  await expect(pendingRow.locator('.person__did')).toHaveAttribute('title', pendingBob.did);
  await expect(pendingRow.locator('img.avatar')).toHaveCount(0);
  await expect(pendingRow.locator('.avatar')).toHaveText('B');
  // A long pending list overflows inside .page while the dock footer stays put.
  await page
    .locator('.rows-card:not(.settings-card)')
    .evaluate((el) => {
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

  // Bob: incoming invite + mutuals, then decline to restore state. (Using
  // Bob here keeps the 24h decline cooldown away from the Dave/Alice flow.)
  await signIn(page, 'bob');
  await page.goto('/profile');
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
  const aliceRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${members.alice.did}"]`) });
  const aliceAvatar = aliceRow.locator('img.avatar');
  await expect(aliceRow.locator('.person__handle')).toHaveText('@alice.test');
  await expect(aliceAvatar).toHaveAttribute('src', `/avatar/${members.alice.did}`);
  await expect
    .poll(() => aliceAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  const carolRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${members.carol.did}"]`) });
  await expect(carolRow.locator('.person__handle')).toHaveText('@carol.test');
  await expect(carolRow.locator('img.avatar')).toHaveAttribute('src', `/avatar/${members.carol.did}`);
  await inviteRow.getByRole('button', { name: 'decline' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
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

  // Desktop friends 1440x900 geometry (dock 224px D35, y=792, 2 columns).
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/profile');
  dock = await page.locator('.friends-dock .dock').boundingBox();
  expect(dock).not.toBeNull();
  if (dock) {
    expect(Math.round(dock.y)).toBe(792);
    expect(Math.round(dock.x)).toBe(608);
    expect(Math.round(dock.width)).toBe(224);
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
  for (const path of ['/login', '/logout', '/profile']) {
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
  for (const path of ['/stories', '/profile']) {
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

test('D35 profile button shows avatar or initials, links to /profile and retires /friends', async ({
  page,
}) => {
  const members = fixtureMembers();

  // Alice has a seeded space avatar; the button frame is the three-sparkle
  // empty motif in a 44px hit target on the normal stories top bar.
  await signIn(page, 'alice');
  await page.goto('/stories');
  const profileLink = page.getByRole('link', { name: 'Your profile' });
  await expect(profileLink).toHaveAttribute('href', '/profile');
  const profileBox = await profileLink.boundingBox();
  expect(profileBox).not.toBeNull();
  if (profileBox) {
    expect(Math.round(profileBox.width)).toBe(44);
    expect(Math.round(profileBox.height)).toBe(44);
  }
  await expect(profileLink.locator('.sparkle-group--empty svg')).toHaveCount(3);
  await expect(page.locator('.topbar .wordmark svg')).toHaveCount(2);
  const profileAvatar = profileLink.locator('img.profile-button__avatar');
  await expect(profileAvatar).toHaveAttribute('src', `/avatar/${members.alice.did}`);
  await expect(profileAvatar).toHaveAttribute('alt', '');
  await expect
    .poll(() => profileAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  // The expanded view keeps its close link instead of the profile button.
  const memberStoryKey = `${members.bob.did}/3n4tvsdxz2222`;
  const shortDid = (did: string) =>
    did.length > 16 ? `${did.slice(0, 12)}…${did.slice(-4)}` : did;
  await page.goto(`/stories?story=${encodeURIComponent(memberStoryKey)}`);
  await expect(page.locator('.expanded-slide--selected')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Close story' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Your profile' })).toHaveCount(0);

  // The profile button lands on the read-only identity hub.
  await page.goto('/stories');
  await page.getByRole('link', { name: 'Your profile' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await expect(page.locator('.identity__handle')).toHaveText('@alice.test');
  await expect(page.locator('.identity__did')).toHaveText(shortDid(members.alice.did));
  await expect(page.locator('.identity__did')).toHaveAttribute('title', members.alice.did);
  const identityAvatar = page.locator('img.identity__avatar');
  await expect(identityAvatar).toHaveAttribute('src', `/avatar/${members.alice.did}`);
  await expect
    .poll(() => identityAvatar.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(page.locator('.identity input, .identity textarea, .identity button')).toHaveCount(0);
  await expect(page.locator('.identity .profile-button')).toHaveCount(0);
  // The profile page's own top-bar button is current and framed by 3 sparkles.
  const hubProfileLink = page.locator('header .profile-button');
  await expect(hubProfileLink).toHaveAttribute('aria-current', 'page');
  await expect(hubProfileLink.locator('.sparkle-group--empty svg')).toHaveCount(3);
  // Settings holds Sign out as a native POST /logout form.
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  const settingsSignOut = page.locator('.settings .sign-out-form');
  await expect(settingsSignOut).toHaveAttribute('method', /post/i);
  await expect(settingsSignOut).toHaveAttribute('action', '/logout');
  await expect(settingsSignOut.getByRole('button', { name: 'Sign out' })).toBeVisible();
  // /friends retires to /profile (raw 302 plus browser landing).
  const friendsRedirect = await page.request.get('/friends', { maxRedirects: 0 });
  expect(friendsRedirect.status()).toBe(302);
  expect(friendsRedirect.headers().location ?? '').toMatch(/\/profile$/);
  await page.goto('/friends');
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await signOut(page);

  // Dave has no avatar: initials-chip fallback on the top bar and identity.
  await signIn(page, 'dave');
  await page.goto('/stories');
  const daveLink = page.getByRole('link', { name: 'Your profile' });
  await expect(daveLink.locator('img.profile-button__avatar')).toHaveCount(0);
  await expect(daveLink.locator('.profile-button__avatar')).toHaveText('D');
  await expect(daveLink.locator('.sparkle-group--empty svg')).toHaveCount(3);
  await daveLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Dave', level: 1 })).toBeVisible();
  await expect(page.locator('.identity__handle')).toHaveText('@dave.test');
  await expect(page.locator('.identity__did')).toHaveText(shortDid(members.dave.did));
  await expect(page.locator('img.identity__avatar')).toHaveCount(0);
  await expect(page.locator('.identity__avatar')).toHaveText('D');
  // Earlier flows may leave a declined outgoing invite notice; dismiss it so
  // the empty state is visible, then assert the calm empty card.
  const declinedDismiss = page.getByRole('button', { name: 'dismiss' });
  if ((await declinedDismiss.count()) > 0) {
    await declinedDismiss.first().click();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
  }
  await expect(page.getByRole('heading', { name: 'no mutuals yet' })).toBeVisible();
  await signOut(page);
});

test('invite landing continues to the profile hub', async ({ page }) => {
  await page.goto('/invite/abcdefghijklmnop');
  await expect(page.getByRole('heading', { name: 'chatmo invite', level: 1 })).toBeVisible();
  const continueLink = page.locator('#continue');
  await expect(continueLink).toHaveAttribute('href', '/profile');
  await expect(continueLink).toHaveText('Go to profile');
  await expect(continueLink).toBeHidden();
  expect((await page.request.get('/invite/bad')).status()).toBe(404);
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
  // D35 hides the dock's friends label; the profile hub holds Sign out.
  await page.goto('/profile');
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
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
    await expect(page.getByRole('link', { name: 'Invite friends' })).toHaveAttribute('href', '/profile');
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
  // The dock's camera input opens the popup with a preview once a file is picked.
  await page.locator('#story-image-camera').setInputFiles({
    name: 'not-an-image.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await expectStoryComposerOpen(page);
  await expect(page.locator('.story-composer .composer-preview img')).toBeVisible();
  const initialSubmissionId = await page.locator('input[name="submissionId"]').inputValue();

  // Non-image bytes declared image/png are rejected; the raw validation
  // message is not shown, and the popup stays open over /stories.
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
  await expectStoryComposerOpen(page);
  await expect(page.locator('.story-composer').getByRole('alert')).toHaveText(
    "That file isn't a JPEG, PNG or WebP image.",
  );
  // D32: the error re-render keeps the posted submission id so a retry
  // resolves to the same story instead of creating a second record.
  await expect(page.locator('input[name="submissionId"]')).toHaveValue(initialSubmissionId);

  // Real PNG bytes labelled application/octet-stream are accepted because the
  // server detects the type from the bytes, not the browser MIME string.
  const caption = `sniffed story ${Date.now()}`;
  await page.locator('#story-image').setInputFiles({
    name: 'story.bin',
    mimeType: 'application/octet-stream',
    buffer: PNG_BYTES,
  });
  await expectStoryComposerOpen(page);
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

test.describe('D35 stories dock and composer popup (mobile touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('mobile dock gallery/camera trigger native inputs and open the preview popup', async ({
    page,
  }) => {
    await signIn(page, 'alice');
    await page.goto('/stories');
    const dock = page.getByRole('navigation', { name: 'Stories navigation' });
    await expect(dock).toBeVisible();
    await expect(dock.getByText('friends')).toHaveCount(0);
    await expect(dock.getByRole('link', { name: 'gallery' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'chatmo stories' })).toHaveAttribute(
      'href',
      '/stories',
    );

    await expect(page.locator('#story-image-camera')).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );
    await expect(page.locator('#story-image-camera')).toHaveAttribute('capture', 'environment');
    await expect(page.locator('#story-image-library')).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );
    await expect(page.locator('#story-image-library')).not.toHaveAttribute('capture', /.*/);

    // The dock pill rebalances to 224x64 around gallery + the centered camera.
    const dockBox = await page.locator('.dock').boundingBox();
    expect(dockBox).not.toBeNull();
    if (dockBox) {
      expect(Math.round(dockBox.width)).toBe(224);
      expect(Math.round(dockBox.height)).toBe(64);
      expect(Math.round(dockBox.x + dockBox.width / 2)).toBe(195);
    }

    // On touch, the labels open the native camera/library inputs directly and
    // do not open the popup until a file is actually captured or picked.
    await page.evaluate(() => {
      const log: string[] = [];
      (window as unknown as { __composerInputClicks: string[] }).__composerInputClicks = log;
      document.querySelectorAll<HTMLInputElement>('.dock-file-input').forEach((input) => {
        input.addEventListener('click', (event) => {
          log.push(input.id);
          event.preventDefault();
        });
      });
    });
    const inputClicks = () =>
      page.evaluate(
        () => (window as unknown as { __composerInputClicks: string[] }).__composerInputClicks,
      );
    await dock.locator('label.dock-label').click();
    expect(await inputClicks()).toEqual(['story-image-library']);
    await expect(page.locator('.story-composer')).toBeHidden();

    await dock.locator('label.camera-button').click();
    expect(await inputClicks()).toEqual(['story-image-library', 'story-image-camera']);
    await expect(page.locator('.story-composer')).toBeHidden();

    // After a captured/picked photo the popup shows the preview, caption,
    // Post story and Cancel over the rail (no navigation).
    await page.locator('#story-image-camera').setInputFiles({
      name: 'capture.png',
      mimeType: 'image/png',
      buffer: PNG_BYTES,
    });
    await expectStoryComposerOpen(page);
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
    const popup = page.locator('.story-composer[data-open="true"]');
    const preview = popup.locator('.composer-preview img');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute('src', /^blob:/);
    await expect(popup.locator('#story-caption')).toBeVisible();
    await expect(popup.getByRole('button', { name: 'Post story' })).toBeVisible();
    await expect(popup.getByRole('link', { name: 'Cancel' })).toBeVisible();
    await expect(popup.locator('.composer-file-field')).toBeHidden();
    await expectDocumentLocked(page, 'mobile composer popup');

    await popup.getByRole('link', { name: 'Cancel' }).click();
    await expect(page.locator('.story-composer')).toBeHidden();
    await expect(page.locator('.composer-preview')).toBeHidden();
    expect(
      await page.locator('#story-image-camera').evaluate((el) => (el as HTMLInputElement).files?.length),
    ).toBe(0);
    await expect(page).toHaveURL(`${ORIGIN}/stories`);
  });
});

test('desktop dock camera and gallery open the composer popup with file selector and caption', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'alice');
  await page.goto('/stories');
  const dock = page.getByRole('navigation', { name: 'Stories navigation' });
  await expect(dock).toBeVisible();

  // Desktop (fine pointer) camera opens the popup and the normal file dialog
  // from the popup selector (capture is ignored).
  const cameraChooserPromise = page.waitForEvent('filechooser');
  await dock.locator('label.camera-button').click();
  const cameraChooser = await cameraChooserPromise;
  expect(await cameraChooser.element().getAttribute('id')).toBe('story-image');
  await expectStoryComposerOpen(page);
  const popup = page.locator('.story-composer[data-open="true"]');
  await expect(popup.locator('.composer-file-field')).toBeVisible();
  await expect(popup.locator('#story-image')).toBeVisible();
  await expect(popup.locator('#story-caption')).toBeVisible();
  await expect(popup.locator('.composer-preview')).toBeHidden();

  await popup.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.locator('.story-composer')).toBeHidden();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);

  // Gallery opens the same popup/file selector; picking a file from the popup
  // selector shows the preview.
  const galleryChooserPromise = page.waitForEvent('filechooser');
  await dock.locator('label.dock-label').click();
  const galleryChooser = await galleryChooserPromise;
  expect(await galleryChooser.element().getAttribute('id')).toBe('story-image');
  await expectStoryComposerOpen(page);
  await page.locator('#story-image').setInputFiles({
    name: 'chosen.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  const preview = page.locator('.story-composer[data-open="true"] .composer-preview img');
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute('src', /^blob:/);
  // Escape closes the popup and clears the preview/selection.
  await page.keyboard.press('Escape');
  await expect(page.locator('.story-composer')).toBeHidden();
  await expect(page.locator('.composer-preview')).toBeHidden();
});

test('no-JS fallback opens the composer popup form and posts a story natively', async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const storageState = await page.context().storageState();
  const noJsContext = await browser.newContext({
    storageState,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: true,
    baseURL: ORIGIN,
  });
  const noJsPage = await noJsContext.newPage();
  await noJsPage.goto('/stories');
  const fallback = noJsPage.getByRole('link', { name: 'Share a story' });
  await expect(fallback).toBeVisible();
  await expect(fallback).toHaveAttribute('href', '/stories?compose=1');
  await expect(noJsPage.locator('.story-composer')).toBeHidden();

  await fallback.click();
  await expect(noJsPage).toHaveURL(`${ORIGIN}/stories?compose=1`);
  await expect(noJsPage.locator('.story-composer')).toBeVisible();
  await expect(noJsPage.locator('.story-composer')).toHaveAttribute('data-open', 'true');
  await expect(noJsPage.locator('#story-image')).toBeVisible();
  const caption = `no js story ${Date.now()}`;
  await noJsPage.locator('#story-image').setInputFiles({
    name: 'story.png',
    mimeType: 'image/png',
    buffer: PNG_BYTES,
  });
  await noJsPage.locator('#story-caption').fill(caption);
  await noJsPage.getByRole('button', { name: 'Post story' }).click();
  await expect(noJsPage).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  await expect(
    noJsPage.locator('.expanded-slide--selected .story-card--expanded'),
  ).toContainText(caption);
  await noJsContext.close();
});

test('story composer locks submit and replays one submission id across duplicate posts', async ({
  page,
}) => {
  await signIn(page, 'dave');
  await page.goto('/stories');
  await chooseStoryFile(page);
  const composer = page.locator('form.composer-form');
  const submissionInput = composer.locator('input[name="submissionId"]');
  await expect(submissionInput).toHaveCount(1);
  await expect(submissionInput).toHaveValue(
    /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/,
  );

  // First submit marks the form busy and disables the button; a second
  // submit event is cancelled until the page unloads (or bfcache restores it).
  const lock = await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>('form.composer-form');
    const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!form || !button) throw new Error('composer form missing');
    const first = new Event('submit', { bubbles: true, cancelable: true });
    const firstAllowed = form.dispatchEvent(first);
    const afterFirst = {
      submitting: form.dataset.submitting,
      ariaBusy: form.getAttribute('aria-busy'),
      disabled: button.disabled,
      ariaDisabled: button.getAttribute('aria-disabled'),
    };
    const second = new Event('submit', { bubbles: true, cancelable: true });
    const secondAllowed = form.dispatchEvent(second);
    return {
      firstAllowed,
      afterFirst,
      secondAllowed,
      secondPrevented: second.defaultPrevented,
    };
  });
  expect(lock.firstAllowed).toBe(true);
  expect(lock.afterFirst).toEqual({
    submitting: 'true',
    ariaBusy: 'true',
    disabled: true,
    ariaDisabled: 'true',
  });
  expect(lock.secondAllowed).toBe(false);
  expect(lock.secondPrevented).toBe(true);

  // Two concurrent POSTs carrying the same freshly rendered submission id
  // both land on the same story URL and produce exactly one card/slide.
  await page.goto('/stories');
  const caption = `idempotent story ${Date.now()}`;
  const duplicate = await page.evaluate(
    async ({ caption, pngBase64 }) => {
      const form = document.querySelector<HTMLFormElement>('form.composer-form');
      if (!form) throw new Error('composer form missing');
      const id = form.querySelector<HTMLInputElement>('input[name="submissionId"]')?.value ?? '';
      const action = form.getAttribute('action') ?? '/stories';
      const binary = atob(pngBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const post = () => {
        const data = new FormData();
        data.set('intent', 'story');
        data.set('submissionId', id);
        data.set('text', caption);
        data.set('image', new File([bytes], 'story.png', { type: 'image/png' }));
        return fetch(action, { method: 'POST', body: data, redirect: 'follow' });
      };
      const responses = await Promise.all([post(), post()]);
      return {
        id,
        statuses: responses.map((response) => response.status),
        urls: responses.map((response) => response.url),
      };
    },
    { caption, pngBase64: PNG_BYTES.toString('base64') },
  );
  expect(duplicate.id).toMatch(
    /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/,
  );
  expect(duplicate.statuses).toEqual([200, 200]);
  expect(duplicate.urls[0]).toBe(duplicate.urls[1]);
  const storyUrl = new URL(duplicate.urls[0] ?? '');
  expect(storyUrl.pathname).toBe('/stories');
  expect(storyUrl.searchParams.get('carousel')).toBe('1');
  expect(storyUrl.searchParams.get('story')?.split('/').pop()).toBe(duplicate.id);
  await page.goto(duplicate.urls[0] ?? '/stories');
  await expect(
    page.locator('.expanded-slide .story-card--expanded').filter({ hasText: caption }),
  ).toHaveCount(1);
  await signOut(page);
});

test('friend action validation errors use fixed copy', async ({ page }) => {
  await signIn(page, 'alice');
  await page.goto('/profile');
  await page.locator('#invite-handle').fill('not a valid handle');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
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
  // D18: the same chat room renders in the compact bottom-right panel; only
  // the inner .chat-scroll scrolls inside the capped panel.
  expect(await comments.evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');
  expect(await comments.locator('.chat-scroll').evaluate((el) => getComputedStyle(el).overflowY)).toBe(
    'auto',
  );
  await expect(comments.locator('.sheet-title')).toContainText('story chat');
  await expect(comments.locator('.sheet-count')).toHaveText(/^\d+ messages?$/);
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
  // Choosing a photo on the dock opens the in-page composer popup.
  await chooseStoryFile(page, '#story-image-camera');
  await expect(page.getByRole('heading', { name: 'Share a story' })).toBeVisible();
  await expect(page.locator('.story-composer').getByText('Cancel')).toBeVisible();
  await expect(page.locator('.story-composer').getByRole('button', { name: 'Post story' })).toBeVisible();
  const captionInput = page.locator('#story-caption');
  await expect(captionInput).toHaveAttribute('maxlength', '200');
  await expect(captionInput).toHaveAttribute('enterkeyhint', 'done');
  await expect(captionInput).toHaveAttribute('autocapitalize', 'sentences');
  await expect(captionInput).toHaveAttribute('autocomplete', 'off');
  const caption = `e2e story ${Date.now()}`;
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

test('mobile expanded D18 photo detent hides the top bar and floats close, pill, handle and bar', async ({
  page,
}) => {
  const members = fixtureMembers();
  const near = (actual: number, expected: number, label: string, tolerance = 1) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  await expect(slide.locator('.story-card--expanded')).toBeVisible();
  await expectSlideCentered(page, slide);

  // The top bar chrome is hidden on mobile expanded (over the hidden bar) and
  // its links are out of the layout/focus order.
  await expect(page.locator('.stories-screen--expanded .topbar')).toBeHidden();
  const topbarState = await page.locator('.topbar').first().evaluate((el) => ({
    display: getComputedStyle(el).display,
    rects: el.getClientRects().length,
  }));
  expect(topbarState.display).toBe('none');
  expect(topbarState.rects).toBe(0);

  const geometry = await page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const selected = document.querySelector<HTMLElement>('.expanded-slide--selected');
    const inner = selected?.querySelector<HTMLElement>('.expanded-inner');
    const sheet = selected?.querySelector<HTMLElement>('.stories-comments');
    const card = selected?.querySelector<HTMLElement>('.story-card--expanded');
    const img = selected?.querySelector<HTMLImageElement>('img.story-image');
    const pill = selected?.querySelector<HTMLElement>('.time-pill');
    const handle = selected?.querySelector<HTMLElement>('.chat-handle');
    return {
      card: box('.expanded-slide--selected .story-card--expanded'),
      close: box('.expanded-slide--selected .photo-close'),
      pill: box('.expanded-slide--selected .time-pill'),
      author: box('.expanded-slide--selected .author-row'),
      handle: box('.expanded-slide--selected .chat-handle'),
      bar: box('.expanded-slide--selected .comment-bar'),
      sheet: box('.expanded-slide--selected .stories-comments'),
      detent: inner?.dataset.detent,
      sheetVisibility: sheet ? getComputedStyle(sheet).visibility : null,
      sheetInert: sheet ? (sheet as HTMLElement).inert : null,
      sheetTransform: sheet ? getComputedStyle(sheet).transform : null,
      sheetHref: handle?.getAttribute('href'),
      sheetControls: handle?.getAttribute('aria-controls'),
      sheetAria: handle?.getAttribute('aria-label'),
      sheetExpanded: handle?.getAttribute('aria-expanded'),
      handleText: handle?.textContent?.replace(/\s+/g, ' ').trim(),
      pillText: pill?.textContent?.trim(),
      pillUrgent: pill?.dataset.urgent,
      pillRight: pill ? pill.getBoundingClientRect().right : null,
      cardTouch: card ? getComputedStyle(card).touchAction : null,
      trackTouch: (() => {
        const track = document.querySelector<HTMLElement>('.expanded-track');
        return track ? getComputedStyle(track).touchAction : null;
      })(),
      imgDraggable: img?.getAttribute('draggable'),
      closeHref: selected?.querySelector<HTMLAnchorElement>('.photo-close')?.getAttribute('href'),
      closeLabel: selected?.querySelector<HTMLElement>('.photo-close')?.getAttribute('aria-label'),
      sheetId: sheet?.id,
      cardId: card?.id,
      slideId: selected?.id,
      docScroll: document.documentElement.scrollHeight,
      bodyScroll: document.body.scrollHeight,
      innerHeight: window.innerHeight,
      docWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
      bodyOverflow: getComputedStyle(document.body).overflow,
      commentsSelect: sheet ? getComputedStyle(sheet).userSelect : null,
      commentTextSelect: selected
        ? getComputedStyle(selected.querySelector<HTMLElement>('.comment-text')!).userSelect
        : null,
      captionSelect: selected
        ? getComputedStyle(selected.querySelector<HTMLElement>('.author-row .caption')!).userSelect
        : null,
      inputFont: selected
        ? getComputedStyle(selected.querySelector<HTMLInputElement>('.comment-input')!).fontSize
        : null,
      inputLabel: selected
        ? selected.querySelector<HTMLElement>('label[for]')?.textContent
        : null,
    };
  });

  // Approved 390x844 geometry: near-full-height photo 374x828 at (8,8), 44px
  // floating close at (332,14), top-left compact pill, handle/bar stack.
  expect(geometry.card).not.toBeNull();
  expect(geometry.close).not.toBeNull();
  expect(geometry.pill).not.toBeNull();
  expect(geometry.author).not.toBeNull();
  expect(geometry.handle).not.toBeNull();
  expect(geometry.bar).not.toBeNull();
  if (geometry.card && geometry.close && geometry.pill && geometry.author && geometry.handle && geometry.bar) {
    near(geometry.card.x, 8, 'photo x', 0.5);
    near(geometry.card.y, 8, 'photo y', 0.5);
    near(geometry.card.w, 374, 'photo w', 0.5);
    near(geometry.card.h, 828, 'photo h', 0.5);
    near(geometry.close.x, 332, 'close hit x', 0.5);
    near(geometry.close.y, 14, 'close hit y', 0.5);
    near(geometry.close.w, 44, 'close hit w', 0.5);
    near(geometry.close.h, 44, 'close hit h', 0.5);
    near(geometry.pill.x, 21, 'pill x', 0.7);
    near(geometry.pill.y, 21, 'pill y', 0.7);
    near(geometry.pill.h, 24, 'pill h', 0.6);
    expect(geometry.pill.right, 'pill never overlaps close').toBeLessThan(geometry.close.x - 8);
    near(geometry.handle.h, 44, 'handle h', 0.5);
    near(geometry.handle.x + geometry.handle.w / 2, 195, 'handle centered', 1);
    near(geometry.handle.y + geometry.handle.h, 738, 'handle above bar gap 12');
    near(geometry.bar.x, 20, 'bar x', 0.5);
    near(geometry.bar.y, 750, 'bar y', 0.5);
    near(geometry.bar.w, 350, 'bar w', 0.5);
    near(geometry.bar.h, 64, 'bar h', 0.5);
    expect(geometry.author.bottom, 'author bottom 681').toBeLessThanOrEqual(681.5);
    expect(geometry.author.bottom, 'author clear of handle').toBeLessThan(geometry.handle.y - 8);
    expect(geometry.author.x, 'author inside photo').toBeGreaterThanOrEqual(geometry.card.x);
    expect(geometry.author.right, 'author inside photo').toBeLessThanOrEqual(geometry.card.right + 0.5);
  }
  expect(geometry.detent).toBe('photo');
  expect(geometry.sheetVisibility).toBe('hidden');
  expect(geometry.sheetInert).toBe(true);
  expect(geometry.sheetTransform).toContain('607');
  expect(geometry.sheetHref).toMatch(/^#story-chat-/);
  expect(geometry.sheetControls).toBe(geometry.sheetId);
  expect(geometry.sheetAria).toMatch(/^Open story chat \(\d+ messages?\)$/);
  expect(geometry.sheetExpanded).toBe('false');
  expect(geometry.handleText).toMatch(/^\d+ messages?$/);
  expect(geometry.pillText).toMatch(/^(\d+h|<1h|expired)$/);
  expect(geometry.pillText).not.toContain('left');
  expect(geometry.pillUrgent).toBe('false');
  expect(geometry.cardTouch).toBe('pan-x');
  expect(geometry.trackTouch).toBe('auto');
  expect(geometry.imgDraggable).toBe('false');
  expect(geometry.closeHref).toBe('/stories');
  expect(geometry.closeLabel).toBe('Close story');
  expect(geometry.sheetId).toMatch(/^story-chat-/);
  expect(geometry.cardId).toMatch(/^story-photo-/);
  expect(geometry.slideId).toMatch(/^story-slide-/);
  expect(geometry.docScroll).toBe(geometry.innerHeight);
  expect(geometry.bodyScroll).toBe(geometry.innerHeight);
  expect(geometry.docWidth).toBeLessThanOrEqual(geometry.innerWidth);
  expect(geometry.rootOverscroll).toBe('none');
  expect(geometry.bodyOverflow).toBe('hidden');
  expect(geometry.commentsSelect).toBe('text');
  expect(geometry.commentTextSelect).toBe('text');
  expect(geometry.captionSelect).toBe('text');
  expect(geometry.inputFont).toBe('16px');
  expect(geometry.inputLabel).toBe('Write a message');
  expect(await duplicateDomIds(page)).toEqual([]);

  // Floating close returns to the rail.
  await slide.locator('.photo-close').click();
  await expect(page).toHaveURL(`${ORIGIN}/stories`);
});

test('mobile expanded chat sheet is inert when closed, skips tab order and manages focus/aria', async ({
  page,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  const inner = slide.locator('.expanded-inner');
  const handle = slide.locator('.chat-handle');
  const collapse = slide.locator('.sheet-collapse');
  const sheet = slide.locator('.stories-comments');
  const input = slide.locator('#comment-text');

  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(handle).toHaveAttribute('aria-expanded', 'false');
  await expect(handle).not.toHaveAttribute('aria-hidden');
  await expect(sheet).toHaveJSProperty('inert', true);
  expect(await sheet.evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
  expect(await handle.getAttribute('href')).toMatch(/^#story-chat-/);
  expect(await collapse.getAttribute('href')).toMatch(/^#story-photo-/);

  // Programmatic focus cannot enter the closed sheet.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.expanded-slide--selected .sheet-collapse')?.focus();
  });
  expect(
    await page.evaluate(() => !!document.activeElement?.closest('.stories-comments')),
  ).toBe(false);

  // Handle -> Tab skips the closed sheet and lands on the floating comment
  // input (whose focus raises the chat sheet without moving focus).
  await handle.focus();
  await expect(handle).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(input).toBeFocused();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(sheet).toHaveJSProperty('inert', false);
  await expect(sheet).toBeVisible();

  // Escape collapses and returns focus to the handle; aria state restored.
  await page.keyboard.press('Escape');
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(handle).toBeFocused();
  await expect(handle).toHaveAttribute('aria-expanded', 'false');
  await expect(handle).not.toHaveAttribute('aria-hidden');
  await expect(handle).not.toHaveAttribute('tabindex');
  await expect(sheet).toHaveJSProperty('inert', true);

  // Opening from the handle focuses the collapse control; the handle is
  // aria-hidden/tabindex -1 and the sheet is inert-free.
  await handle.click();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(collapse).toBeFocused();
  await expect(handle).toHaveAttribute('aria-expanded', 'true');
  await expect(handle).toHaveAttribute('aria-hidden', 'true');
  await expect(handle).toHaveAttribute('tabindex', '-1');
  await expect(sheet).toHaveJSProperty('inert', false);
  await expect
    .poll(async () =>
      Number.parseFloat(await handle.evaluate((el) => getComputedStyle(el).opacity)),
    )
    .toBe(0);
  expect(
    await handle.evaluate((el) => ({
      opacity: getComputedStyle(el).opacity,
      pointerEvents: getComputedStyle(el).pointerEvents,
    })),
  ).toEqual({ opacity: '0', pointerEvents: 'none' });

  // Collapse button collapses and returns focus to the restored handle.
  await collapse.click();
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(handle).toBeFocused();
  await expect(handle).not.toHaveAttribute('aria-hidden');
  await expect(handle).not.toHaveAttribute('tabindex');
  await expect(sheet).toHaveJSProperty('inert', true);

  // Focusing the composer raises the sheet and keeps focus in the input.
  await input.focus();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(input).toBeFocused();
  await expect(sheet).toHaveJSProperty('inert', false);

  // While the sheet is open: no horizontal story paging, no tap-switch on the
  // photo peek, and slide-scoped ArrowRight/ArrowLeft are ignored.
  const beforeKey = await slide.getAttribute('data-story-key');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect(slide).toHaveAttribute('data-story-key', beforeKey ?? '');
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await slide.locator('.story-card--expanded').click({ position: { x: 120, y: 120 } });
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(slide).toHaveAttribute('data-story-key', beforeKey ?? '');
  await expect(page.locator('.expanded-slide--selected')).toHaveCount(1);
  expect(await duplicateDomIds(page)).toEqual([]);
});

test('mobile expanded sheet gestures: axis lock, 35% threshold, flick velocity, drag down and touch pull-down', async ({
  page,
}) => {
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const w = window as unknown as { __vibrations: number };
    w.__vibrations = 0;
    try {
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        value: () => {
          w.__vibrations += 1;
          return true;
        },
      });
    } catch {
      /* ignore */
    }
  });
  await page.goto('/dev/stories?screen=mobile-expanded', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  const slide = page.locator('.expanded-slide--selected');
  const inner = slide.locator('.expanded-inner');
  const sheet = slide.locator('.stories-comments');
  const handle = slide.locator('.chat-handle');
  const collapse = slide.locator('.sheet-collapse');
  const photo = '.expanded-slide--selected .story-card--expanded';

  // Axis lock: horizontal movement (|dx| >= |dy|) never raises the sheet.
  await pointerDrag(page, photo, 140, 12, { steps: 6 });
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  expect(await sheet.evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
  expect(await inner.evaluate((el) => el.style.getPropertyValue('--sheet-progress'))).toBe('');
  expect(await inner.getAttribute('data-dragging')).toBeNull();

  // Downward movement from the photo detent is ignored.
  await pointerDrag(page, photo, 0, 160, { steps: 5, delayMs: 80 });
  await expect(inner).toHaveAttribute('data-detent', 'photo');

  // Slow upward drag below 35% of the sheet height snaps back.
  await pointerDrag(page, photo, 0, -120, { steps: 5, delayMs: 120 });
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  expect(await inner.evaluate((el) => el.style.getPropertyValue('--sheet-progress'))).toBe('');

  // A quick flick (> 0.45px/ms) commits even under 35% of the sheet height.
  await pointerDrag(page, photo, 0, -60, { steps: 4, delayMs: 0 });
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(sheet).toBeVisible();
  // Drags do not move focus into the sheet.
  expect(
    await page.evaluate(() => document.activeElement?.closest('.stories-comments') === null),
  ).toBe(true);
  await expect(collapse).not.toBeFocused();
  expect(await slide.locator('.chat-handle').getAttribute('aria-hidden')).toBe('true');

  // While open: horizontal drag on the photo peek does not switch stories or
  // collapse; the track/card locks to pan-y.
  await expect(slide.locator('.story-card--expanded')).toHaveCSS('touch-action', 'pan-y');
  await expect(page.locator('.expanded-track')).toHaveCSS('touch-action', 'pan-y');
  const activeKey = await slide.getAttribute('data-story-key');
  await pointerDrag(page, photo, 150, 0, { steps: 5 });
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(slide).toHaveAttribute('data-story-key', activeKey ?? '');

  // Slow downward drag under 35% on the sheet header snaps back open.
  await pointerDrag(page, '.expanded-slide--selected .sheet-head', 0, 150, { steps: 5, delayMs: 120 });
  await expect(inner).toHaveAttribute('data-detent', 'comments');

  // Slow downward drag past 35% commits collapse to the photo detent.
  await pointerDrag(page, '.expanded-slide--selected .sheet-head', 0, 260, { steps: 5, delayMs: 120 });
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(sheet).toHaveJSProperty('inert', true);

  // Opening from the handle then pulling down on the message list at
  // scrollTop 0 collapses back to the photo detent (touch path).
  await handle.click();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await slide.locator('.chat-scroll').evaluate((el) => {
    el.scrollTop = 0;
  });
  await touchDrag(page, '.expanded-slide--selected .chat-scroll', 0, 260);
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(sheet).toHaveJSProperty('inert', true);

  // Middle drag reports progress/dragging state while the finger is down.
  await page.evaluate(async () => {
    const target = document.querySelector<HTMLElement>('.expanded-slide--selected .story-card--expanded');
    const inner = document.querySelector<HTMLElement>('.expanded-slide--selected .expanded-inner');
    if (!target || !inner) throw new Error('missing target');
    const rect = target.getBoundingClientRect();
    const startX = rect.left + rect.width / 2;
    const startY = rect.top + rect.height / 2;
    const make = (type: string, y: number) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 11,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: 1,
        clientX: startX,
        clientY: y,
      });
    target.dispatchEvent(make('pointerdown', startY));
    for (let i = 1; i <= 5; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 120));
      window.dispatchEvent(make('pointermove', startY - (120 * i) / 5));
    }
  });
  const dragging = await inner.evaluate((el) => ({
    dragging: el.dataset.dragging,
    progress: Number.parseFloat(el.style.getPropertyValue('--sheet-progress')),
    visibility: getComputedStyle(el.querySelector<HTMLElement>('.stories-comments')!).visibility,
  }));
  expect(dragging.dragging).toBe('true');
  expect(dragging.progress).toBeGreaterThan(0.1);
  expect(dragging.progress).toBeLessThan(0.35);
  expect(dragging.visibility).toBe('visible');
  // Release below threshold snaps back (slow release: velocity stays below
  // the 0.45px/ms flick floor).
  await page.waitForTimeout(120);
  await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>('.expanded-slide--selected .story-card--expanded');
    if (!target) throw new Error('missing target');
    const rect = target.getBoundingClientRect();
    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        pointerId: 11,
        pointerType: 'mouse',
        button: 0,
        buttons: 0,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2 - 120,
      }),
    );
  });
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  expect(await page.evaluate(() => (window as unknown as { __vibrations: number }).__vibrations)).toBe(0);

  // Reduced motion snaps without the sheet transition.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dev/stories?screen=mobile-expanded', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const reducedSlide = page.locator('.expanded-slide--selected');
  await reducedSlide.locator('.chat-handle').click();
  await expect(reducedSlide.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  const reducedStyle = await reducedSlide
    .locator('.stories-comments')
    .evaluate((el) => {
      const cs = getComputedStyle(el);
      const durationsMs = cs.transitionDuration.split(',').map((value) => {
        const text = value.trim();
        if (text.endsWith('ms')) return Number.parseFloat(text);
        if (text.endsWith('s')) return Number.parseFloat(text) * 1000;
        return Number.POSITIVE_INFINITY;
      });
      return {
        property: cs.transitionProperty.split(',').map((value) => value.trim()),
        durationsMs,
      };
    });
  expect(reducedStyle.property.every((value) => value === 'none')).toBe(true);
  expect(reducedStyle.durationsMs.every((value) => value <= 0.02)).toBe(true);
  await page.emulateMedia({ reducedMotion: null });
  // Confirm the snap landed on the sheet geometry (no intermediate transform).
  const reducedBox = await reducedSlide.locator('.stories-comments').boundingBox();
  expect(reducedBox).not.toBeNull();
  if (reducedBox) {
    near(reducedBox.y, 236.33, 'reduced-motion sheet y', 1);
    near(reducedBox.height, 607.67, 'reduced-motion sheet h', 1);
  }
});

test('mobile expanded chat room groups same-author messages and scrolls inside the sheet', async ({
  page,
}) => {
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/stories?screen=mobile-expanded-chat', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  const slide = page.locator('.expanded-slide--selected');
  const sheet = slide.locator('.stories-comments');
  const chatScroll = slide.locator('.chat-scroll');
  const bar = slide.locator('.comment-bar');

  await expect(slide.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  const sheetBox = await sheet.boundingBox();
  const scrollBox = await chatScroll.boundingBox();
  const barBox = await bar.boundingBox();
  expect(sheetBox).not.toBeNull();
  expect(scrollBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (sheetBox && scrollBox && barBox) {
    near(sheetBox.x, 0, 'sheet x', 0.5);
    near(sheetBox.y, 236.33, 'sheet y', 1);
    near(sheetBox.width, 390, 'sheet w', 0.5);
    near(sheetBox.height, 607.67, 'sheet h', 1);
    near(scrollBox.y, 302.33, 'chat-scroll y', 1);
    near(scrollBox.height, 541.67, 'chat-scroll h', 1);
    near(barBox.x, 20, 'bar x', 0.5);
    near(barBox.y, 750, 'bar y', 0.5);
    near(barBox.width, 350, 'bar w', 0.5);
    near(barBox.height, 64, 'bar h', 0.5);
  }

  // Header + count.
  await expect(sheet.locator('.sheet-title')).toContainText('story chat');
  await expect(sheet.locator('.sheet-title')).toHaveCSS('text-transform', 'uppercase');
  await expect(sheet.locator('.sheet-title svg')).toHaveCount(1);
  await expect(sheet.locator('.sheet-count')).toHaveText('8 messages');
  await expect(sheet.locator('.chat-scroll')).toHaveAttribute('tabindex', '0');
  await expect(sheet.locator('.chat-scroll')).toHaveAttribute('aria-label', 'Messages');
  await expect(sheet.locator('.comments-list')).toHaveAttribute('role', 'log');
  await expect(sheet.locator('.comments-list')).toHaveAttribute('aria-relevant', 'additions');

  // 8 messages: noor x2 and maya x2 group into continuation bubbles; there are
  // 6 group-start rows (avatar/name/time) and 2 compact continuation rows.
  const rows = await sheet.locator('.comment-row').evaluateAll((els) =>
    els.map((el) => ({
      cls: el.className,
      hasMeta: !!el.querySelector('.comment-meta'),
      hasAvatar: !!el.querySelector('.comment-avatar'),
      hasSpacer: !!el.querySelector('.comment-avatar-spacer'),
      name: el.querySelector('.comment-name')?.textContent ?? null,
      time: el.querySelector('.comment-time')?.textContent ?? null,
      datetime: el.querySelector('.comment-time')?.getAttribute('datetime') ?? null,
      text: el.querySelector('.comment-text')?.textContent ?? '',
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
  // The long ines comment wraps inside its bubble (`overflow-wrap: anywhere`).
  const wrap = await sheet.locator('.comment-text').evaluateAll((els) =>
    els.map((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth })),
  );
  for (const item of wrap) {
    expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth + 1);
  }

  // Only .chat-scroll scrolls inside the sheet; its bottom padding clears the
  // floating bar and scrolling the messages does not move the bar.
  const scrollState = await chatScroll.evaluate((el) => ({
    overflowY: getComputedStyle(el).overflowY,
    overscroll: getComputedStyle(el).overscrollBehavior,
    touchAction: getComputedStyle(el).touchAction,
    paddingBottom: getComputedStyle(el).paddingBottom,
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
  }));
  expect(scrollState.overflowY).toBe('auto');
  expect(scrollState.overscroll).toBe('contain');
  expect(scrollState.touchAction).toBe('pan-y');
  expect(scrollState.paddingBottom).toBe('106px');
  expect(scrollState.scrollHeight).toBeGreaterThan(scrollState.clientHeight);
  await chatScroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect.poll(() => chatScroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const lastBubbleBox = await sheet.locator('.comment-row').last().boundingBox();
  const barAfter = await bar.boundingBox();
  expect(lastBubbleBox).not.toBeNull();
  expect(barAfter).not.toBeNull();
  if (lastBubbleBox && barAfter) {
    near(lastBubbleBox.y + lastBubbleBox.height, 738, 'last bubble clears floating bar by 12px', 2);
    expect(lastBubbleBox.y + lastBubbleBox.height).toBeLessThan(barAfter.y);
    near(barAfter.y, 750, 'floating bar stays put while messages scroll', 0.5);
  }
  // Photo peek still shows the floating close; handle hidden/inert.
  await expect(slide.locator('.photo-close')).toBeVisible();
  await expect(slide.locator('.chat-handle')).toHaveCSS('opacity', '0');

  // Empty room (second slide, 0 messages): same sheet, empty copy, active
  // composer, handle copy `start the chat`.
  await page.goto('/dev/stories?screen=mobile-expanded-empty-chat', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const emptySlide = page.locator('.expanded-slide--selected');
  await expect(emptySlide).toHaveAttribute('data-story-key', /theo/);
  await expect(emptySlide.locator('.sheet-count')).toHaveText('0 messages');
  await expect(emptySlide.locator('.chat-handle__count')).toHaveText('start the chat');
  await expect(emptySlide.locator('.chat-handle')).toHaveAttribute('aria-label', 'Open story chat');
  await expect(emptySlide.locator('.chat-empty-title')).toHaveText('no messages yet');
  await expect(emptySlide.locator('.chat-empty-body')).toHaveText(
    'start the chat — say something nice.',
  );
  await expect(emptySlide.locator('.comments-list')).toHaveCount(0);
  await expect(emptySlide.locator('.chat-empty svg')).toHaveCount(1);
  await expect(emptySlide.locator('.comment-input')).toBeVisible();
  await expect(emptySlide.locator('.comment-input')).toHaveAttribute('placeholder', 'write a message…');
});

test('mobile expanded comment landing opens the chat sheet scrolled to the newest message', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/stories?screen=mobile-expanded', { waitUntil: 'networkidle' });
  const chatId = await page
    .locator('.expanded-slide--selected .stories-comments')
    .getAttribute('id');
  expect(chatId).toBeTruthy();
  await page.goto('about:blank');
  await page.goto(`/dev/stories?screen=mobile-expanded#${chatId ?? ''}`, {
    waitUntil: 'networkidle',
  });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  const slide = page.locator('.expanded-slide--selected');
  const inner = slide.locator('.expanded-inner');
  const chatScroll = slide.locator('.chat-scroll');
  const bar = slide.locator('.comment-bar');
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expectSheetSettled(slide);
  await expect.poll(() => chatScroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(slide.locator('.sheet-count')).toHaveText('8 messages');
  const state = await chatScroll.evaluate((el) => ({
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  const lastBubble = await slide.locator('.comment-row').last().boundingBox();
  const barBox = await bar.boundingBox();
  expect(lastBubble).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (lastBubble && barBox) {
    expect(lastBubble.y + lastBubble.height).toBeLessThan(barBox.y);
    expect(lastBubble.y + lastBubble.height).toBeGreaterThan(barBox.y - 40);
  }
  expect(state.scrollTop).toBeGreaterThan(0);
  await expectSlideCentered(page, slide);
});

test('mobile expanded own story uses the same chat room, wraps long captions and lands comments open', async ({
  page,
}) => {
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  await signIn(page, 'dave');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/stories');
  const caption = `long caption ${Date.now()} ${'golden hour above the violet ridge '.repeat(7)}`
    .slice(0, 180)
    .trim();
  await chooseStoryFile(page, '#story-image-camera');
  await expect(page.locator('.story-composer .composer-preview img')).toBeVisible();
  await page.locator('#story-caption').fill(caption);
  await page.getByRole('button', { name: 'Post story' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);

  const slide = page.locator('.expanded-slide--selected');
  const inner = slide.locator('.expanded-inner');
  const card = slide.locator('.story-card--expanded');
  const bar = slide.locator('.comment-bar');
  await expect(card).toBeVisible();
  await expect(slide.locator('.comment-note')).toHaveCount(0);
  await expect(slide.locator('#comment-text')).toBeVisible();
  await expect(slide.locator('.chat-handle__count')).toHaveText('start the chat');
  await expect(slide.locator('.chat-handle')).toHaveAttribute('aria-label', 'Open story chat');
  await expect(inner).toHaveAttribute('data-detent', 'photo');
  await expect(slide.locator('.stories-comments')).toHaveJSProperty('inert', true);

  const cardBox = await card.boundingBox();
  const barBox = await bar.boundingBox();
  expect(cardBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (cardBox && barBox) {
    near(cardBox.x, 8, 'own photo x', 0.5);
    near(cardBox.y, 8, 'own photo y', 0.5);
    near(cardBox.width, 374, 'own photo w', 0.5);
    near(cardBox.height, 828, 'own photo h', 0.5);
    near(barBox.x, 20, 'own bar x', 0.5);
    near(barBox.y, 750, 'own bar y', 0.5);
    near(barBox.width, 350, 'own bar w', 0.5);
    near(barBox.height, 64, 'own bar h', 0.5);
  }
  const ownCaption = slide.locator('.story-card--expanded .caption');
  await expect(ownCaption).toContainText(caption);
  const captionState = await ownCaption.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    height: el.getBoundingClientRect().height,
    lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
  }));
  expect(captionState.scrollWidth).toBeLessThanOrEqual(captionState.clientWidth + 1);
  expect(captionState.height).toBeGreaterThan(captionState.lineHeight * 1.5);

  // Empty room: handle copy and the same empty-state copy for own stories.
  await slide.locator('#comment-text').focus();
  await expect(inner).toHaveAttribute('data-detent', 'comments');
  await expect(slide.locator('#comment-text')).toBeFocused();
  await expect(slide.locator('.sheet-count')).toHaveText('0 messages');
  await expect(slide.locator('.chat-empty-title')).toHaveText('no messages yet');
  await expect(slide.locator('.chat-empty-body')).toHaveText(
    'start the chat — say something nice.',
  );

  // Own story comments are enabled (#90): posting a long own comment lands
  // with the chat open, the bubble wrapped, and the newest message visible.
  const longComment = `long own comment ${Date.now()} ${'still thinking about that light '.repeat(4)}`
    .slice(0, 280)
    .trim();
  await slide.locator('#comment-text').fill(longComment);
  await slide.locator('.comment-send').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const landed = page.locator('.expanded-slide--selected');
  await expect(landed.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  await expectSheetSettled(landed);
  await expect(landed.locator('.sheet-count')).toHaveText('1 message');
  const bubble = landed.locator('.chat-bubble').filter({ hasText: longComment });
  await expect(bubble).toBeVisible();
  await expect
    .poll(async () => {
      const box = await bubble.boundingBox();
      const bar = await landed.locator('.comment-bar').boundingBox();
      if (!box || !bar) return Number.POSITIVE_INFINITY;
      return box.y + box.height - bar.y;
    })
    .toBeLessThan(0);
  const bubbleState = await bubble.evaluate((el) => {
    const text = el.querySelector<HTMLElement>('.comment-text');
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      height: text?.getBoundingClientRect().height ?? 0,
      lineHeight: text ? Number.parseFloat(getComputedStyle(text).lineHeight) : 0,
      bg: getComputedStyle(el).backgroundColor,
      border: getComputedStyle(el).borderTopColor,
    };
  });
  expect(bubbleState.scrollWidth).toBeLessThanOrEqual(bubbleState.clientWidth + 1);
  expect(bubbleState.height).toBeGreaterThan(bubbleState.lineHeight * 1.5);
  const bubbleBox = await bubble.boundingBox();
  const landedBarBox = await landed.locator('.comment-bar').boundingBox();
  expect(bubbleBox).not.toBeNull();
  expect(landedBarBox).not.toBeNull();
  if (bubbleBox && landedBarBox) {
    expect(bubbleBox.y + bubbleBox.height).toBeLessThan(landedBarBox.y);
  }
  await expect(landed.locator('.chat-bubble .comment-name')).toHaveText('Dave');
  await expectSlideCentered(page, landed);
  // Sign dave out (revoking his OAuth session) before the later flows.
  await signOut(page);
});

test('mobile expanded D18 geometry stays fluid across the responsive matrix', async ({ page }) => {
  test.setTimeout(240_000);
  const near = (actual: number, expected: number, label: string, tolerance = 1.5) => {
    expect(Math.abs(actual - expected), `${label} (got ${actual}, expected ${expected})`).toBeLessThanOrEqual(
      tolerance,
    );
  };
  const members = fixtureMembers();
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  const viewports = [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 360, height: 640 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 412, height: 732 },
    { width: 390, height: 500 },
  ];
  for (const vp of viewports) {
    const label = `${vp.width}x${vp.height}`;
    await page.setViewportSize(vp);
    await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
    await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
    const slide = page.locator('.expanded-slide--selected');
    await expect(slide.locator('.story-card--expanded')).toBeVisible();
    const state = await page.evaluate(() => {
      const box = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      };
      const selected = document.querySelector<HTMLElement>('.expanded-slide--selected');
      const sheet = selected?.querySelector<HTMLElement>('.stories-comments');
      const inner = selected?.querySelector<HTMLElement>('.expanded-inner');
      return {
        card: box('.expanded-slide--selected .story-card--expanded'),
        close: box('.expanded-slide--selected .photo-close'),
        pill: box('.expanded-slide--selected .time-pill'),
        author: box('.expanded-slide--selected .author-row'),
        handle: box('.expanded-slide--selected .chat-handle'),
        bar: box('.expanded-slide--selected .comment-bar'),
        sheet: box('.expanded-slide--selected .stories-comments'),
        topbar: document.querySelector<HTMLElement>('.topbar')
          ? getComputedStyle(document.querySelector<HTMLElement>('.topbar')!).display
          : null,
        detent: inner?.dataset.detent,
        visibility: sheet ? getComputedStyle(sheet).visibility : null,
        inert: sheet ? (sheet as HTMLElement).inert : null,
        cardTouch: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.story-card--expanded')!).touchAction
          : null,
        trackTouch: document.querySelector<HTMLElement>('.expanded-track')
          ? getComputedStyle(document.querySelector<HTMLElement>('.expanded-track')!).touchAction
          : null,
        docScroll: document.documentElement.scrollHeight,
        bodyScroll: document.body.scrollHeight,
        innerHeight: window.innerHeight,
        docWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        rootOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
        bodyOverscroll: getComputedStyle(document.body).overscrollBehavior,
        bodyOverflow: getComputedStyle(document.body).overflow,
        shellHeight: document.querySelector<HTMLElement>('.app-shell')?.getBoundingClientRect().height,
        shellOverflowY: document.querySelector<HTMLElement>('.app-shell')
          ? getComputedStyle(document.querySelector<HTMLElement>('.app-shell')!).overflowY
          : null,
        pillText: selected?.querySelector<HTMLElement>('.time-pill')?.textContent?.trim(),
      };
    });
    expect(state.docScroll, `${label}: doc scrollHeight`).toBe(state.innerHeight);
    expect(state.bodyScroll, `${label}: body scrollHeight`).toBe(state.innerHeight);
    expect(state.docWidth, `${label}: no horizontal overflow`).toBeLessThanOrEqual(state.innerWidth);
    expect(state.rootOverscroll, `${label}: root overscroll`).toBe('none');
    expect(state.bodyOverscroll, `${label}: body overscroll`).toBe('none');
    expect(state.bodyOverflow, `${label}: body overflow`).toBe('hidden');
    expect(state.shellOverflowY, `${label}: shell overflow`).toBe('hidden');
    near(state.shellHeight ?? 0, vp.height, `${label}: shell height`, 1);
    expect(state.topbar, `${label}: topbar hidden`).toBe('none');
    expect(state.pillText, `${label}: compact pill`).toMatch(/^(\d+h|<1h|expired)$/);
    expect(state.pillText).not.toContain('left');

    const sheetH = vp.height * 0.72;
    const barW = Math.min(350, vp.width - 40);
    const barX = (vp.width - barW) / 2;
    expect(state.card, `${label}: photo box`).not.toBeNull();
    expect(state.close, `${label}: close box`).not.toBeNull();
    expect(state.pill, `${label}: pill box`).not.toBeNull();
    expect(state.author, `${label}: author box`).not.toBeNull();
    expect(state.handle, `${label}: handle box`).not.toBeNull();
    expect(state.bar, `${label}: bar box`).not.toBeNull();
    if (
      state.card &&
      state.close &&
      state.pill &&
      state.author &&
      state.handle &&
      state.bar &&
      state.sheet
    ) {
      near(state.card.x, 8, `${label}: photo x`, 0.5);
      near(state.card.y, 8, `${label}: photo y`, 0.5);
      near(state.card.w, vp.width - 16, `${label}: photo w`, 0.5);
      near(state.card.h, vp.height - 16, `${label}: photo h`, 0.5);
      near(state.close.x, vp.width - 58, `${label}: close x`, 0.5);
      near(state.close.y, 14, `${label}: close y`, 0.5);
      near(state.close.w, 44, `${label}: close w`, 0.5);
      near(state.close.h, 44, `${label}: close h`, 0.5);
      near(state.pill.x, 21, `${label}: pill x`, 0.7);
      near(state.pill.y, 21, `${label}: pill y`, 0.7);
      expect(state.pill.right, `${label}: pill clear of close`).toBeLessThan(state.close.x - 8);
      near(state.handle.h, 44, `${label}: handle h`, 0.5);
      near(state.handle.x + state.handle.w / 2, vp.width / 2, `${label}: handle centered`, 1.5);
      near(state.handle.y, vp.height - 150, `${label}: handle y`, 1);
      near(state.bar.x, barX, `${label}: bar x`, 0.7);
      near(state.bar.y, vp.height - 94, `${label}: bar y`, 0.7);
      near(state.bar.w, barW, `${label}: bar w`, 0.7);
      near(state.bar.h, 64, `${label}: bar h`, 0.5);
      expect(state.author.bottom, `${label}: author sits above handle`).toBeLessThan(
        state.handle.y - 8,
      );
      expect(state.author.x, `${label}: author inside photo`).toBeGreaterThanOrEqual(state.card.x);
      expect(state.author.right, `${label}: author inside photo`).toBeLessThanOrEqual(
        state.card.right + 0.5,
      );
      near(state.sheet.x, 0, `${label}: closed sheet x`, 0.5);
      near(state.sheet.y, vp.height, `${label}: closed sheet below viewport`, 1);
      near(state.sheet.h, sheetH, `${label}: closed sheet h`, 1);
    }
    expect(state.detent, `${label}: photo detent`).toBe('photo');
    expect(state.visibility, `${label}: closed sheet hidden`).toBe('hidden');
    expect(state.inert, `${label}: closed sheet inert`).toBe(true);
    expect(state.cardTouch, `${label}: photo touch-action pan-x`).toBe('pan-x');
    expect(state.trackTouch, `${label}: track available at photo detent`).toBe('auto');

    // Open the 72% chat sheet: 28% photo peek, comments scroll inside, bar
    // stays floating above both sheet and keyboard-short shell.
    await slide.locator('.chat-handle').click();
    await page.waitForTimeout(350);
    const open = await page.evaluate(() => {
      const box = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      };
      const selected = document.querySelector<HTMLElement>('.expanded-slide--selected');
      const sheet = selected?.querySelector<HTMLElement>('.stories-comments');
      const inner = selected?.querySelector<HTMLElement>('.expanded-inner');
      return {
        sheet: box('.expanded-slide--selected .stories-comments'),
        chatScroll: box('.expanded-slide--selected .chat-scroll'),
        bar: box('.expanded-slide--selected .comment-bar'),
        close: box('.expanded-slide--selected .photo-close'),
        detent: inner?.dataset.detent,
        visibility: sheet ? getComputedStyle(sheet).visibility : null,
        inert: sheet ? (sheet as HTMLElement).inert : null,
        handleOpacity: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.chat-handle')!).opacity
          : null,
        cardTouch: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.story-card--expanded')!).touchAction
          : null,
        trackTouch: document.querySelector<HTMLElement>('.expanded-track')
          ? getComputedStyle(document.querySelector<HTMLElement>('.expanded-track')!).touchAction
          : null,
        chatOverflowY: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.chat-scroll')!).overflowY
          : null,
        chatPaddingBottom: selected
          ? getComputedStyle(selected.querySelector<HTMLElement>('.chat-scroll')!).paddingBottom
          : null,
        docWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        docScroll: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
      };
    });
    expect(open.detent, `${label}: comments detent`).toBe('comments');
    expect(open.visibility, `${label}: open sheet visible`).toBe('visible');
    expect(open.inert, `${label}: open sheet not inert`).toBe(false);
    expect(open.handleOpacity, `${label}: handle hidden at comments detent`).toBe('0');
    expect(open.cardTouch, `${label}: peek pan-y`).toBe('pan-y');
    expect(open.trackTouch, `${label}: track pan-y while sheet open`).toBe('pan-y');
    expect(open.chatOverflowY, `${label}: chat-scroll overflow`).toBe('auto');
    expect(open.chatPaddingBottom, `${label}: chat-scroll clears bar`).toBe('106px');
    expect(open.docWidth, `${label}: open no horizontal overflow`).toBeLessThanOrEqual(
      open.innerWidth,
    );
    expect(open.docScroll, `${label}: open doc height`).toBe(open.innerHeight);
    expect(open.sheet, `${label}: open sheet box`).not.toBeNull();
    expect(open.chatScroll, `${label}: chat-scroll box`).not.toBeNull();
    expect(open.bar, `${label}: open bar box`).not.toBeNull();
    expect(open.close, `${label}: open close box`).not.toBeNull();
    if (open.sheet && open.chatScroll && open.bar && open.close) {
      near(open.sheet.x, 0, `${label}: sheet x`, 0.5);
      near(open.sheet.y, vp.height - sheetH, `${label}: sheet y`, 1);
      near(open.sheet.w, vp.width, `${label}: sheet w`, 0.5);
      near(open.sheet.h, sheetH, `${label}: sheet h`, 1);
      near(open.chatScroll.h, sheetH - 66, `${label}: chat-scroll h`, 2);
      near(open.bar.x, barX, `${label}: open bar x`, 0.7);
      near(open.bar.y, vp.height - 94, `${label}: open bar y`, 0.7);
      near(open.bar.w, barW, `${label}: open bar w`, 0.7);
      near(open.bar.h, 64, `${label}: open bar h`, 0.5);
      // Floating close sits on the 28% photo peek above the sheet.
      expect(open.close.y + open.close.h, `${label}: close remains on peek`).toBeLessThan(
        open.sheet.y,
      );
      // Photo peek is the top 28% minus the 8px photo inset.
      near(vp.height * 0.28, sheetH === 0 ? 0 : vp.height - sheetH, `${label}: 28% peek`, 10);
    }
  }
});

test('mobile comment post lands with the chat sheet open at the newest message', async ({
  page,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
  await page.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  const form = slide.locator('.comment-bar');
  const storyUri = await form.locator('input[name="storyUri"]').inputValue();
  const storyCid = await form.locator('input[name="storyCid"]').inputValue();
  expect(storyUri).toBe(
    `at:space/${members.bob.did}/space.chatmo.community/self/${members.bob.did}/space.chatmo.story/3n4tvsdxz2222`,
  );
  expect(storyCid).toBeTruthy();

  // Server redirect target: same canonical route, chat-anchor fragment.
  const rawText = `redirect landing ${Date.now()}`;
  const post = await page.request.post(`${ORIGIN}/stories`, {
    form: {
      intent: 'comment',
      storyUri,
      storyCid,
      text: rawText,
    },
    maxRedirects: 0,
  });
  expect(post.status()).toBe(302);
  const location = post.headers()['location'] ?? '';
  expect(location).toContain(`/stories?story=${encodeURIComponent(bobKey)}&carousel=1#story-chat-`);
  const landingUrl = new URL(location, ORIGIN).toString();
  await page.goto('about:blank');
  await page.goto(landingUrl);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const landed = page.locator('.expanded-slide--selected');
  await expect(landed.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  await expectSheetSettled(landed);
  const landedBubble = landed.locator('.chat-bubble').filter({ hasText: rawText });
  await expect(landedBubble).toBeVisible();
  await expect
    .poll(async () => {
      const bubble = await landedBubble.boundingBox();
      const bar = await landed.locator('.comment-bar').boundingBox();
      if (!bubble || !bar) return Number.POSITIVE_INFINITY;
      return bubble.y + bubble.height - bar.y;
    })
    .toBeLessThan(0);
  const bubbleBox = await landedBubble.boundingBox();
  const barBox = await landed.locator('.comment-bar').boundingBox();
  expect(bubbleBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (bubbleBox && barBox) {
    expect(bubbleBox.y + bubbleBox.height).toBeLessThan(barBox.y);
    expect(bubbleBox.y).toBeGreaterThan(236);
  }
  const scrollState = await landed.locator('.chat-scroll').evaluate((el) => ({
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  if (scrollState.scrollHeight > scrollState.clientHeight + 1) {
    expect(scrollState.scrollTop).toBeGreaterThan(0);
  }
  await expectSlideCentered(page, landed);

  // UI POST: fill the floating bar and send; the sheet opens on the new
  // newest message and keep the canonical carousel URL/hash.
  const uiText = `mobile post landing ${Date.now()}`;
  await landed.locator('#comment-text').fill(uiText);
  await landed.locator('.comment-send').click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const after = page.locator('.expanded-slide--selected');
  await expect(after.locator('.expanded-inner')).toHaveAttribute('data-detent', 'comments');
  await expectSheetSettled(after);
  const uiBubble = after.locator('.chat-bubble').filter({ hasText: uiText });
  await expect(uiBubble).toBeVisible();
  await expect
    .poll(async () => {
      const bubble = await uiBubble.boundingBox();
      const bar = await after.locator('.comment-bar').boundingBox();
      if (!bubble || !bar) return Number.POSITIVE_INFINITY;
      return bubble.y + bubble.height - bar.y;
    })
    .toBeLessThan(0);
  const afterBubbleBox = await uiBubble.boundingBox();
  const afterBarBox = await after.locator('.comment-bar').boundingBox();
  expect(afterBubbleBox).not.toBeNull();
  expect(afterBarBox).not.toBeNull();
  if (afterBubbleBox && afterBarBox) {
    expect(afterBubbleBox.y + afterBubbleBox.height).toBeLessThan(afterBarBox.y);
  }
  await expectSlideCentered(page, after);
});

test('no-JS story chat fallback opens via :target and posts a comment', async ({
  page,
  browser,
}) => {
  const members = fixtureMembers();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'alice');
  const state = await page.context().storageState();
  const noJsContext = await browser.newContext({
    javaScriptEnabled: false,
    ignoreHTTPSErrors: true,
    storageState: state,
    baseURL: ORIGIN,
    viewport: { width: 390, height: 844 },
  });
  try {
    const noJs = await noJsContext.newPage();
    const bobKey = `${members.bob.did}/3n4tvsdxz2222`;
    await noJs.goto(`/stories?story=${encodeURIComponent(bobKey)}`);
    await expect(noJs).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
    const slide = noJs.locator('.expanded-slide--selected');
    await expect(slide.locator('.story-card--expanded')).toBeVisible();
    const chatId = await slide.locator('.stories-comments').getAttribute('id');
    const photoId = await slide.locator('.story-card--expanded').getAttribute('id');
    expect(chatId).toMatch(/^story-chat-/);
    expect(photoId).toMatch(/^story-photo-/);
    await expect(slide.locator('.chat-handle')).toHaveAttribute('href', `#${chatId}`);
    await expect(slide.locator('.sheet-collapse')).toHaveAttribute('href', `#${photoId}`);
    // Closed sheet is visibility:hidden (no JS inert attribute is rendered).
    expect(await slide.locator('.stories-comments').evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
    expect(await slide.locator('.stories-comments').getAttribute('inert')).toBeNull();

    // No-JS anchor fallback: #story-chat-<slug> opens the sheet via :target
    // (visible/focusable); the handle hides.
    await noJs.goto(`/stories?story=${encodeURIComponent(bobKey)}&carousel=1#${chatId ?? ''}`);
    const targeted = noJs.locator('.expanded-slide--selected');
    await expect(targeted.locator('.stories-comments')).toBeVisible();
    expect(
      await targeted.locator('.stories-comments').evaluate((el) => getComputedStyle(el).visibility),
    ).toBe('visible');
    await expect(targeted.locator('.chat-scroll')).toHaveAttribute('tabindex', '0');
    await expect
      .poll(async () =>
        Number.parseFloat(
          await targeted.locator('.chat-handle').evaluate((el) => getComputedStyle(el).opacity),
        ),
      )
      .toBe(0);
    expect(
      await targeted.locator('.chat-handle').evaluate((el) => ({
        opacity: getComputedStyle(el).opacity,
        pointerEvents: getComputedStyle(el).pointerEvents,
      })),
    ).toEqual({ opacity: '0', pointerEvents: 'none' });

    // Collapse anchor returns to #story-photo-<slug> and closes the sheet.
    await targeted.locator('.sheet-collapse').click();
    await expect.poll(() => new URL(noJs.url()).hash).toBe(`#${photoId}`);
    await expect
      .poll(() =>
        targeted.locator('.stories-comments').evaluate((el) => getComputedStyle(el).visibility),
      )
      .toBe('hidden');
    // Handle anchor opens it again.
    await targeted.locator('.chat-handle').click();
    await expect.poll(() => new URL(noJs.url()).hash).toBe(`#${chatId}`);
    await expect(targeted.locator('.stories-comments')).toBeVisible();

    // No-JS form POST still records the comment and redirects to the chat
    // anchor so :target lands the sheet open with the new message.
    const text = `no-js comment ${Date.now()}`;
    await targeted.locator('#comment-text').fill(text);
    await targeted.locator('.comment-send').click();
    await expect.poll(() => new URL(noJs.url()).hash).toBe(`#${chatId}`);
    await expect(noJs.locator('.expanded-slide--selected .stories-comments')).toBeVisible();
    await expect(
      noJs.locator('.expanded-slide--selected .chat-bubble').filter({ hasText: text }),
    ).toBeVisible();
  } finally {
    await noJsContext.close();
  }
});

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

test('a mutual can comment on a story', async ({ page }) => {
  const members = fixtureMembers();
  await signIn(page, 'alice');
  await page.goto(`/stories?story=${encodeURIComponent(`${members.bob.did}/3n4tvsdxz2222`)}`);
  const text = `e2e comment ${Date.now()}`;
  await page.locator('#comment-text').fill(text);
  await page
    .locator('.expanded-slide--selected')
    .getByRole('button', { name: 'Send message' })
    .click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const slide = page.locator('.expanded-slide--selected');
  const comments = slide.locator('.stories-comments');
  await expect(comments.getByText(text)).toBeVisible();
  // Alice's profile was synced into Bob's space for display. Earlier
  // same-author messages in this session may group Alice's new message as a
  // continuation bubble (no repeated name); the group's first row carries it.
  const row = comments.locator('.comment-row').filter({ hasText: text });
  await expect(row.locator('.comment-text')).toHaveText(text);
  if ((await row.locator('.comment-name').count()) > 0) {
    await expect(row.locator('.comment-name')).toHaveText('Alice');
  } else {
    await expect(row).toHaveClass(/chat-message--cont/);
    await expect(comments.locator('.comment-row .comment-name').last()).toHaveText('Alice');
  }
  await expectSlideCentered(page, slide);
});

test('invite by handle, accepted-outgoing handshake, mutual stories, comments and unfriend grace', async ({
  page,
}) => {
  // Capture Alice's current own story, then leave her page so Dave can invite
  // her. The story-upload test signs Dave out, so his only app session is the
  // one below; signing out revokes his OAuth grant, so Alice's accept works on
  // her own half and Dave's half is applied only on his next signed-in visit.
  await signIn(page, 'alice');
  await page.goto('/stories');
  const aliceStoryKey = await ownStoryKey(page);
  const aliceDid = aliceStoryKey.split('/')[0];
  await signOut(page);

  await signIn(page, 'dave');
  await page.goto('/stories');
  const daveStoryKey = await ownStoryKey(page);
  const daveDid = daveStoryKey.split('/')[0];
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'your circle', level: 2 })).toBeVisible();
  // Clear any earlier declined-invite notice (the geometry test declines an
  // invite from Dave) so this flow starts with no outgoing rows.
  const declinedDismiss = page.getByRole('button', { name: 'dismiss' });
  if ((await declinedDismiss.count()) > 0) {
    await declinedDismiss.first().click();
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
  }
  // Settings sign-out (moved out of the top bar) and the D35 shared dock
  // (gallery/camera links, no friends label).
  const signOutForm = page.locator('.settings .sign-out-form');
  await expect(signOutForm).toHaveAttribute('method', /post/i);
  await expect(signOutForm).toHaveAttribute('action', '/logout');
  await expect(signOutForm.getByRole('button', { name: 'Sign out' })).toBeVisible();
  const dock = page.getByRole('navigation', { name: 'Stories navigation' });
  await expect(dock.getByRole('link', { name: 'friends' })).toHaveCount(0);
  await expect(dock.getByRole('link', { name: 'gallery' })).toHaveAttribute('href', '/stories');
  await expect(dock.getByRole('link', { name: 'Share a story' })).toHaveAttribute(
    'href',
    '/stories?compose=1',
  );
  await expect(page.getByLabel('Handle or DID')).toHaveAttribute('id', 'invite-handle');
  await page.locator('#invite-handle').fill('alice.test');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Pending invites', level: 2 })).toBeVisible();
  await expect(page.locator(`.person-row--pending .person__did[title="${aliceDid}"]`)).toBeVisible();

  // Dave signs out (revoking his stored OAuth session) before Alice accepts,
  // so acceptance writes only Alice's own half; the accepted rendezvous invite
  // remains for Dave to apply his half when he next signs in.
  await signOut(page);

  await signIn(page, 'alice');
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Invitations for you', level: 2 })).toBeVisible();
  const inviteRow = page
    .locator('.person-row--invite')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(inviteRow).toBeVisible();
  await inviteRow.getByRole('button', { name: 'accept' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('heading', { name: 'Mutuals', level: 2 })).toBeVisible();
  // Alice's half is applied but Dave's half is not; under D34 a one-sided
  // edge is pending, never mutual, so Dave is not listed yet.
  const aliceMutuals = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(aliceMutuals).toHaveCount(0);

  // Without Dave's half Alice cannot see his story yet.
  await page.goto('/stories');
  expect(await railStoryKeys(page)).not.toContain(daveStoryKey);
  await signOut(page);

  // Dave's next signed-in visit applies his own half from the accepted
  // outgoing invite, then both feeds show the other account's story.
  await signIn(page, 'dave');
  await page.goto('/profile');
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
  await page.goto('/profile');
  await expect(
    page
      .locator('.person-row--mutual')
      .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) }),
  ).toBeVisible();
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
  await daveSlide.getByRole('button', { name: 'Send message' }).click();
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
  await aliceSlide.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
  const aliceComments = page.locator('.expanded-slide--selected .stories-comments');
  await expect(aliceComments.getByText(daveCommentText)).toBeVisible();
  await expect(
    page.locator('.expanded-slide--selected .comment-row').filter({ hasText: daveCommentText }).locator('.comment-name'),
  ).toHaveText('Dave');
  await signOut(page);

  // Alice sees Dave's comment on her own story, then unfriends Dave. Her own
  // roster clears immediately, her feed drops Dave's story and his comment is
  // no longer listed; Dave's stale half waits for D34 grace cleanup.
  await signIn(page, 'alice');
  await page.goto('/stories');
  await openStory(page, aliceStoryKey);
  await expect(
    page.locator('.expanded-slide--selected .stories-comments').getByText(daveCommentText),
  ).toBeVisible();
  await page.goto('/profile');
  const daveRow = page
    .locator('.person-row--mutual')
    .filter({ has: page.locator(`.person__handle[title="${daveDid}"]`) });
  await expect(daveRow).toBeVisible();
  await daveRow.getByRole('button', { name: 'remove' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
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

  // Dave's next visit hides Alice immediately under the mutual check (his
  // own stale half is only removed after the 24h/two-sync grace): his feed is
  // own-only and Alice's blob is denied to the non-mutual.
  await signIn(page, 'dave');
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'your circle', level: 2 })).toBeVisible();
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

    await page.goto('/stories');
    await chooseStoryFile(page);
    await expect(page.locator('.story-composer')).toBeVisible();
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
