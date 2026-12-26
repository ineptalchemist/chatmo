// Pending/focus polish for the D41 persistent shell (S4, #150): progressive
// enhancement for ClientRouter's client-side navigations, imported by Base's
// bundled body script beside scroll-memory. Both jobs are aria/focus
// semantics only — no visual change.
//
// - Pending state: the router keeps the old screen visible while it fetches
//   and buffers the next HTML (`res.text()`), so a slow navigation is
//   invisible to assistive tech. `astro:before-preparation` sets
//   `aria-busy="true"` on `<main id="main">` and `astro:page-load` clears it;
//   a defensive `astro:after-swap` clear covers the swap fallback path. A
//   superseding navigation (the router aborts the previous one and fires
//   before-preparation again) just re-sets it on the still-mounted `#main`,
//   and a failed/prevented fetch falls back to a full browser navigation,
//   which replaces the document — and the attribute — entirely, so the
//   pending state never sticks.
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

  doc.addEventListener('astro:before-preparation', () => {
    main()?.setAttribute('aria-busy', 'true');
  });

  function clearPending(): void {
    main()?.removeAttribute('aria-busy');
  }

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
