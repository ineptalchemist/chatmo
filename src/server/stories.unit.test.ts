import { afterEach, describe, expect, it, vi } from 'vitest';
import { filterActiveStories } from './feed';
import type { StoryItem } from './space-view';

const image = {
  cid: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
  mimeType: 'image/png',
  size: 74,
};

function story(rkey: string, expiresAt: string): StoryItem {
  return {
    repo: 'did:plc:ewvi7nxzyoun6zhxrhs64oiz',
    rkey,
    image: { ...image },
    expiresAt,
    createdAt: '2026-12-17T00:00:00.000Z',
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('story expiry filter', () => {
  it('keeps only stories expiring strictly after now', () => {
    const now = '2026-12-17T12:00:00.000Z';
    const stories = [
      story('expired', '2026-12-17T11:59:59.999Z'),
      story('exactly-now', '2026-12-17T12:00:00.000Z'),
      story('expires-in-a-second', '2026-12-17T12:00:01.000Z'),
      story('later', '2026-12-18T12:00:00.000Z'),
    ];

    expect(filterActiveStories(stories, now).map((s) => s.rkey)).toEqual([
      'expires-in-a-second',
      'later',
    ]);
  });

  it('returns an empty list when every story has expired', () => {
    const stories = [
      story('a', '2026-12-16T00:00:00.000Z'),
      story('b', '2026-12-17T00:00:00.000Z'),
    ];
    expect(filterActiveStories(stories, '2026-12-17T12:00:00.000Z')).toEqual([]);
  });

  it('preserves input order and does not mutate the input array', () => {
    const now = '2026-12-17T12:00:00.000Z';
    const stories = [
      story('b', '2026-12-17T18:00:00.000Z'),
      story('expired', '2026-12-17T01:00:00.000Z'),
      story('a', '2026-12-17T13:00:00.000Z'),
    ];

    expect(filterActiveStories(stories, now).map((s) => s.rkey)).toEqual(['b', 'a']);
    expect(stories.map((s) => s.rkey)).toEqual(['b', 'expired', 'a']);
  });

  it('uses the current time when no now is passed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));

    const stories = [
      story('past', '2026-12-17T11:00:00.000Z'),
      story('future', '2026-12-17T13:00:00.000Z'),
    ];
    expect(filterActiveStories(stories).map((s) => s.rkey)).toEqual(['future']);
  });
});
