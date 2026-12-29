import { describe, expect, it } from 'vitest';
import {
  clampOffset,
  HORIZONTAL_SELECTORS,
  parseScrollEntry,
  scrollKey,
  SCROLL_SELECTORS,
  SCROLL_SKIP_ATTR,
  serializeScrollEntry,
  skipsScrollRestore,
  type ScrollEntry,
} from './scroll-memory';

describe('scroll-memory keys (#138, S0)', () => {
  it('keys entries by pathname + search so per-URL state stays separate', () => {
    expect(scrollKey('/messages', '')).toBe('chatmo-scroll:/messages');
    expect(scrollKey('/messages', '?tab=1')).toBe('chatmo-scroll:/messages?tab=1');
    expect(scrollKey('/messages/xx:yy', '')).toBe('chatmo-scroll:/messages/xx:yy');
    expect(scrollKey('/messages', '?a=1')).not.toBe(scrollKey('/messages', '?a=2'));
  });

  it('covers the documented shell scrollers, horizontal ones marked', () => {
    expect(SCROLL_SELECTORS).toContain('.messages-page');
    expect(SCROLL_SELECTORS).toContain('.messages-hub__rail');
    expect(SCROLL_SELECTORS).toContain('.thread-scroll');
    expect(SCROLL_SELECTORS).toContain('.rail-body');
    expect(SCROLL_SELECTORS).toContain('.stories-empty-wrap');
    expect(SCROLL_SELECTORS).toContain('.composer-scroll');
    expect(SCROLL_SELECTORS).toContain('.chat-scroll');
    expect(SCROLL_SELECTORS).toContain('.page');
    expect(SCROLL_SELECTORS).toContain('.rail-track');
    expect(HORIZONTAL_SELECTORS).toEqual(new Set(['.rail-track']));
    // The expanded carousel's position is URL-encoded (D18 hash anchors), so
    // restoring scrollLeft there desyncs the selected slide from the hash.
    expect(SCROLL_SELECTORS).not.toContain('.expanded-track');
  });
});

describe('scroll-memory serialization round-trip', () => {
  it('round-trips a valid entry', () => {
    const entry: ScrollEntry = {
      '.thread-scroll': { top: 240, left: 0 },
      '.rail-track': { top: 0, left: 306 },
    };
    expect(parseScrollEntry(serializeScrollEntry(entry))).toEqual(entry);
  });

  it('serializes an empty entry to JSON that parses back empty', () => {
    expect(parseScrollEntry(serializeScrollEntry({}))).toEqual({});
  });
});

describe('scroll-memory parsing rejects malformed storage', () => {
  it('treats missing, empty and non-JSON values as no entry', () => {
    expect(parseScrollEntry(null)).toEqual({});
    expect(parseScrollEntry(undefined)).toEqual({});
    expect(parseScrollEntry('')).toEqual({});
    expect(parseScrollEntry('not json {')).toEqual({});
    expect(parseScrollEntry('{}x')).toEqual({});
  });

  it('treats non-object JSON as no entry', () => {
    expect(parseScrollEntry('[]')).toEqual({});
    expect(parseScrollEntry('3')).toEqual({});
    expect(parseScrollEntry('"x"')).toEqual({});
    expect(parseScrollEntry('null')).toEqual({});
  });

  it('drops unknown selectors so old keys cannot inject scroll targets', () => {
    expect(
      parseScrollEntry(
        JSON.stringify({
          '.thread-scroll': { top: 10, left: 0 },
          '.evil-selector': { top: 999, left: 0 },
        }),
      ),
    ).toEqual({ '.thread-scroll': { top: 10, left: 0 } });
  });

  it('drops offsets that are not finite non-negative numbers', () => {
    expect(
      parseScrollEntry(
        JSON.stringify({
          '.page': { top: -5, left: 0 },
        }),
      ),
    ).toEqual({});
    expect(
      parseScrollEntry(
        JSON.stringify({
          '.page': { top: '12', left: 0 },
        }),
      ),
    ).toEqual({});
    expect(
      parseScrollEntry(
        JSON.stringify({
          '.page': { top: Number.POSITIVE_INFINITY, left: 0 },
        }),
      ),
    ).toEqual({});
    expect(parseScrollEntry(JSON.stringify({ '.page': { top: 12 } }))).toEqual({});
    expect(parseScrollEntry(JSON.stringify({ '.page': 12 }))).toEqual({});
    expect(parseScrollEntry(JSON.stringify({ '.page': null }))).toEqual({});
  });

  it('keeps zero offsets (user scrolled back to the top)', () => {
    expect(parseScrollEntry(JSON.stringify({ '.page': { top: 0, left: 0 } }))).toEqual({
      '.page': { top: 0, left: 0 },
    });
  });
});

describe('scroll-memory clamping', () => {
  it('clamps into [0, max] when content shrinks between visits', () => {
    expect(clampOffset(120, 300)).toBe(120);
    expect(clampOffset(5000, 300)).toBe(300);
    expect(clampOffset(-20, 300)).toBe(0);
    expect(clampOffset(120, 0)).toBe(0);
    expect(clampOffset(0, 0)).toBe(0);
  });

  it('D43 skips restoring a scroller opted out by the compose handoff', () => {
    expect(SCROLL_SKIP_ATTR).toBe('data-scroll-skip');
    expect(skipsScrollRestore({ hasAttribute: (name) => name === 'data-scroll-skip' })).toBe(
      true,
    );
    expect(skipsScrollRestore({ hasAttribute: () => false })).toBe(false);
  });
});
