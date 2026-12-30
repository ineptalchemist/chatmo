// Shared Playwright helpers for the per-flow e2e specs.
//
// The specs share one seeded fixture and one app data directory per run
// (globalSetup), so sessions, invites, mutual edges, stories and comments
// persist across spec files. They therefore run in filename order with
// workers: 1; the numeric prefixes on the specs keep the original flow order
// (auth/http/shell/profile -> stories flows -> dock -> expanded -> rail ->
// carousel -> the invite handshake last, which needs Alice's and Dave's own
// stories and leaves Dave signed in with a stale mutual half).
import { expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';

export const ORIGIN = process.env.CHATMO_ORIGIN ?? 'https://chatmo.localtest.me';
// Trust the local mkcert CA for raw https requests instead of disabling
// certificate validation.
const DEV_CA_PATH = process.env.CHATMO_DEV_CA;
export const DEV_CA = DEV_CA_PATH ? readFileSync(DEV_CA_PATH) : undefined;
export const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
  'base64',
);

interface Member {
  handle: string;
  did: string;
  password: string;
}

export function fixtureMembers(): Record<string, Member> {
  const raw = process.env.CHATMO_E2E_MEMBERS;
  if (!raw) throw new Error('CHATMO_E2E_MEMBERS is not set: globalSetup did not run');
  const list = JSON.parse(raw) as Member[];
  const out: Record<string, Member> = {};
  for (const m of list) out[m.handle.replace(/\.test$/, '')] = m;
  return out;
}

export async function signIn(page: Page, who = 'alice') {
  const member = fixtureMembers()[who];
  if (!member) throw new Error(`unknown e2e member ${who}`);
  await page.goto('/');
  const handleInput = page.locator('input[name=handle]');
  await expect(handleInput).toBeVisible();
  await handleInput.fill(member.did);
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

export async function expectStoryComposerOpen(page: Page): Promise<void> {
  const composer = page.locator('.story-composer[data-open="true"]');
  await expect(composer).toBeVisible();
  await expect(composer).toHaveAttribute('role', 'dialog');
}

export async function chooseStoryFile(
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

export async function expectSlideCentered(page: Page, slide: Locator): Promise<void> {
  const card = slide.locator('.story-card--expanded');
  await expect(card).toBeVisible();
  await expect.poll(() => horizontalCenterDelta(page, card)).toBeLessThan(2);
}

export async function duplicateDomIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id);
    return Array.from(new Set(ids.filter((id, index) => ids.indexOf(id) !== index)));
  });
}

// Wait for the 280ms chat-sheet slide transition to finish before measuring.
export async function expectSheetSettled(slide: Locator): Promise<void> {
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
export async function pointerDrag(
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
export async function touchDrag(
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

export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function compositeRgb(
  foreground: [number, number, number],
  alpha: number,
  background: [number, number, number],
): [number, number, number] {
  return [0, 1, 2].map((index) =>
    Math.round((foreground[index] ?? 0) * alpha + (background[index] ?? 0) * (1 - alpha)),
  ) as [number, number, number];
}

export async function expectDocumentLocked(page: Page, label: string): Promise<void> {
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

export const PROFILE_FRIENDS_URL = '/profile?tab=friends';
export const PROFILE_SETTINGS_URL = '/profile?tab=settings';

export async function openProfileFriends(page: Page): Promise<void> {
  await page.goto(PROFILE_FRIENDS_URL);
  await expect(
    page.locator('[data-profile-tabs] [data-profile-tab="friends"]'),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#profile-panel-friends')).toBeVisible();
}

export async function openProfileSettings(page: Page): Promise<void> {
  await page.goto(PROFILE_SETTINGS_URL);
  await expect(
    page.locator('[data-profile-tabs] [data-profile-tab="settings"]'),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#profile-panel-settings')).toBeVisible();
}

export function profileFriendRow(
  page: Page,
  kind: 'incoming' | 'outgoing' | 'mutual',
  did: string,
): Locator {
  const rows = page.locator(`[data-profile-kind="${kind}"]`);
  if (kind === 'mutual') {
    return rows.filter({ has: page.locator(`.friend-meta[title="${did}"]`) });
  }
  return rows.filter({ has: page.locator(`.friend-meta [title="${did}"]`) });
}

export async function signOut(page: Page) {
  // /stories has no sign-out control and D35 hides the dock's friends label;
  // Sign out lives in the /profile settings tab (#101, D46).
  if (new URL(page.url()).pathname !== '/profile') {
    await page.goto(PROFILE_SETTINGS_URL);
  } else {
    const settingsTab = page.locator('[data-profile-tabs] [data-profile-tab="settings"]');
    if ((await settingsTab.getAttribute('aria-selected')) !== 'true') await settingsTab.click();
  }
  const signOutForm = page.locator('[data-settings-panel] .settings-signout-form');
  await expect(signOutForm).toBeVisible();
  await expect(signOutForm).toHaveAttribute('method', /post/i);
  await expect(signOutForm).toHaveAttribute('action', '/logout');
  await signOutForm.getByRole('button', { name: /^sign out$/i }).click();
  await expect(page).toHaveURL(`${ORIGIN}/?signedout=1`);
  await expect(page.getByRole('heading', { name: 'create your space' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText("you've been signed out.");
}

function storyKeyFromHref(href: string): string | null {
  return new URL(href, ORIGIN).searchParams.get('story');
}

export async function railStoryKeys(page: Page): Promise<string[]> {
  const links = page.locator('.story-carousel .story-carousel__open');
  await expect(links.first()).toBeVisible();
  const hrefs = await links.evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
  return hrefs.map(storyKeyFromHref).filter((key): key is string => Boolean(key));
}

export async function ownStoryKey(page: Page): Promise<string> {
  const slot = page
    .locator('.story-carousel__slot')
    .filter({ hasText: 'your story' })
    .first();
  await expect(slot).toBeVisible();
  const href = await slot.locator('.story-carousel__open').getAttribute('href');
  const key = href ? storyKeyFromHref(href) : null;
  expect(key).toBeTruthy();
  return key ?? '';
}

export async function openStory(page: Page, key: string): Promise<void> {
  await page.goto(`/stories?story=${encodeURIComponent(key)}`);
  await expect(page).toHaveURL(/\/stories\?story=.*&carousel=1#story-slide-/);
}

export async function openStoryChat(page: Page): Promise<void> {
  const toggle = page.locator('.story-carousel__comments-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(
    page.locator('.story-carousel__card[data-active="true"] .story-carousel__chat'),
  ).toBeVisible();
}

export function rawRequest(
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
