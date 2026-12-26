import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AXIS_THRESHOLD,
  CAROUSEL_SELECTOR,
  FLICK_VELOCITY,
  INTERACTIVE_SELECTOR,
  MOTION_REDUCE_QUERY,
  SNAP_FRACTION,
  arrowStatesAt,
  axisLock,
  clampIndex,
  clampProgress,
  isLiveStoriesPath,
  progressForDetent,
  resolveDesktopLayout,
  resolveInitialSlide,
  settleDetent,
} from './story-expanded-carousel';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D18 sheet detent gesture math', () => {
  it('pins the documented axis-lock, snap and flick constants', () => {
    expect(AXIS_THRESHOLD).toBe(8);
    expect(SNAP_FRACTION).toBe(0.35);
    expect(FLICK_VELOCITY).toBe(0.45);
    expect(MOTION_REDUCE_QUERY).toBe('(prefers-reduced-motion: reduce)');
    expect(CAROUSEL_SELECTOR).toBe('.expanded-carousel');
    expect(INTERACTIVE_SELECTOR).toContain('.stories-comments');
  });

  it('latches the horizontal or vertical axis after an 8px threshold', () => {
    expect(axisLock(0, 0)).toBe('pending');
    expect(axisLock(7, 7)).toBe('pending');
    expect(axisLock(-7, -7)).toBe('pending');
    expect(axisLock(8, 0)).toBe('horizontal');
    expect(axisLock(8, 8)).toBe('horizontal');
    expect(axisLock(0, 8)).toBe('vertical');
    expect(axisLock(5, -8)).toBe('vertical');
    expect(axisLock(-8, 5)).toBe('horizontal');
  });

  it('maps photo/comments drag deltas to sheet progress and clamps to 0..1', () => {
    expect(progressForDetent('photo', -72, 100)).toBeCloseTo(0.72);
    expect(progressForDetent('photo', 20, 100)).toBeCloseTo(-0.2);
    expect(progressForDetent('comments', 0, 100)).toBeCloseTo(1);
    expect(progressForDetent('comments', 28, 100)).toBeCloseTo(0.72);
    expect(clampProgress(-0.5)).toBe(0);
    expect(clampProgress(0.4)).toBe(0.4);
    expect(clampProgress(1.5)).toBe(1);
  });

  it('settles photo drags at the 35% snap or the upward 0.45px/ms flick', () => {
    expect(settleDetent('photo', 200, 160, 0, 100)).toBe('comments');
    expect(settleDetent('photo', 200, 165, 0, 100)).toBe('comments');
    expect(settleDetent('photo', 200, 166, 0, 100)).toBe('photo');
    expect(settleDetent('photo', 200, 200, -FLICK_VELOCITY, 100)).toBe('comments');
    expect(settleDetent('photo', 200, 200, -0.44, 100)).toBe('photo');
    expect(settleDetent('photo', 200, 230, 1, 100)).toBe('photo');
  });

  it('settles comments drags at 65% remaining or the downward 0.45px/ms flick', () => {
    expect(settleDetent('comments', 200, 265, 0, 100)).toBe('photo');
    expect(settleDetent('comments', 200, 235, 0, 100)).toBe('photo');
    expect(settleDetent('comments', 200, 234, 0, 100)).toBe('comments');
    expect(settleDetent('comments', 200, 230, 0, 100)).toBe('comments');
    expect(settleDetent('comments', 200, 200, FLICK_VELOCITY, 100)).toBe('photo');
    expect(settleDetent('comments', 200, 200, 0.44, 100)).toBe('comments');
  });
});

describe('carousel index, arrow and hash helpers', () => {
  it('clamps slide indices and recognises the live /stories path', () => {
    expect(clampIndex(-3, 3)).toBe(0);
    expect(clampIndex(1, 3)).toBe(1);
    expect(clampIndex(9, 3)).toBe(2);
    expect(clampIndex(0, 0)).toBe(0);
    expect(isLiveStoriesPath('/stories')).toBe(true);
    expect(isLiveStoriesPath('/stories/')).toBe(true);
    expect(isLiveStoriesPath('/profile')).toBe(false);
    expect(isLiveStoriesPath('/stories/extra')).toBe(false);
  });

  it('resolves desktop layout from the preview frame before the viewport query', () => {
    expect(resolveDesktopLayout('desktop', false)).toBe(true);
    expect(resolveDesktopLayout('mobile', true)).toBe(false);
    expect(resolveDesktopLayout(null, true)).toBe(true);
    expect(resolveDesktopLayout(null, false)).toBe(false);
  });

  it('resolves the initial slide from a slide id, anchor owner, or selected fallback', () => {
    const slideIds = ['story-slide-maya', 'story-slide-theo', 'story-slide-you'];
    expect(
      resolveInitialSlide({ hash: '#story-slide-theo', slideIds, selectedIndex: 0 }),
    ).toEqual({ index: 1, opensChat: false });
    expect(
      resolveInitialSlide({
        hash: '#story-slide-my%20story',
        slideIds: ['x', 'story-slide-my story'],
        selectedIndex: 0,
      }),
    ).toEqual({ index: 1, opensChat: false });

    // Post-comment landing on a chat anchor selects the owning slide and opens
    // the sheet; a photo anchor selects the slide without opening it.
    expect(
      resolveInitialSlide({
        hash: '#story-chat-maya',
        slideIds,
        selectedIndex: 0,
        targetOwnerIndex: 2,
        targetOpensChat: true,
      }),
    ).toEqual({ index: 2, opensChat: true });
    expect(
      resolveInitialSlide({
        hash: '#story-photo-maya',
        slideIds,
        selectedIndex: 0,
        targetOwnerIndex: 1,
        targetOpensChat: false,
      }),
    ).toEqual({ index: 1, opensChat: false });
    // A direct slide id wins over an unrelated target owner.
    expect(
      resolveInitialSlide({
        hash: '#story-slide-maya',
        slideIds,
        selectedIndex: 2,
        targetOwnerIndex: 2,
        targetOpensChat: true,
      }),
    ).toEqual({ index: 0, opensChat: false });

    // No hash: selected slide, then data-selected-index, clamped to range.
    expect(resolveInitialSlide({ hash: '', slideIds, selectedIndex: 1 })).toEqual({
      index: 1,
      opensChat: false,
    });
    expect(
      resolveInitialSlide({ hash: '', slideIds, selectedIndex: -1, selectedIndexData: '2' }),
    ).toEqual({ index: 2, opensChat: false });
    expect(
      resolveInitialSlide({ hash: '', slideIds, selectedIndex: -1, selectedIndexData: '9' }),
    ).toEqual({ index: 2, opensChat: false });
    expect(
      resolveInitialSlide({ hash: '', slideIds, selectedIndex: -1, selectedIndexData: '-2' }),
    ).toEqual({ index: 0, opensChat: false });
    expect(
      resolveInitialSlide({ hash: '', slideIds, selectedIndex: -1, selectedIndexData: 'nope' }),
    ).toEqual({ index: 0, opensChat: false });
    expect(resolveInitialSlide({ hash: '', slideIds: [] })).toEqual({
      index: 0,
      opensChat: false,
    });
  });

  it('falls back on malformed hash escapes and out-of-range anchor owners', () => {
    const slideIds = ['story-slide-maya', 'story-slide-theo'];
    expect(
      resolveInitialSlide({ hash: '#%E0%A4%A', slideIds, selectedIndex: 1 }),
    ).toEqual({ index: 1, opensChat: false });
    expect(
      resolveInitialSlide({
        hash: '#story-chat-maya',
        slideIds,
        selectedIndex: 1,
        targetOwnerIndex: 5,
        targetOpensChat: true,
      }),
    ).toEqual({ index: 1, opensChat: false });
    expect(
      resolveInitialSlide({
        hash: '#story-chat-maya',
        slideIds,
        selectedIndex: -1,
        targetOwnerIndex: -1,
        targetOpensChat: true,
        selectedIndexData: '0',
      }),
    ).toEqual({ index: 0, opensChat: false });
  });

  it('clamps carousel-level arrows at both ends with default story labels', () => {
    const slideIds = ['a', 'b', 'c'];
    const labels = ['Maya', 'Theo', ''];

    const first = arrowStatesAt(0, slideIds, labels);
    expect(first.prev).toEqual({
      hidden: true,
      href: null,
      label: 'Previous story',
      ariaDisabled: true,
    });
    expect(first.next).toEqual({
      hidden: false,
      href: '#b',
      label: 'Next story: Theo',
      ariaDisabled: false,
    });

    const middle = arrowStatesAt(1, slideIds, labels);
    expect(middle.prev).toEqual({
      hidden: false,
      href: '#a',
      label: 'Previous story: Maya',
      ariaDisabled: false,
    });
    expect(middle.next).toEqual({
      hidden: false,
      href: '#c',
      label: 'Next story: story',
      ariaDisabled: false,
    });

    const last = arrowStatesAt(2, slideIds, labels);
    expect(last.prev.href).toBe('#b');
    expect(last.next).toEqual({
      hidden: true,
      href: null,
      label: 'Next story',
      ariaDisabled: true,
    });

    const only = arrowStatesAt(0, ['a'], ['solo']);
    expect(only.prev.hidden).toBe(true);
    expect(only.next.hidden).toBe(true);
  });
});

describe('StoryExpandedCarousel module split contract (D37)', () => {
  it('bundles the script from the sibling TS module with only the init import inline', async () => {
    const component = await read('src/components/StoryExpandedCarousel.astro');
    expect(component).toContain(
      "import { initStoryExpandedCarousels } from './story-expanded-carousel';",
    );
    expect(component).toContain('initStoryExpandedCarousels();');
    expect(component).toContain('astro:page-load');
    expect(component.match(/<script\b/g)?.length).toBe(1);
    expect(component).not.toContain('is:inline');
    // Behavior lives in the module, not the Astro template.
    expect(component).not.toContain('addEventListener');
    expect(component).not.toContain('AXIS_THRESHOLD');
    expect(component).not.toContain('sheet.inert');
    expect(component).not.toContain('requestAnimationFrame');
  });

  it('initializes per root on astro:page-load and tears down document/window listeners once', async () => {
    const module = await read('src/components/story-expanded-carousel.ts');
    expect(module).toContain("document.addEventListener('astro:page-load'");
    expect(module).toContain('__chatmoCarouselRuntime');
    expect(module).toContain('runtime.bound');
    expect(module).toContain('if (!root.isConnected)');
    expect(module).toContain('AbortController');
    expect(module).toContain('signal: AbortSignal');
    expect(module).toContain('bindCarouselLifecycle()');
    expect(module).toContain('carousel.dataset.enhanced === \'true\'');
    // Every listener in the gesture/root layer carries the abort signal.
    const lines = module.split('\n');
    let listenerCount = 0;
    lines.forEach((line, index) => {
      if (!line.includes('addEventListener(')) return;
      if (line.includes("'astro:page-load'")) return;
      listenerCount += 1;
      const callSite = lines.slice(index, index + 14).join('\n');
      expect(callSite, line.trim()).toMatch(/\bsignal\b/);
    });
    expect(listenerCount).toBeGreaterThan(10);
  });

  it('documents the DOM contract in the module and keeps the matching component hooks', async () => {
    const module = await read('src/components/story-expanded-carousel.ts');
    const component = await read('src/components/StoryExpandedCarousel.astro');
    for (const token of [
      '.expanded-carousel',
      '.expanded-track',
      '.expanded-slide',
      '.expanded-arrow--prev',
      '.expanded-arrow--next',
      '.expanded-collapse',
      '.expanded-inner',
      '.stories-comments',
      '.sheet-head',
      '.chat-handle',
      '.comment-input',
      'data-detent',
      'data-open-chat-hash',
      'data-selected-index',
      'data-frame',
    ]) {
      expect(module, `DOM contract mentions ${token}`).toContain(token);
    }
    for (const hook of [
      'data-selected-index={safeSelected}',
      'data-slide-index={index}',
      'data-slide-label={label}',
      'data-story-key=',
      'class="expanded-arrow expanded-arrow--prev"',
      'class="expanded-arrow expanded-arrow--next"',
      'class="expanded-collapse"',
    ]) {
      expect(component, hook).toContain(hook);
    }
  });

  it('keeps the extracted script progressive-enhancement only', async () => {
    const module = await read('src/components/story-expanded-carousel.ts');
    expect(module).not.toMatch(/\/\/.*https?:\/\//i);
    expect(module).not.toContain('fetch(');
    expect(module).not.toMatch(/from ['"](?:react|vue|svelte|solid)/i);
    expect(module).not.toMatch(/navigator\.vibrate|\bvibrate\s*\(/);
    expect(module).not.toMatch(/window\.addEventListener\(\s*['"]touchmove['"]/);
    expect(module).toContain("chatScroll.addEventListener('touchmove'");
  });
});
