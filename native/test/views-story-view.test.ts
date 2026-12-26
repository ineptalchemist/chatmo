import { describe, expect, it } from 'vitest';
import type { StoryItem } from '../src/data/stories';
import { storyRecordUri } from '../src/data/stories';
import {
  STORY_VIEW_COPY,
  refreshStoryViewTime,
  selectStoryView,
  withStoryComments,
  withStoryPhoto,
  type StoryPhotoState,
} from '../src/views/story-view';
import {
  buildStoriesRailState,
  loadingRailState,
  type StoriesRailState,
} from '../src/views/stories-rail';

const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const HOUR = 60 * 60 * 1000;
const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';

function at(offsetMs: number): string {
  return new Date(NOW_MS + offsetMs).toISOString();
}

const bobStory: StoryItem = {
  repo: BOB,
  rkey: 'b1',
  uri: storyRecordUri(BOB, 'b1'),
  cid: 'cid-b1',
  text: 'sunset',
  image: { cid: 'img-b1', mimeType: 'image/jpeg', size: 42 },
  createdAt: at(-HOUR),
  expiresAt: at(3 * HOUR),
  author: { displayName: 'Bob', handle: 'bob.bsky.social' },
};

const bobSecond: StoryItem = {
  ...bobStory,
  rkey: 'b2',
  uri: storyRecordUri(BOB, 'b2'),
  cid: 'cid-b2',
  text: 'second',
  image: { cid: 'img-b2', mimeType: 'image/png', size: 43 },
  createdAt: at(-30 * 60 * 1000),
};

const aliceStory: StoryItem = {
  repo: ALICE,
  rkey: 'a1',
  cid: 'cid-a1',
  image: { cid: 'img-a1', mimeType: 'image/jpeg', size: 44 },
  createdAt: at(-2 * HOUR),
  expiresAt: at(2 * HOUR),
  author: { displayName: 'Alice', handle: 'alice.bsky.social' },
};

function railWith(own: StoryItem[], mutuals: StoryItem[]): StoriesRailState {
  return buildStoriesRailState({ own, mutuals }, { now: NOW, viewerDid: ALICE });
}

describe('expanded story view model', () => {
  it('returns loading while the rail is loading', () => {
    expect(selectStoryView(loadingRailState(NOW), null, { now: NOW })).toEqual({ status: 'loading' });
  });

  it('selects the target story, its author, photo state, time-left and comments affordance', () => {
    const rail = railWith([], [bobStory, bobSecond]);
    const view = selectStoryView(
      rail,
      { repo: BOB, rkey: 'b2' },
      { now: NOW, commentsOpen: false, commentCount: 0 },
    );
    expect(view.status).toBe('ready');
    if (view.status !== 'ready') return;
    expect(view.story.key).toBe(`${BOB}/b2`);
    expect(view.story.uri).toBe(storyRecordUri(BOB, 'b2'));
    expect(view.story.cid).toBe('cid-b2');
    expect(view.story.photo).toEqual({ cid: 'img-b2', mimeType: 'image/png', size: 43 });
    expect(view.story.caption).toBe('second');
    expect(view.own).toBe(false);
    expect(view.story.label).toBe('Bob');
    expect(view.author.secondary).toBe('@bob.bsky.social');
    expect(view.photo).toEqual({ status: 'loading' });
    expect(view.timeLeft).toEqual({ label: '3h', urgent: false, expired: false });
    expect(view.commentsOpen).toBe(false);
    expect(view.commentCount).toBe(0);
    expect(view.commentsAffordance).toEqual({
      label: 'start the chat',
      ariaLabel: 'Open story chat',
      open: false,
    });
  });

  it('defaults target null to the first slide, and labels own stories your story', () => {
    const rail = railWith([aliceStory], [bobStory]);
    const view = selectStoryView(rail, null, { now: NOW, commentCount: 2, commentsOpen: false });
    expect(view.status).toBe('ready');
    if (view.status !== 'ready') return;
    expect(view.story.repo).toBe(ALICE);
    expect(view.own).toBe(true);
    expect(view.story.label).toBe('your story');
    expect(view.commentsAffordance).toEqual({
      label: '2 messages',
      ariaLabel: 'Open story chat (2 messages)',
      open: false,
    });
    const fallbackUri = selectStoryView(rail, { repo: ALICE, rkey: 'a1' }, { now: NOW });
    expect(fallbackUri.status).toBe('ready');
  });

  it('computes the URI when the feed item has none and keeps a missing caption absent', () => {
    const noUri: StoryItem = { ...bobStory, uri: undefined, text: undefined };
    const rail = railWith([], [noUri]);
    const view = selectStoryView(rail, { repo: BOB, rkey: 'b1' }, { now: NOW });
    expect(view.status).toBe('ready');
    if (view.status !== 'ready') return;
    expect(view.story.uri).toBe(storyRecordUri(BOB, 'b1'));
    expect(view.story.caption).toBeUndefined();
  });

  it('returns the expired state for a missing or expired target and after time passes', () => {
    const rail = railWith([], [bobStory]);
    const missing = selectStoryView(rail, { repo: BOB, rkey: 'gone' }, { now: NOW });
    expect(missing).toEqual({
      status: 'expired',
      title: STORY_VIEW_COPY.expiredTitle,
      body: STORY_VIEW_COPY.expiredBody,
    });

    const fresh = selectStoryView(rail, { repo: BOB, rkey: 'b1' }, { now: NOW });
    expect(fresh.status).toBe('ready');
    const expired = refreshStoryViewTime(fresh, at(3 * HOUR));
    expect(expired.status).toBe('expired');

    const pastNow = selectStoryView(rail, { repo: BOB, rkey: 'b1' }, { now: at(4 * HOUR) });
    expect(pastNow.status).toBe('expired');
  });

  it('returns empty when there is nothing active and no target', () => {
    const rail = railWith([], []);
    expect(selectStoryView(rail, null, { now: NOW })).toEqual({
      status: 'empty',
      title: STORY_VIEW_COPY.emptyTitle,
      body: STORY_VIEW_COPY.emptyBody,
    });
  });

  it('transitions photo loading -> ready -> error without changing the story', () => {
    const rail = railWith([], [bobStory]);
    const ready = selectStoryView(rail, { repo: BOB, rkey: 'b1' }, { now: NOW });
    const withPhoto = withStoryPhoto(ready, { status: 'ready', url: 'blob:one' });
    expect(withPhoto.status).toBe('ready');
    if (withPhoto.status !== 'ready') return;
    expect(withPhoto.photo).toEqual({ status: 'ready', url: 'blob:one' });
    const error: StoryPhotoState = { status: 'error', message: 'photo unavailable' };
    const failed = withStoryPhoto(withPhoto, error);
    expect(failed.status === 'ready' && failed.photo).toEqual(error);
    const loading = withStoryPhoto(failed, { status: 'loading' });
    expect(loading.status === 'ready' && loading.photo).toEqual({ status: 'loading' });
    expect(withStoryPhoto({ status: 'expired', title: 't', body: 'b' }, error)).toEqual({
      status: 'expired',
      title: 't',
      body: 'b',
    });
  });

  it('updates comments affordance with open/count and refreshes the time label', () => {
    const rail = railWith([], [bobStory]);
    const ready = selectStoryView(rail, { repo: BOB, rkey: 'b1' }, { now: NOW });
    const opened = withStoryComments(ready, { open: true, count: 1 });
    expect(opened.status).toBe('ready');
    if (opened.status !== 'ready') return;
    expect(opened.commentsOpen).toBe(true);
    expect(opened.commentsAffordance).toEqual({
      label: '1 message',
      ariaLabel: 'Open story chat (1 message)',
      open: true,
    });
    const closed = withStoryComments(opened, { open: false });
    expect(closed.status === 'ready' && closed.commentCount).toBe(1);
    const later = refreshStoryViewTime(opened, at(2 * HOUR + 30 * 60 * 1000));
    expect(later.status).toBe('ready');
    if (later.status === 'ready') expect(later.timeLeft.label).toBe('<1h');
    expect(withStoryComments({ status: 'loading' }, { open: true })).toEqual({ status: 'loading' });
  });
});
