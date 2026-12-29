// Mobile keyboard / visual-viewport polish (D16/D17 polish): when the software
// keyboard opens or resizes the visible viewport, keep bottom-pinned inner
// scrollers anchored to their newest content and scroll focused fields into
// view inside their inner scroller. Works with Base's --app-height sync and is
// idempotent across ClientRouter navigations (one window registry).
// Tests: shell.unit.test.ts + e2e/23-keyboard.spec.ts.

const SCROLLABLE_SELECTOR =
  '.page, .messages-hub__chat-scroll, .thread-scroll, .chat-scroll, .composer-scroll, .story-carousel__chat-list';

interface RevealWindow extends Window {
  __chatmoKeyboardReveal?: boolean;
}

function isEditable(target: Element | null): target is HTMLElement {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  );
}

function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

function visibleBounds(): { top: number; bottom: number; height: number } {
  const vv = window.visualViewport;
  if (!vv) {
    return { top: 0, bottom: window.innerHeight, height: window.innerHeight };
  }
  return {
    top: vv.offsetTop,
    bottom: vv.offsetTop + vv.height,
    height: vv.height,
  };
}

function scrollableAncestor(el: HTMLElement): HTMLElement | null {
  let parent = el.parentElement;
  while (parent && parent !== document.body) {
    const style = getComputedStyle(parent);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      parent.scrollHeight > parent.clientHeight + 1
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

function revealFocusedField(): void {
  const active = document.activeElement;
  if (!isEditable(active) || !isVisible(active)) return;
  if (document.body.classList.contains('story-viewer-open')) return;
  const view = visibleBounds();
  const margin = 16;
  const rect = active.getBoundingClientRect();
  const scroller = scrollableAncestor(active);
  if (!scroller) return;
  const scrollerRect = scroller.getBoundingClientRect();
  const visibleTop = Math.max(scrollerRect.top, view.top) + margin;
  const visibleBottom = Math.min(scrollerRect.bottom, view.bottom) - margin;
  if (visibleBottom <= visibleTop) return;
  if (rect.bottom > visibleBottom) {
    scroller.scrollTop += rect.bottom - visibleBottom;
  } else if (rect.top < visibleTop) {
    scroller.scrollTop -= visibleTop - rect.top;
  }
}

function nearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= 4;
}

function isAnchorScroller(el: HTMLElement): boolean {
  return el.matches(SCROLLABLE_SELECTOR) && isVisible(el);
}

function anchorScrollers(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(SCROLLABLE_SELECTOR)).filter(
    isAnchorScroller,
  );
}

/** Start once-guarded document/window keyboard viewport listeners. */
export function startKeyboardReveal(): void {
  const win = window as RevealWindow;
  if (win.__chatmoKeyboardReveal) return;
  win.__chatmoKeyboardReveal = true;

  let pinned = new Map<HTMLElement, boolean>();
  let frame = 0;
  let timer = 0;

  function recordPinned(): void {
    const next = new Map<HTMLElement, boolean>();
    for (const el of anchorScrollers()) next.set(el, nearBottom(el));
    pinned = next;
  }

  function restorePinned(): void {
    if (!isEditable(document.activeElement)) return;
    for (const [el, wasNearBottom] of pinned) {
      if (!el.isConnected || !wasNearBottom) continue;
      if (!isAnchorScroller(el)) continue;
      if (el.scrollHeight <= el.clientHeight + 1) continue;
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    }
  }

  function reveal(): void {
    restorePinned();
    revealFocusedField();
  }

  function schedule(): void {
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        reveal();
      });
    }
    if (timer) clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = 0;
      reveal();
    }, 240);
  }

  document.addEventListener('focusin', () => {
    recordPinned();
    schedule();
  });
  document.addEventListener('focusout', () => {
    if (!isEditable(document.activeElement)) {
      // Keep the last snapshot until the keyboard resize settles; the next
      // focusin refreshes it.
      schedule();
    }
  });
  window.visualViewport?.addEventListener('resize', schedule, { passive: true });
  window.visualViewport?.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  document.addEventListener('astro:page-load', () => {
    pinned = new Map();
    schedule();
  });
}
