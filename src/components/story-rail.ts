// D45 StoriesRail progressive runtime: tracks centered rail card, syncs
// #active-handle / #active-comments metadata, interactive StoryIndicator dots,
// clamped card-relative arrows, and records source-card rect for viewer FLIP.
// Bundled via StoryRail.astro; ClientRouter-safe with AbortController teardown.
import { registerPageRuntime } from '../layouts/page-runtime';

export const FLIP_STORAGE_KEY = 'chatmo:story-flip-rect';

interface RailRuntime {
  roots: Map<HTMLElement, AbortController>;
}

function railRuntime(): RailRuntime {
  const win = window as typeof window & { __chatmoRailRuntime?: RailRuntime };
  return (win.__chatmoRailRuntime ??= { roots: new Map() });
}

function prefersReducedMotion(): boolean {
  if (document.documentElement.dataset.reducedMotion === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function saveFlipRect(card: HTMLElement, storyKey: string): void {
  try {
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    sessionStorage.setItem(
      FLIP_STORAGE_KEY,
      JSON.stringify({
        key: storyKey,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        ts: Date.now(),
      }),
    );
  } catch {
    // Ignore private-mode storage errors.
  }
}

function setupRail(rail: HTMLElement): void {
  const runtime = railRuntime();
  if (runtime.roots.has(rail)) return;

  const track = rail.querySelector<HTMLElement>('.rail-track');
  const items = Array.from(rail.querySelectorAll<HTMLElement>('.rail-item'));
  if (!track || items.length === 0) return;

  const controller = new AbortController();
  const { signal } = controller;
  runtime.roots.set(rail, controller);

  const stage = rail.closest<HTMLElement>('.rail-body') ?? rail.parentElement;
  const handleEl = stage?.querySelector<HTMLElement>('#active-handle') ?? null;
  const commentsEl = stage?.querySelector<HTMLAnchorElement>('#active-comments') ?? null;
  const indicator = stage?.querySelector<HTMLElement>('.story-indicator') ?? null;
  const dots = indicator
    ? Array.from(indicator.querySelectorAll<HTMLButtonElement>('.indicator-dot'))
    : [];
  const prevArrow = rail.querySelector<HTMLAnchorElement>('.rail-arrow--prev');
  const nextArrow = rail.querySelector<HTMLAnchorElement>('.rail-arrow--next');

  let activeIndex = 0;
  let scrollFrame = 0;

  function applyActive(index: number): void {
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    activeIndex = clamped;

    items.forEach((item, idx) => {
      const card = item.querySelector<HTMLElement>('.story-card--rail');
      if (card) {
        if (idx === clamped) card.setAttribute('aria-current', 'true');
        else card.removeAttribute('aria-current');
      }
    });

    const activeItem = items[clamped];
    if (handleEl) {
      handleEl.textContent = activeItem.dataset.storyHandle ?? '';
    }
    if (commentsEl) {
      const href = activeItem.dataset.storyCommentsHref;
      if (href) commentsEl.setAttribute('href', href);
      const label = activeItem.dataset.storyCommentsLabel;
      if (label) commentsEl.textContent = label;
    }

    if (indicator) {
      indicator.setAttribute('aria-label', `Story ${clamped + 1} of ${items.length}`);
    }
    dots.forEach((dot, idx) => {
      const isCurrent = idx === clamped;
      dot.classList.toggle('indicator-dot--active', isCurrent);
      if (isCurrent) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });

    if (prevArrow) {
      const atStart = clamped <= 0;
      prevArrow.toggleAttribute('data-disabled', atStart);
      if (atStart) prevArrow.setAttribute('aria-disabled', 'true');
      else prevArrow.removeAttribute('aria-disabled');
      const targetId = items[Math.max(0, clamped - 1)]?.querySelector('.story-card')?.id;
      if (targetId) prevArrow.setAttribute('href', `#${targetId}`);
    }

    if (nextArrow) {
      const atEnd = clamped >= items.length - 1;
      nextArrow.toggleAttribute('data-disabled', atEnd);
      if (atEnd) nextArrow.setAttribute('aria-disabled', 'true');
      else nextArrow.removeAttribute('aria-disabled');
      const targetId = items[Math.min(items.length - 1, clamped + 1)]?.querySelector('.story-card')?.id;
      if (targetId) nextArrow.setAttribute('href', `#${targetId}`);
    }
  }

  function scrollToIndex(index: number): void {
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    const item = items[clamped];
    if (!item || !track) return;
    const targetLeft = item.offsetLeft - (track.clientWidth - item.offsetWidth) / 2;
    track.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
    applyActive(clamped);
  }

  function syncFromScroll(): void {
    scrollFrame = 0;
    if (!track) return;
    const center = track.scrollLeft + track.clientWidth / 2;
    let nearest = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    items.forEach((item, idx) => {
      const itemCenter = item.offsetLeft + item.offsetWidth / 2;
      const dist = Math.abs(itemCenter - center);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = idx;
      }
    });
    if (nearest !== activeIndex) applyActive(nearest);
  }

  track.addEventListener(
    'scroll',
    () => {
      if (!scrollFrame) scrollFrame = requestAnimationFrame(syncFromScroll);
    },
    { passive: true, signal },
  );

  // Horizontal Shift+wheel support on the rail for desktop mice.
  track.addEventListener(
    'wheel',
    (event) => {
      if (event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        event.preventDefault();
        track.scrollLeft += event.deltaY;
      }
    },
    { passive: false, signal },
  );

  prevArrow?.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      if (activeIndex > 0) scrollToIndex(activeIndex - 1);
    },
    { signal },
  );

  nextArrow?.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      if (activeIndex < items.length - 1) scrollToIndex(activeIndex + 1);
    },
    { signal },
  );

  dots.forEach((dot, idx) => {
    dot.addEventListener(
      'click',
      () => {
        scrollToIndex(idx);
      },
      { signal },
    );
  });

  // Save source card rect right before navigating into the expanded viewer.
  items.forEach((item) => {
    const card = item.querySelector<HTMLAnchorElement>('a.story-card--rail');
    const storyKey = item.dataset.storyKey ?? '';
    if (!card || !storyKey) return;
    card.addEventListener(
      'click',
      () => {
        saveFlipRect(card, storyKey);
      },
      { signal },
    );
  });

  if (commentsEl) {
    commentsEl.addEventListener(
      'click',
      () => {
        const activeItem = items[activeIndex];
        const card = activeItem?.querySelector<HTMLElement>('.story-card--rail');
        const storyKey = activeItem?.dataset.storyKey ?? '';
        if (card && storyKey) saveFlipRect(card, storyKey);
      },
      { signal },
    );
  }

  applyActive(0);
}

export function initStoryRails(root: ParentNode = document): void {
  const runtime = railRuntime();
  for (const [el, controller] of runtime.roots) {
    if (!el.isConnected) {
      controller.abort();
      runtime.roots.delete(el);
    }
  }
  for (const rail of root.querySelectorAll<HTMLElement>('.story-rail')) {
    setupRail(rail);
  }
}

registerPageRuntime('story-rail', (doc) => {
  doc.addEventListener('astro:page-load', () => initStoryRails(doc));
});
