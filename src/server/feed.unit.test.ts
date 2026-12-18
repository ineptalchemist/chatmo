import { describe, expect, it } from 'vitest';
import { filterActiveStories, sortFeed } from './feed';
import type { FeedItem } from './space-view';

function item(repo: string, rkey: string, createdAt: string): FeedItem {
  return { kind: 'post', repo, rkey, text: `${repo}:${rkey}`, createdAt };
}

describe('feed merge/sort', () => {
  it('merges items from several repos newest first', () => {
    const merged = sortFeed([
      item('did:plc:a', '1', '2026-12-17T10:00:00.000Z'),
      item('did:plc:b', '1', '2026-12-17T12:30:00.000Z'),
      item('did:plc:a', '2', '2026-12-17T11:15:00.000Z'),
      item('did:plc:b', '2', '2026-12-17T09:45:00.000Z'),
    ]);

    expect(merged.map((i) => `${i.repo}/${i.rkey}`)).toEqual([
      'did:plc:b/1',
      'did:plc:a/2',
      'did:plc:a/1',
      'did:plc:b/2',
    ]);
  });

  it('sorts descending by createdAt before slicing to the limit', () => {
    const items = [
      item('did:plc:a', 'old', '2026-12-17T08:00:00.000Z'),
      item('did:plc:a', 'newest', '2026-12-17T13:00:00.000Z'),
      item('did:plc:a', 'middle', '2026-12-17T10:00:00.000Z'),
      item('did:plc:a', 'newer', '2026-12-17T11:00:00.000Z'),
    ];

    expect(sortFeed(items, 2).map((i) => i.rkey)).toEqual(['newest', 'newer']);
    expect(sortFeed(items, 1).map((i) => i.rkey)).toEqual(['newest']);
  });

  it('keeps all items when limit exceeds the count and handles empty input', () => {
    const items = [
      item('did:plc:a', '1', '2026-12-17T10:00:00.000Z'),
      item('did:plc:b', '1', '2026-12-17T09:00:00.000Z'),
    ];
    expect(sortFeed(items, 50).map((i) => i.rkey)).toEqual(['1', '1']);
    expect(sortFeed(items, 50)[0]?.repo).toBe('did:plc:a');
    expect(sortFeed([], 10)).toEqual([]);
  });

  it('does not mutate the input array', () => {
    const items = [
      item('did:plc:a', '1', '2026-12-17T10:00:00.000Z'),
      item('did:plc:b', '1', '2026-12-17T11:00:00.000Z'),
    ];
    const before = items.map((i) => i.rkey + i.repo);
    sortFeed(items, 1);
    expect(items.map((i) => i.rkey + i.repo)).toEqual(before);
    expect(items[0]?.repo).toBe('did:plc:a');
  });
});

describe('datetime offsets', () => {
  it('sorts by instant, not lexicographically, when offsets differ', () => {
    const merged = sortFeed([
      item('did:plc:a', 'early', '2026-12-17T12:30:00+02:00'), // 10:30Z
      item('did:plc:b', 'late', '2026-12-17T10:45:00Z'), // 10:45Z
    ]);
    expect(merged.map((i) => i.rkey)).toEqual(['late', 'early']);
  });

  it('filters expiry by instant when expiresAt has an offset', () => {
    const now = '2026-12-17T12:00:00.000Z';
    const stories = [
      { expiresAt: '2026-12-17T13:30:00+02:00' }, // 11:30Z, expired
      { expiresAt: '2026-12-17T14:30:00+02:00' }, // 12:30Z, active
    ];
    expect(filterActiveStories(stories, now).map((s) => s.expiresAt)).toEqual([
      '2026-12-17T14:30:00+02:00',
    ]);
  });
});
