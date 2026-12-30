// Shared native smooth-scroll helpers: reduced-motion-aware programmatic
// inner-scroll moves built on the browser's own ScrollToOptions. Deliberately
// no global CSS `scroll-behavior: smooth` — scroll restoration, keyboard
// reveal, chat pinning and carousel drags must stay instant.
// Tests: smooth-scroll.unit.test.ts.

export type ScrollBehaviorChoice = 'auto' | 'smooth';

export interface ScrollTarget {
  top?: number;
  left?: number;
}

export interface ScrollToOptionsLike {
  /** Force an instant jump regardless of motion preference. */
  instant?: boolean;
  /** Optional explicit reduced-motion signal (e.g. a MediaQueryList). */
  reduced?: boolean;
  /** Document used for the reduced-motion check; defaults to `document`. */
  doc?: Document;
}

type Scrollable = Pick<HTMLElement, 'scrollTo' | 'scrollLeft' | 'scrollTop'>;

export function prefersReducedMotion(doc?: Document): boolean {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!targetDoc) return false;
  if (targetDoc.documentElement?.dataset?.reducedMotion === 'true') return true;
  return Boolean(
    targetDoc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
}

export function scrollBehaviorFor(
  options: Pick<ScrollToOptionsLike, 'instant' | 'reduced' | 'doc'> = {},
): ScrollBehaviorChoice {
  if (options.instant) return 'auto';
  const reduced = options.reduced ?? prefersReducedMotion(options.doc);
  return reduced ? 'auto' : 'smooth';
}

export function scrollToOffset(
  el: Scrollable,
  target: ScrollTarget,
  options: ScrollToOptionsLike = {},
): void {
  const behavior = scrollBehaviorFor(options);
  const left = target.left ?? el.scrollLeft;
  const top = target.top ?? el.scrollTop;
  if (typeof el.scrollTo === 'function') {
    el.scrollTo({ left, top, behavior });
  } else {
    el.scrollLeft = left;
    el.scrollTop = top;
  }
}
