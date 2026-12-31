import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import StoryCarousel from './StoryCarousel.astro';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

const VIEWER_DID = 'did:plc:viewer';
const MAY = 'did:plc:may';
const THEO = 'did:plc:theo';
const NOW = Date.parse('2026-12-28T12:00:00Z');

function fixtureSlide(repo: string, rkey: string, name: string, text: string) {
  const nowIso = new Date(NOW - 5 * 60_000).toISOString();
  return {
    story: {
      repo,
      rkey,
      text,
      image: { cid: `cid-${rkey}`, mimeType: 'image/png', size: 10 },
      createdAt: nowIso,
      expiresAt: new Date(NOW + 3 * 60 * 60_000).toISOString(),
      uri: `at:space/${repo}/space.chatmo.community/self/${repo}/space.chatmo.story/${rkey}`,
      cid: `cid-${rkey}`,
      author: { displayName: name, handle: `${name.toLowerCase()}.test` },
    },
    own: false,
    comments: [
      {
        repo: VIEWER_DID,
        rkey: `c-${rkey}`,
        storyUri: `at:space/${repo}/space.chatmo.community/self/${repo}/space.chatmo.story/${rkey}`,
        text: 'hi there',
        createdAt: nowIso,
        expiresAt: new Date(NOW + 3 * 60 * 60_000).toISOString(),
        author: { displayName: 'You' },
      },
    ],
    imageSrc: `/dev/scene-${rkey}.png`,
    imageAlt: `scene for ${text}`,
  };
}

const SLIDES = [
  fixtureSlide(MAY, 'm1', 'May', 'golden hour walk'),
  fixtureSlide(THEO, 't1', 'Theo', 'night swim'),
];

describe('D46 single-component StoryCarousel', () => {
  it('renders one card per story with per-card underlay chat and no separate dialog/viewer', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(StoryCarousel, {
      props: { slides: SLIDES as never, now: NOW, viewerDid: VIEWER_DID },
    });

    expect(html).toContain('class="story-carousel"');
    expect(html).toContain('data-state="collapsed"');
    expect(html).toContain('data-selected-index="0"');
    expect(html).not.toContain('<dialog');
    expect(html).not.toContain('story-viewer__');
    expect(html.match(/class="story-carousel__card"/g)?.length).toBe(2);
    expect(html.match(/class="story-carousel__chat"/g)?.length).toBe(2);
    expect(html).toContain('golden hour walk');
    expect(html).toContain('night swim');
    expect(html).toContain('data-own="true"');
    expect(html).toContain('data-carousel-slides');
  });

  it('replies through the shared morph dock instead of a second inline composer', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(StoryCarousel, {
      props: {
        slides: SLIDES as never,
        now: NOW,
        viewerDid: VIEWER_DID,
      },
    });
    expect(html).not.toContain('story-carousel__chat-composer');
    expect(html).not.toContain('story-carousel__composer-wrap');
    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain("root.addEventListener(\n    'story-carousel:reply'");
    const page = await read('src/pages/dev/story-carousel.astro');
    const shell = await read('src/components/StoriesShell.astro');
    expect(page).toContain("import StoriesShell from '../../components/StoriesShell.astro';");
    expect(page).toContain('<StoriesShell');
    expect(page).not.toContain('class="morph-dock d46-dock-surface"');
    expect(shell).toContain('class="morph-dock d46-dock-surface"');
    expect(shell).toContain('<MorphComposer');
    expect(page).not.toContain('showComposer');
  });

  it('supports SSR expanded and chat-open initial states for direct links', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(StoryCarousel, {
      props: {
        slides: SLIDES as never,
        now: NOW,
        viewerDid: VIEWER_DID,
        initialExpandedIndex: 1,
        initialChatOpen: true,
      },
    });

    expect(html).toContain('data-state="expanded"');
    expect(html).toContain('data-selected-index="1"');
    expect(html).toContain('data-chat-open="true"');
    expect(html).toMatch(/class="story-carousel__card"[^>]*data-current="true"[^>]*data-active="true"/);
  });

  it('keeps the runtime in-place: FLIP card animation, centered track, hand-off and collapse without navigation', async () => {
    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain('card.animate(');
    expect(runtime).toContain('translate(${dx}px, ${dy}px) scale(${sx}, ${sy})');
    expect(runtime).toContain('function applyRingLayout(');
    expect(runtime).toContain('function cyclicOffset(');
    expect(runtime).toContain('function wrapIndex(');
    expect(runtime).toContain('function updateExpandedLift(');
    expect(runtime).toContain('function expand(');
    expect(runtime).toContain('function collapse(');
    expect(runtime).toContain(
      "applyState('expanded', next, { animate: true, openChat: chatOpen, ringDelta: delta })",
    );
    expect(runtime).toContain('function measureRailDragGeometry(');
    expect(runtime).toContain('function applyRailDragVisuals(');
    expect(runtime).toContain('function railScrollTarget(');
    expect(runtime).toContain('function applyCollapsedRailDrag(');
    expect(runtime).toContain('function finishCollapsedRailDrag(');
    expect(runtime).toContain('function commitRailWheel(');
    expect(runtime).toContain('function startRailMomentum(');
    expect(runtime).toContain('RAIL_VELOCITY_SMOOTHING_MS');
    expect(runtime).toContain('RAIL_FRICTION');
    expect(runtime).not.toContain('Math.min(step * 2');
    expect(runtime).not.toContain('railSettleTiming');
    expect(runtime).not.toContain('railReleaseVelocity');
    expect(runtime).toContain('function finishVerticalDrag(');
    expect(runtime).toContain('function verticalDetents(');
    expect(runtime).toContain('CHAT_WHEEL_LOCK_MS');
    expect(runtime).toContain('wheelLockedUntil');
    expect(runtime).not.toContain('function pushVerticalWheel(');
    expect(runtime).toContain('--sc-rail-drag-p');
    expect(runtime).toContain('--sc-dock-scale-min');
    expect(runtime).toContain('prepareDockHandoff');
    expect(runtime).toContain('releaseDockHandoff');
    expect(runtime).toContain("expand(index, state === 'collapsed' ? { openChat: false } : { openChat: chatOpen })");
    expect(runtime).toContain("'is-rail-dragging'");
    expect(runtime).toContain("applyState('collapsed', selectedIndex, { animate: true })");
    expect(runtime).toContain('isDoubleTap');
    expect(runtime).toContain('suppressClick = true;');
    expect(runtime).not.toMatch(/location\.assign|location\.href\s*=|sessionStorage/);
    expect(runtime).toContain('window.history.replaceState');
    expect(runtime).toContain('ensureComments');
    expect(runtime).toContain('sendLiveComment');
    expect(runtime).toContain("story-carousel:reply-state");
    expect(runtime).toContain("story-carousel:state-change");
    expect(runtime).toContain('root.dataset.carouselLive');

    const component = await read('src/components/StoryCarousel.astro');
    expect(component).toContain('margin-top: calc(var(--sc-expanded-lift, 0px) * -1);');
    expect(component).toContain('min(408px, calc((var(--sc-viewport-h) - 160px) * 306 / 480))');
    expect(component).toContain('height: var(--sc-viewport-h);');
    expect(component).toContain('inset: 0 0 auto;');
    expect(component).toContain('.story-carousel__progress');
    expect(component).toContain('data-carousel-live=');
    expect(component).toContain('data-carousel-chat-alert');
  });

  it('fills sparse rails with hidden ghost peeks so the collapsed ring scrolls continuously', async () => {
    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain('story-carousel__slot--clone');
    expect(runtime).toContain('story-carousel__ghost');
    expect(runtime).toContain('function ghostCopiesPerSlide(');
    expect(runtime).toContain('function animateCollapsedRing(');
    expect(runtime).toContain('ringDelta');
    expect(runtime).toContain("clone.querySelectorAll('[id]')");
    const component = await read('src/components/StoryCarousel.astro');
    expect(component).toContain('.story-carousel__ghost');
    expect(component).toContain(
      ".story-carousel[data-state='expanded'] .story-carousel__ghost",
    );
  });

  it('keeps the scene placeholder and hides post text until focus sweeps the photo in', async () => {
    const component = await read('src/components/StoryCarousel.astro');
    expect(component).toContain('story-carousel__placeholder');
    expect(component).toContain("const PLACEHOLDER_VARIANTS = ['dusk', 'tide', 'bloom'] as const;");
    expect(component).toContain('data-placeholder-variant={placeholderVariant}');
    expect(component).toContain('story-carousel__placeholder-sun-glow');
    expect(component).toContain('story-carousel__placeholder-sun"');
    expect(component).toContain('story-carousel__placeholder-star--three');
    expect(component).toContain('story-carousel__placeholder-hill--mid');
    expect(component).toContain('story-carousel__placeholder-tint');
    expect(component).toContain("data-placeholder-variant='tide'");
    expect(component).toContain("data-placeholder-variant='bloom'");
    expect(component).toContain('--sc-placeholder-dusk-sky');
    expect(component).toContain('--sc-placeholder-tide-sky');
    expect(component).toContain('--sc-placeholder-bloom-sky');
    expect(component).toContain('.story-carousel__image.is-image-loading');
    expect(component).toContain('loading="lazy"');
    expect(component).toContain('decoding="async"');
    expect(component).toContain('--sc-focus-fade: 760ms;');
    expect(component).toContain('--sc-focus-fade-return: 240ms;');
    expect(component).toContain('--sc-focus-fade-ease: cubic-bezier(0.4, 0, 0.2, 1);');
    expect(component).toContain(
      'animation: story-carousel-reveal-ltr var(--sc-focus-fade) var(--sc-focus-fade-ease) both;',
    );
    expect(component).toContain(
      'animation: story-carousel-caption-reveal-ltr var(--sc-focus-fade) var(--sc-focus-fade-ease) both;',
    );
    expect(component).toContain('--sc-image-zoom: 1.04;');
    expect(component).toContain('--sc-reveal-mask-size: 300% 100%;');
    expect(component).toContain('--sc-reveal-edge-start: 54%;');
    expect(component).toContain('--sc-reveal-edge-end: 64%;');
    expect(component).toContain('--sc-reveal-visible: 0% 0;');
    expect(component).toContain('--sc-reveal-hidden: 100% 0;');
    expect(component).toContain('--sc-reveal-visible: 100% 0;');
    expect(component).toContain('--sc-reveal-hidden: 0% 0;');
    expect(component).toContain('data-focus-direction="ltr"');
    expect(component).toContain('.story-carousel[data-focus-direction=\'rtl\'] .story-carousel__image');
    expect(component).toContain('.story-carousel[data-focus-direction=\'rtl\'] .story-carousel__caption');
    expect(component).toContain('animation: story-carousel-reveal-ltr');
    expect(component).toContain('animation-name: story-carousel-reveal-rtl;');
    expect(component).toContain('@keyframes story-carousel-reveal-rtl');
    expect(component).toContain('animation: story-carousel-caption-reveal-ltr');
    expect(component).toContain('animation-name: story-carousel-caption-reveal-rtl;');
    expect(component).toContain(
      ".story-carousel__card:not([data-current='true']) .story-carousel__image",
    );
    expect(component).toContain('.story-carousel__ghost .story-carousel__image');
    expect(component).toContain(
      ".story-carousel__card:not([data-current='true']) .story-carousel__caption",
    );
    expect(component).toContain('.story-carousel__ghost .story-carousel__caption');
    expect(component).toContain(
      "html.js\n    .story-carousel__card[data-current='true']:not(:has(.story-carousel__image.is-image-ready))\n    .story-carousel__caption",
    );
    expect(component).toContain('mask-position: var(--sc-reveal-hidden);');
    expect(component).toContain('.story-carousel__image.is-image-error');
    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain('function hydrateCardImage(');
    expect(runtime).toContain(
      "image.classList.remove('is-image-ready', 'is-image-error');",
    );
    expect(runtime).toContain('function setFocusDirection(');
    expect(runtime).toContain("root.dataset.focusDirection = delta > 0 ? 'ltr' : 'rtl';");
    expect(runtime).toContain('setFocusDirection(');
    expect(runtime).toContain("root.dataset.carouselReady = 'true';");
    expect(runtime).toContain('if (count === 2) return index - selected;');
    expect(runtime).toContain('if (count <= 2) return [];');
    expect(runtime).toContain('if (count <= 2) return 0;');
    expect(runtime).toContain('function indexForDelta(');
    expect(runtime).toContain('const raw = selectedIndex + delta;');
    expect(runtime).toContain('RAIL_WHEEL_NOTCH_IDLE_MS');
    expect(runtime).toContain('wheelLockedUntil');
    expect(runtime).not.toContain('const WHEEL_LOCK_MS = 380;');
  });

  it('walks the continuous four-detent vertical pointer axis and keeps comment bars distinct from chat bubbles', async () => {
    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain('function verticalDetents(');
    expect(runtime).toContain('[0, d1, d2, d2 + geom.fullDistance]');
    expect(runtime).toContain('VERTICAL_FLICK_MAX_DURATION_MS');
    expect(runtime).toContain('VERTICAL_FLICK_MIN_VELOCITY');
    expect(runtime).toContain('applyState(nextState, selectedIndex, { animate: true, ...options })');
    expect(runtime).toContain('wheelLockedUntil');
    expect(runtime).not.toContain('function pushVerticalWheel(');
    expect(runtime).toContain('function applyVerticalPosition(');

    const component = await read('src/components/StoryCarousel.astro');
    expect(component).toContain('.story-carousel.is-rail-dragging .story-carousel__card');
    expect(component).toContain('--sc-chat-bubble-radius: 5px 5px 18px 18px;');
    expect(component).toContain('--sc-room-bubble-radius: 5px 18px 18px 18px;');
    expect(component).toContain('--sc-room-own-radius: 18px 18px 5px 18px;');
  });

  it('supports the fourth full-chat state with an 800px cap and visible sibling/topbar chrome', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(StoryCarousel, {
      props: {
        slides: SLIDES as never,
        now: NOW,
        viewerDid: VIEWER_DID,
        initialExpandedIndex: 0,
        initialChatOpen: true,
        initialChatFull: true,
      },
    });
    expect(html).toContain('data-chat-open="true"');
    expect(html).toContain('data-chat-full="true"');
    expect(html.match(/class="story-carousel__chat-mode"/g)?.length).toBe(2);
    expect(html).not.toContain('story-carousel__chat-mode--full');

    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain('const FULL_CHAT_MAX_WIDTH = 800;');
    expect(runtime).toContain('const FULL_CHAT_REVEAL_FRACTION = 0.68;');
    expect(runtime).toContain("root.dataset.chatFull = chatFull ? 'true' : 'false'");
    expect(runtime).toContain("'is-chat-full-dragging'");
    expect(runtime).toContain('fullChat: true');
    expect(runtime).toContain('--sc-chat-full-p');

    const component = await read('src/components/StoryCarousel.astro');
    expect(component).toContain(".story-carousel[data-chat-full='true']");
    expect(component).toContain('right: max(0px, calc(50% - 400px));');
    expect(component).toContain(
      ".story-carousel__slot:has(> .story-carousel__card[data-active='true'])",
    );

    const devPage = await read('src/pages/dev/story-carousel.astro');
    expect(devPage).toContain("| 'mobile-full-chat'");
    expect(devPage).toContain("| 'desktop-full-chat'");
    expect(devPage).toContain('initialChatFull={screen.chatFull ?? false}');
  });

  it('scopes expanded horizontal drag work to visible cards and rebases selection without a ring rebuild', async () => {
    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain('function syncExpandedDragSelection(');
    expect(runtime).toContain('rebaseExpandedDragRing(targetIndex)');
    expect(runtime).not.toContain(
      'selectedIndex = targetIndex;\n      syncStateChrome();\n      clearExpandedPhysicsOverrides();\n      applyRingLayout();',
    );
    expect(runtime).toContain('function focusElementsFor(');
    expect(runtime).toContain('const culledExpandedSlots = new WeakSet<HTMLElement>();');
    expect(runtime).toContain("setStyleIfChanged(slot, '--sc-offset-x', `${x < 0 ? -99999 : 99999}px`)");
    expect(runtime).toContain('if (mix <= 0.0005 || mix >= 0.9995)');
    expect(runtime).toContain('renderedComments.get(index) !== slide.comments');
    expect(runtime).toContain("root.classList.add('is-expanded-dragging');");

    const component = await read('src/components/StoryCarousel.astro');
    expect(component).toContain(
      ".story-carousel__card:not([data-drag-chat='true'])",
    );
    expect(component).toContain(
      ".story-carousel__slot:not([data-drag-visible='true'])",
    );
    expect(component).not.toContain('var(--sc-focus-wipe-image)');

    const css = await read('src/styles/d46.css');
    for (const property of [
      '--sc-offset-x',
      '--sc-card-focus-p',
      '--sc-card-chat-p',
      '--sc-focus-opacity',
      '--sc-focus-scale',
      '--sc-focus-wipe-start',
      '--sc-focus-wipe-end',
      '--sc-focus-wipe-angle',
    ]) {
      expect(css).toContain(`@property ${property} {`);
    }
    expect(css).toContain('inherits: false;');
  });

  it('keeps non-full-chat expanded horizontal drag cards on a fixed footprint with unscaled chrome layers', async () => {
    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain('function ensureHorizontalDragChrome(');
    expect(runtime).toContain(
      "el.className = 'story-carousel__card story-carousel__drag-chrome';",
    );
    expect(runtime).toContain('const useChromeLayer =');
    expect(runtime).toContain(
      '!geom.fullChat && !absoluteActive && mix > 0.0005 && mix < 0.9995',
    );
    expect(runtime).toContain(
      "setStyleIfChanged(card, 'transform', `scale(${scale.toFixed(5)})`)",
    );
    expect(runtime).toContain('function clearHorizontalDragChrome(');
    expect(runtime).toContain('card.dataset.dragLayer');

    const component = await read('src/components/StoryCarousel.astro');
    expect(component).toContain('.story-carousel__drag-chrome {');
    expect(component).toContain('border: 1px solid transparent !important;');
    expect(component).toContain('.story-carousel__drag-surface {');
    expect(component).toContain(
      ".story-carousel__card[data-drag-layer='true']",
    );
    expect(component).toContain(
      'var(--sc-chat-reveal) * var(--sc-card-chat-p, 0) * -1',
    );
  });

  it('keeps the collapsed microtext row card-edge aligned with the progress pips below it', async () => {
    const component = await read('src/components/StoryCarousel.astro');
    expect(component).toMatch(
      /\.story-carousel__controls \{[\s\S]*?padding-inline: 0;/,
    );
    expect(component).toContain(
      "grid-template-areas:\n      'handle comments'\n      'progress progress';",
    );
    expect(component).toContain("grid-template-areas: 'progress comments';");
    expect(component).not.toContain('story-carousel__composer-wrap');
    expect(component).not.toContain("'composer composer'");
  });

  it('mounts the live /stories carousel inside the morphing dock shell', async () => {
    const stories = await read('src/pages/stories.astro');
    const shell = await read('src/components/StoriesShell.astro');
    expect(stories).toContain("import '../styles/d46.css';");
    expect(stories).toContain("import StoriesShell from '../components/StoriesShell.astro';");
    expect(stories).toContain("import StoryCarousel from '../components/StoryCarousel.astro';");
    expect(stories).toContain('<StoriesShell expanded={storyTarget !== null}>');
    expect(stories).toContain('<StoryCarousel');
    expect(stories).toContain('live');
    expect(stories).toContain('initialExpandedIndex={view.selectedIndex}');
    expect(stories).not.toContain('class="morph-dock d46-dock-surface"');
    expect(shell).toContain('class="morph-dock d46-dock-surface"');
    expect(shell).toContain('<MorphComposer');
    expect(shell).toContain('<StoryDock');
    const live = await read('src/components/stories-live.ts');
    expect(live).toContain("registerPageRuntime('stories-live'");
    expect(live).toContain('story-carousel:reply-state');
    expect(live).toContain('--shell-height');
  });

  it('registers the isolated /dev/story-carousel preview route', async () => {
    const page = await read('src/pages/dev/story-carousel.astro');
    expect(page).toContain("import StoryCarousel from '../../components/StoryCarousel.astro'");
    expect(page).toContain('initialExpandedIndex={screen.expanded ? 0 : null}');
    expect(page).toContain('initialChatOpen={screen.chatOpen ?? false}');
    const index = await read('src/pages/dev/index.astro');
    expect(index).toContain("href: '/dev/story-carousel'");
  });

  it('keeps live /stories card, topbar and dock metrics aligned with the workshop frames', async () => {
    const stories = await read('src/pages/stories.astro');
    const shell = await read('src/components/StoriesShell.astro');
    expect(shell).toContain('clamp(120px, calc(var(--stories-layout-h) * 0.6375 - 200px), 306px)');
    expect(shell).toContain('clamp(120px, calc(var(--stories-layout-h) * 0.6375 - 200px), 350px)');
    expect(shell).toContain('min(calc(100cqw - 40px), calc(240px * 306 / 480))');
    expect(stories).not.toContain('min(calc(100cqw - 40px), calc(240px * 306 / 480))');
    expect(shell).toContain('--stories-dock-bottom');
    expect(shell).toContain('--story-morph-open-w');
    expect(stories).toContain('transition: opacity 0.16s ease;');

    const topbar = await read('src/components/StoriesTopBar.astro');
    expect(topbar).toContain(
      'padding: max(clamp(21px, 6.2vw, 28px), calc(var(--safe-top) + 12px)) var(--space-5) 0;',
    );
    expect(topbar).toContain(
      'padding: max(var(--space-8), calc(var(--safe-top) + 12px)) var(--size-gutter-desktop) 0;',
    );
    expect(topbar).toContain('font-size: var(--typography-size-wordmark);');

    const appTopbar = await read('src/components/AppTopBar.astro');
    expect(appTopbar).toMatch(
      /@media \(min-width: 1024px\) \{[\s\S]*?\.app-topbar--stories \.wordmark \{[\s\S]*?font-size: var\(--typography-size-wordmark\);/,
    );
  });

  it('settles drag, wheel, focus and resize state without leaving stale handles', async () => {
    const runtime = await read('src/components/story-carousel.ts');
    expect(runtime).toContain('cardFocusCache.delete(card);');
    expect(runtime).toContain('cardFocusCache.delete(ghost.card);');
    expect(runtime).toContain(
      "layer.markerImage.classList.toggle('is-image-ready', imageReady)",
    );
    expect(runtime).toContain('const focusToken = ++railFocusFadeToken;');
    expect(runtime).toContain(
      'if (focusToken !== railFocusFadeToken || token !== ringAnimationToken) return;',
    );
    expect(runtime).toContain("probe.style.width = 'var(--story-morph-open-w)';");
    expect(runtime).toContain('resizeFrame = requestAnimationFrame(flushResize);');

    const component = await read('src/components/StoryCarousel.astro');
    expect(component).not.toContain(':target');
  });
});
