// Inner-scroll memory (S0, #138): the app shell owns all scrolling inside
// inner scrollers (`html`/`body` locked, `.app-shell` fixed), so the browser
// itself can never restore an offset across navigations. This progressive
// enhancement saves every documented shell scroller's offset per
// `pathname+search` in `sessionStorage` and restores it after load or after
// streamed content arrives. Bundled through the `<script>` import in
// `Base.astro` (no framework, no network, no secrets); pages without
// JavaScript are unchanged.
//
// DOM contract (docs/design/mobile-shell.md scroller list):
// - vertical scrollers: `.messages-page`, `.messages-hub__rail`,
//   `.thread-scroll`, `.rail-body`, `.stories-empty-wrap`, `.composer-scroll`,
//   `.chat-scroll`, `.page` (profile hub, login landing, error screen)
// - horizontal scroller (scrollLeft is the remembered offset): `.rail-track`
//
// `.expanded-track` is deliberately NOT remembered: the expanded carousel's
// position is encoded in the URL itself (D18 `#story-slide-…` hash anchors,
// scroll-snap centering, selected-slide sync), so restoring a saved
// `scrollLeft` there desyncs the selected slide from the hash — the
// `?story=…&carousel=1#story-slide-…` deep link already restores position
// exactly, and a `pagehide` can catch the snap glide mid-animation between
// two slides (seen breaking the comment-landing slide selection in e2e/11).
//
// Semantics: save on scroll (rAF-throttled, one capture listener sees every
// inner scroller because element scroll events do not bubble) and flush on
// `pagehide`; restore on load when an entry exists, retrying while streamed
// content arrives (bounded rAF/MutationObserver window, ~2s); a user scroll
// that races the restore wins and drops that scroller's restore; offsets are
// clamped to the scroller's current max; fresh visits (no entry) do nothing
// and storage failures (private mode, quota) stay silent. D41: client-side
// ClientRouter swaps skip re-running this module, so the same module also
// flushes the outgoing page's offsets on `astro:before-swap` and restores the
// incoming page's offsets on `astro:page-load` (keyed by the new URL).

import { registerPageRuntime } from './page-runtime';

export const STORAGE_PREFIX = 'chatmo-scroll:';

// D43: a scroller marked with `data-scroll-skip` (the `/messages/<did>?compose=1`
// thread handoff, which must land at the newest message) is not restored from
// memory; compose landing wins over a saved offset for the same thread.
export const SCROLL_SKIP_ATTR = 'data-scroll-skip';

export function skipsScrollRestore(el: { hasAttribute(name: string): boolean }): boolean {
  return el.hasAttribute(SCROLL_SKIP_ATTR);
}

export const SCROLL_SELECTORS = [
  '.messages-page',
  '.messages-hub__rail',
  '.thread-scroll',
  '.rail-body',
  '.stories-empty-wrap',
  '.composer-scroll',
  '.chat-scroll',
  '.page',
  '.rail-track',
] as const;

export const HORIZONTAL_SELECTORS = new Set<string>(['.rail-track']);

export interface ScrollOffsets {
  top: number;
  left: number;
}

/** One saved page: scroller selector -> its offset pair. */
export type ScrollEntry = Record<string, ScrollOffsets>;

/** Storage key for one URL: every scroller of that page shares it. */
export function scrollKey(pathname: string, search: string): string {
  return STORAGE_PREFIX + pathname + search;
}

function isOffset(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function serializeScrollEntry(entry: ScrollEntry): string {
  return JSON.stringify(entry);
}

/** Parse stored JSON; anything malformed, unknown-selector or non-numeric is dropped. */
export function parseScrollEntry(
  raw: string | null | undefined,
  selectors: readonly string[] = SCROLL_SELECTORS,
): ScrollEntry {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  const known = new Set(selectors);
  const out: ScrollEntry = {};
  for (const [selector, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!known.has(selector) || typeof value !== 'object' || value === null) continue;
    const { top, left } = value as Record<string, unknown>;
    if (!isOffset(top) || !isOffset(left)) continue;
    out[selector] = { top, left };
  }
  return out;
}

/** Clamp a saved offset to the scroller's current max (content may have shrunk). */
export function clampOffset(value: number, max: number): number {
  return Math.max(0, Math.min(value, max));
}

/**
 * Restore window: how long the bounded rAF/MutationObserver retry keeps
 * waiting for streamed content before giving up on the remaining scrollers.
 */
const RESTORE_TIMEOUT_MS = 2000;

type Pending = Map<HTMLElement, { offsets: ScrollOffsets; horizontal: boolean }>;

export function startScrollMemory(doc: Document = document): void {
  const win = doc.defaultView;
  if (!win) return;
  if (!registerPageRuntime('scroll-memory', () => bindScrollMemory(doc, win), doc)) return;
}

function bindScrollMemory(doc: Document, win: Window): void {

  // sessionStorage can throw in private mode or on quota errors: degrade to a no-op.
  const storage = {
    get(key: string): string | null {
      try {
        return win.sessionStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key: string, value: string): void {
      try {
        win.sessionStorage.setItem(key, value);
      } catch {
        /* private mode / quota: fail silently */
      }
    },
  };

  const key = () => scrollKey(win.location.pathname, win.location.search);
  // D41: remember the page whose DOM is mounted; ClientRouter swaps update
  // history before the new astro:page-load and skip re-running this module.
  let currentKey = key();

  let frame = 0;
  let stopRestore: (() => void) | null = null;

  function collect(): ScrollEntry {
    const entry: ScrollEntry = {};
    for (const selector of SCROLL_SELECTORS) {
      const el = doc.querySelector(selector);
      if (!(el instanceof HTMLElement)) continue;
      const top = el.scrollTop;
      const left = el.scrollLeft;
      if (top === 0 && left === 0) continue;
      entry[selector] = { top, left };
    }
    return entry;
  }

  function save(): void {
    frame = 0;
    storage.set(currentKey, serializeScrollEntry(collect()));
  }

  function queueSave(): void {
    if (frame) return;
    frame = requestAnimationFrame(save);
  }

  // Element scroll events do not bubble, but a document-level capture
  // listener still sees every one of them.
  doc.addEventListener('scroll', queueSave, { capture: true, passive: true });
  win.addEventListener('pagehide', () => {
    // Flush synchronously: rAF callbacks do not run after pagehide.
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    save();
  });

  const saved = parseScrollEntry(storage.get(key()));
  if (Object.keys(saved).length > 0) restore(saved);

  function readOffsets(el: HTMLElement, horizontal: boolean): ScrollOffsets {
    return horizontal ? { top: 0, left: el.scrollLeft } : { top: el.scrollTop, left: 0 };
  }

  function restore(entry: ScrollEntry): void {
    stopRestore?.();
    const pending: Pending = new Map();
    for (const [selector, offsets] of Object.entries(entry)) {
      const el = doc.querySelector(selector);
      if (!(el instanceof HTMLElement)) continue;
      if (skipsScrollRestore(el)) continue;
      pending.set(el, { offsets, horizontal: HORIZONTAL_SELECTORS.has(selector) });
    }
    if (pending.size === 0) return;

    let observer: MutationObserver | null = null;
    let frame = 0;
    let deadline = 0;

    function done(): void {
      if (stopRestore === done) stopRestore = null;
      doc.removeEventListener('scroll', onScroll, true);
      if (observer) observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      clearTimeout(deadline);
    }
    stopRestore = done;

    function onScroll(event: Event): void {
      const el = event.target;
      if (!(el instanceof HTMLElement)) return;
      const watched = pending.get(el);
      if (!watched) return;
      const current = readOffsets(el, watched.horizontal);
      const target = watched.offsets;
      const horizontal = watched.horizontal;
      if (
        current.top === (horizontal ? 0 : target.top) &&
        current.left === (horizontal ? target.left : 0)
      ) {
        // Applied (the programmatic set fires its own scroll event): finished.
        pending.delete(el);
      } else if (current.top !== 0 || current.left !== 0) {
        // The user scrolled this scroller first: their offset wins.
        pending.delete(el);
      }
      if (pending.size === 0) done();
    }

    function attempt(): void {
      frame = 0;
      for (const [el, watched] of pending) {
        const { offsets, horizontal } = watched;
        const maxTop = el.scrollHeight - el.clientHeight;
        const maxLeft = el.scrollWidth - el.clientWidth;
        if (!horizontal && maxTop <= 0) continue; // content still streaming
        if (horizontal && maxLeft <= 0) continue;
        el.scrollTop = horizontal ? 0 : clampOffset(offsets.top, maxTop);
        el.scrollLeft = horizontal ? clampOffset(offsets.left, maxLeft) : 0;
      }
    }

    function schedule(): void {
      if (frame) return;
      frame = requestAnimationFrame(attempt);
    }

    // Every applied restore fires a scroll event that clears its own pending
    // entry; scrollers whose content has not streamed in stay pending and get
    // retried on mutations (and the bounded rAF poll) until the deadline.
    deadline = window.setTimeout(done, RESTORE_TIMEOUT_MS);
    if (doc.body) {
      observer = new MutationObserver(schedule);
      observer.observe(doc.body, { childList: true, subtree: true });
    }
    doc.addEventListener('scroll', onScroll, true);
    schedule();
  }

  // D41: ClientRouter swaps keep this module loaded and skip re-running it.
  // Flush the outgoing page's offsets before the body is replaced (history
  // may already point at the destination), then restore the incoming page's
  // offsets once the swap has mounted its DOM on astro:page-load.
  doc.addEventListener('astro:before-swap', () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    save();
  });
  doc.addEventListener('astro:page-load', () => {
    const nextKey = key();
    if (nextKey === currentKey) return;
    currentKey = nextKey;
    const next = parseScrollEntry(storage.get(currentKey));
    if (Object.keys(next).length > 0) restore(next);
  });
}
