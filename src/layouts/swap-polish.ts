// Pending/focus polish for the D41 persistent shell (S4, #150): progressive
// enhancement for ClientRouter's client-side navigations, imported by Base's
// bundled body script beside scroll-memory. The runtime adds accessible pending
// semantics plus a pixel-neutral visible pending indicator.
//
// - Pending state: the router keeps the old screen visible while it fetches
//   and buffers the next HTML (`res.text()`), so a slow navigation is
//   invisible to assistive tech. `astro:before-preparation` sets
//   `aria-busy="true"` on `<main id="main">` and `astro:page-load` clears it;
//   a defensive `astro:after-swap` clear covers the swap fallback path. A
//   superseding navigation (the router aborts the previous one and fires
//   before-preparation again) first clears the old control, then marks the new
//   one. A token keeps stale abort/loader callbacks from clearing newer state.
// - Focus landing: Astro's swap leaves focus on `body` when the activated
//   control was not in a persisted node (the dock/top bar), so keyboard and
//   screen-reader users would land nowhere after the swap. After each swap,
//   when no element holds focus, we move focus to the new `#main`
//   (`tabindex="-1"` in Base, `focus({ preventScroll: true })`, outline
//   suppressed in global.css); a control inside persisted chrome keeps its
//   focus untouched because it survives the swap.
//
// Window-guarded like the dock/topbar runtimes (`__chatmoDockRuntime`): the
// document listeners are registered once and survive swaps (the bundled
// module script never re-runs), and every handler is idempotent. No
// JavaScript: server markup is unchanged and `#main` never becomes busy.

/** The swap/focus/pending target: Base's content container. */
export const MAIN_SELECTOR = '#main';

/** Window key for the once-guard, matching the dock/topbar runtime pattern. */
export const SWAP_POLISH_GLOBAL = '__chatmoSwapPolishRuntime';

export interface SwapPolishRuntime {
  globalsBound: boolean;
}

export interface PendingControl {
  el: HTMLElement;
  addedAriaDisabled: boolean;
}

type BeforePreparationEvent = Event & {
  sourceElement?: Element | null;
  loader?: (() => void | Promise<void>) | null;
  signal?: AbortSignal;
};

type SwapPolishWindow = Window & {
  __chatmoSwapPolishRuntime?: SwapPolishRuntime;
};

/**
 * True when no element holds focus after a swap: `activeElement` falls back
 * to `body` (or the root) exactly when the focused element did not survive
 * the swap, i.e. it was not inside a persisted node.
 */
export function needsFocusLanding(
  active: Element | null,
  body: Element | null,
  root: Element | null,
): boolean {
  return !active || active === body || active === root;
}

/** Mark an activated control pending without changing native button state. */
export function markPendingControl(el: HTMLElement): PendingControl {
  const addedAriaDisabled = !el.hasAttribute('aria-disabled');
  el.setAttribute('data-nav-pending', 'true');
  if (addedAriaDisabled) el.setAttribute('aria-disabled', 'true');
  return { el, addedAriaDisabled };
}

/** Clear only attributes owned by the pending runtime, even after DOM removal. */
export function clearPendingControl(pending: PendingControl | null): void {
  if (!pending) return;
  pending.el.removeAttribute('data-nav-pending');
  if (pending.addedAriaDisabled) pending.el.removeAttribute('aria-disabled');
}

/** A click or submit from inside a pending control must not initiate work again. */
export function shouldBlockPendingInteraction(event: Event): boolean {
  return event.target instanceof Element && event.target.closest('[data-nav-pending="true"]') !== null;
}

export function startSwapPolish(doc: Document = document): void {
  const win = doc.defaultView;
  if (!win) return;
  const runtime = ((win as SwapPolishWindow)[SWAP_POLISH_GLOBAL] ??= {
    globalsBound: false,
  });
  if (runtime.globalsBound) return;
  runtime.globalsBound = true;

  function main(): HTMLElement | null {
    return doc.querySelector<HTMLElement>(MAIN_SELECTOR);
  }

  let navToken = 0;
  let pendingControl: PendingControl | null = null;

  function clearControl(): void {
    clearPendingControl(pendingControl);
    pendingControl = null;
  }

  function clearIfToken(token: number): void {
    if (token !== navToken) return;
    clearPending();
  }

  function clearPending(): void {
    main()?.removeAttribute('aria-busy');
    clearControl();
  }

  doc.addEventListener('astro:before-preparation', (event: Event) => {
    const token = ++navToken;
    clearControl();
    main()?.setAttribute('aria-busy', 'true');

    const e = event as BeforePreparationEvent;
    if (e.sourceElement instanceof HTMLElement) {
      pendingControl = markPendingControl(e.sourceElement);
    }

    e.signal?.addEventListener('abort', () => clearIfToken(token), { once: true });

    if (e.loader) {
      const orig = e.loader;
      e.loader = async () => {
        try {
          await orig();
        } finally {
          if (e.defaultPrevented || e.signal?.aborted) clearIfToken(token);
        }
      };
    }

    queueMicrotask(() => {
      if (e.defaultPrevented || e.signal?.aborted) clearIfToken(token);
    });
  });

  const blockPendingInteraction = (event: Event): void => {
    if (!shouldBlockPendingInteraction(event)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  doc.addEventListener('click', blockPendingInteraction, true);
  doc.addEventListener('submit', blockPendingInteraction, true);

  // The swapped-in #main is a fresh node without the attribute; clearing
  // again on after-swap and page-load guarantees a pending state can never
  // ride into or stick on the new screen (also covering aborted/fallback
  // paths where no swap happened but a later swap lands).
  doc.addEventListener('astro:after-swap', clearPending);
  doc.addEventListener('astro:page-load', clearPending);

  doc.addEventListener('astro:after-swap', () => {
    const target = main();
    if (!target) return;
    if (!needsFocusLanding(doc.activeElement, doc.body, doc.documentElement)) {
      return;
    }
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  });
}
