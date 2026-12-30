// App shell and responsive contract: document lock/viewport tracking on
// every route, touch/selection/reduced-motion polish, the styled 404 and the
// grouped decorative sparkles.
import { test, expect } from '@playwright/test';
import { fixtureMembers, signIn, chooseStoryFile } from './helpers';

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
      'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-visual',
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
    await expect(page.locator('.story-carousel__card[data-active="true"]')).toBeVisible();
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
      submitTouchAction: style('.signin-submit')?.touchAction,
      brandTouchAction: style('.brand')?.touchAction,
      topbarUserSelect: style('.landing-header')?.userSelect,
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
    const raw = getComputedStyle(document.querySelector('.signin-submit') as HTMLElement)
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
  const brand = page.getByRole('link', { name: 'chatmo home' });
  await expect(brand.locator('svg')).toHaveCount(1);
  await expect(brand.locator('svg path')).toHaveCount(3);
  // The landing sign-in card uses the same three-sparkle wordmark group.
  await expect(page.locator('.signin-card__sparkle svg')).toHaveCount(1);
  await expect(page.locator('.signin-card__sparkle svg path')).toHaveCount(3);
  await page.goto('/this-page-does-not-exist');
  await expect(page.locator('.error-topbar .wordmark svg')).toHaveCount(1);
  await expect(page.locator('.error-topbar .wordmark svg path')).toHaveCount(3);
  await expect(page.locator('.error-sparkles svg')).toHaveCount(3);
  await page.goto('/dev/stories?screen=empty');
  await expect(page.locator('.topbar .wordmark svg')).toHaveCount(1);
  await expect(page.locator('.topbar .wordmark svg path')).toHaveCount(3);
  await expect(page.locator('.stories-empty svg')).toHaveCount(3);
});
