import { describe, expect, it, vi } from 'vitest';
import {
  prefersReducedMotion,
  scrollBehaviorFor,
  scrollToOffset,
} from './smooth-scroll';

function fakeDoc({
  dataReduced = false,
  mediaReduced = false,
}: {
  dataReduced?: boolean;
  mediaReduced?: boolean;
} = {}): Document {
  return {
    documentElement: { dataset: { reducedMotion: dataReduced ? 'true' : 'false' } },
    defaultView: {
      matchMedia: () => ({ matches: mediaReduced }),
    },
  } as unknown as Document;
}

function fakeScroller(initial: { scrollLeft?: number; scrollTop?: number } = {}) {
  const scrollTo = vi.fn();
  return {
    scrollLeft: initial.scrollLeft ?? 0,
    scrollTop: initial.scrollTop ?? 0,
    scrollTo,
  };
}

describe('shared native smooth-scroll helpers', () => {
  it('honors both the app reduced-motion attribute and prefers-reduced-motion', () => {
    expect(prefersReducedMotion(fakeDoc({ dataReduced: true }))).toBe(true);
    expect(prefersReducedMotion(fakeDoc({ mediaReduced: true }))).toBe(true);
    expect(prefersReducedMotion(fakeDoc())).toBe(false);
  });

  it('selects smooth only when motion is allowed and not forced instant', () => {
    expect(scrollBehaviorFor({ doc: fakeDoc() })).toBe('smooth');
    expect(scrollBehaviorFor({ doc: fakeDoc({ dataReduced: true }) })).toBe('auto');
    expect(scrollBehaviorFor({ doc: fakeDoc({ mediaReduced: true }) })).toBe('auto');
    expect(scrollBehaviorFor({ doc: fakeDoc(), reduced: true })).toBe('auto');
    expect(scrollBehaviorFor({ doc: fakeDoc(), instant: true })).toBe('auto');
  });

  it('calls native scrollTo with both axes and preserves unspecified offsets', () => {
    const el = fakeScroller({ scrollLeft: 12, scrollTop: 40 });
    scrollToOffset(el, { left: 120 }, { doc: fakeDoc() });
    expect(el.scrollTo).toHaveBeenCalledWith({
      left: 120,
      top: 40,
      behavior: 'smooth',
    });

    scrollToOffset(el, { top: 0 }, { instant: true });
    expect(el.scrollTo).toHaveBeenLastCalledWith({
      left: 12,
      top: 0,
      behavior: 'auto',
    });
  });

  it('falls back to direct offset writes when scrollTo is unavailable', () => {
    const el = { scrollLeft: 0, scrollTop: 0 } as unknown as Parameters<
      typeof scrollToOffset
    >[0];
    scrollToOffset(el, { left: 25, top: 80 }, { reduced: true });
    expect(el.scrollLeft).toBe(25);
    expect(el.scrollTop).toBe(80);
  });
});
