import { describe, expect, it } from 'vitest';
import type { StoryItem } from '../src/data/stories';
import {
  STORIES_RAIL_COPY,
  buildStoriesRailState,
  flattenRailStories,
  loadingRailState,
  railErrorState,
  railRefreshFailed,
  railRefreshing,
  sortStoryItems,
} from '../src/views/stories-rail';

const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const HOUR = 60 * 60 * 1000;

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';

function at(offsetMs: number): string {
  return new Date(NOW_MS + offsetMs).toISOString();
}

function story(overrides: Partial<StoryItem> & Pick<StoryItem, 'repo' | 'rkey'>): StoryItem {
  const base: StoryItem = {
    repo: overrides.repo,
    rkey: overrides.rkey,
    image: { cid: `cid-${overrides.rkey}`, mimeType: 'image/jpeg', size: 123 },
    createdAt: at(-HOUR),
    expiresAt: at(3 * HOUR),
    uri: `at:space/${overrides.repo}/space.chatmo.community/self/${overrides.repo}/space.chatmo.story/${overrides.rkey}`,
  };
  return { ...base, ...overrides };
}

describe('stories rail view model', () => {
  it('loading and error states carry fixed copy and explicit generatedAt', () => {
    const loading = loadingRailState(NOW);
    expect(loading.status).toBe('loading');
    expect(loading.cards).toEqual([]);
    expect(loading.refreshing).toBe(false);
    expect(loading.generatedAt).toBe(NOW_MS);

    const error = railErrorState(NOW);
    expect(error.status).toBe('error');
    expect(error.error).toEqual({
      title: STORIES_RAIL_COPY.errorTitle,
      message: STORIES_RAIL_COPY.errorBody,
    });
    expect(railRefreshing(loading, true).refreshing).toBe(true);
  });

  it('groups active stories into one card per author: own first, then mutuals newest first', () => {
    const feed = {
      own: [
        story({ repo: ALICE, rkey: 'a-old', createdAt: at(-3 * HOUR), expiresAt: at(2 * HOUR) }),
        story({
          repo: ALICE,
          rkey: 'a-new',
          createdAt: at(-HOUR),
          expiresAt: at(3 * HOUR),
          text: '  my newest  ',
          author: { displayName: 'Alice', handle: 'alice.bsky.social' },
        }),
      ],
      mutuals: [
        story({
          repo: BOB,
          rkey: 'b-1',
          createdAt: at(-4 * HOUR),
          expiresAt: at(2 * HOUR),
          author: { displayName: 'Bob', handle: 'bob.bsky.social' },
        }),
        story({
          repo: CAROL,
          rkey: 'c-1',
          createdAt: at(-2 * HOUR),
          expiresAt: at(1 * HOUR),
          author: { handle: 'carol.bsky.social' },
        }),
        story({
          repo: BOB,
          rkey: 'b-expired',
          createdAt: at(-30 * HOUR),
          expiresAt: at(-1),
        }),
      ],
    };

    const state = buildStoriesRailState(feed, { now: NOW, viewerDid: ALICE });
    expect(state.status).toBe('ready');
    expect(state.activeMutualCount).toBe(2);
    expect(state.cards.map((card) => card.repo)).toEqual([ALICE, CAROL, BOB]);

    const ownCard = state.cards[0]!;
    expect(ownCard.own).toBe(true);
    expect(ownCard.label).toBe('your story');
    expect(ownCard.rkey).toBe('a-new');
    expect(ownCard.stories.map((item) => item.rkey)).toEqual(['a-new', 'a-old']);
    expect(ownCard.caption).toBe('my newest');
    expect(ownCard.author.name).toBe('Alice');
    expect(ownCard.author.secondary).toBe('@alice.bsky.social');
    expect(ownCard.timeLeft).toEqual({ label: '3h', urgent: false, expired: false });
    expect(ownCard.createdAt).toBe(at(-HOUR));
    expect(ownCard.expiresAt).toBe(at(3 * HOUR));
    expect(ownCard.photo.cid).toBe('cid-a-new');

    const carolCard = state.cards[1]!;
    expect(carolCard.own).toBe(false);
    expect(carolCard.label).toBe('@carol.bsky.social');
    expect(carolCard.author.secondary).toBeUndefined();
    expect(carolCard.timeLeft).toEqual({ label: '1h', urgent: false, expired: false });

    const bobCard = state.cards.at(-1)!;
    expect(bobCard.label).toBe('Bob');
    expect(bobCard.timeLeft).toEqual({ label: '2h', urgent: false, expired: false });
    expect(bobCard.stories.map((item) => item.rkey)).toEqual(['b-1']);
  });

  it('filters expired and invalid stories and labels <1h urgent', () => {
    const state = buildStoriesRailState(
      {
        own: [],
        mutuals: [
          story({ repo: BOB, rkey: 'soon', expiresAt: at(HOUR - 1), author: { displayName: 'Bob' } }),
          story({ repo: CAROL, rkey: 'gone', expiresAt: NOW }),
          story({ repo: CAROL, rkey: 'invalid', expiresAt: 'not-a-date' }),
        ],
      },
      { now: NOW, viewerDid: ALICE },
    );
    expect(state.status).toBe('ready');
    expect(state.cards).toHaveLength(1);
    expect(state.cards[0]!.own).toBe(false);
    expect(state.cards[0]!.timeLeft).toEqual({ label: '<1h', urgent: true, expired: false });
    expect(state.activeMutualCount).toBe(1);
  });

  it('falls back to a shortened DID tail when the author has no profile', () => {
    const state = buildStoriesRailState(
      {
        own: [],
        mutuals: [
          story({ repo: 'did:plc:1234567890abcdef1', rkey: 'x', author: undefined }),
        ],
      },
      { now: NOW, viewerDid: ALICE },
    );
    const card = state.cards[0]!;
    expect(card.author.name).toBe('1234567890ab…def1');
    expect(card.author.secondary).toBeUndefined();
    expect(card.author.initial).toBe('1');
    expect(card.label).toBe('1234567890ab…def1');
  });

  it('excludes the viewer repo from mutual cards and the mutual count', () => {
    const state = buildStoriesRailState(
      {
        own: [],
        mutuals: [story({ repo: ALICE, rkey: 'dup', createdAt: at(-HOUR) })],
      },
      { now: NOW, viewerDid: ALICE },
    );
    expect(state.status).toBe('empty');
    expect(state.cards).toEqual([]);
    expect(state.activeMutualCount).toBe(0);
  });

  it('empty state when nobody is active; error state when the feed has only errors', () => {
    const empty = buildStoriesRailState(
      { own: [], mutuals: [], errors: [] },
      { now: NOW, viewerDid: ALICE },
    );
    expect(empty.status).toBe('empty');

    const failed = buildStoriesRailState(
      { own: [], mutuals: [], errors: [{ repo: ALICE, message: 'boom https://secret' }] },
      { now: NOW, viewerDid: ALICE },
    );
    expect(failed.status).toBe('error');
    expect(failed.error?.title).toBe(STORIES_RAIL_COPY.errorTitle);
    expect(JSON.stringify(failed)).not.toContain('secret');
  });

  it('keeps cards and sets a fixed partial alert when some repos failed', () => {
    const state = buildStoriesRailState(
      {
        own: [],
        mutuals: [story({ repo: BOB, rkey: 'b', author: { displayName: 'Bob' } })],
        errors: [{ repo: CAROL, message: 'raw error detail' }],
      },
      { now: NOW, viewerDid: ALICE },
    );
    expect(state.status).toBe('ready');
    expect(state.alerts).toEqual([STORIES_RAIL_COPY.partialError]);
    expect(JSON.stringify(state)).not.toContain('raw error detail');
  });

  it('refresh failure keeps ready cards with an alert, otherwise returns the retry error state', () => {
    const ready = buildStoriesRailState(
      { own: [], mutuals: [story({ repo: BOB, rkey: 'b' })] },
      { now: NOW, viewerDid: ALICE },
    );
    const refreshed = railRefreshFailed(railRefreshing(ready, true));
    expect(refreshed.status).toBe('ready');
    expect(refreshed.refreshing).toBe(false);
    expect(refreshed.cards).toHaveLength(1);
    expect(refreshed.alerts).toEqual([STORIES_RAIL_COPY.refreshError]);
    expect(railRefreshFailed(ready).alerts).toEqual([STORIES_RAIL_COPY.refreshError]);

    const errorRefresh = railRefreshFailed(railErrorState(NOW));
    expect(errorRefresh.status).toBe('error');
    const emptyRefresh = railRefreshFailed(
      buildStoriesRailState({ own: [], mutuals: [] }, { now: NOW, viewerDid: ALICE }),
    );
    expect(emptyRefresh.status).toBe('error');
  });

  it('flattens cards to story slides in rail order and sorts deterministically', () => {
    const items = [
      story({ repo: BOB, rkey: 'b2', createdAt: at(-HOUR) }),
      story({ repo: BOB, rkey: 'b1', createdAt: at(-HOUR) }),
      story({ repo: ALICE, rkey: 'a', createdAt: at(-2 * HOUR) }),
    ];
    expect(sortStoryItems(items).map((item) => item.rkey)).toEqual(['b1', 'b2', 'a']);
    const state = buildStoriesRailState(
      { own: [items[2]!], mutuals: [items[0]!, items[1]!] },
      { now: NOW, viewerDid: ALICE },
    );
    expect(flattenRailStories(state.cards).map((slide) => `${slide.own}:${slide.story.rkey}`)).toEqual([
      'true:a',
      'false:b1',
      'false:b2',
    ]);
  });
});
