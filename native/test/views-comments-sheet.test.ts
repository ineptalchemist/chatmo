import { describe, expect, it } from 'vitest';
import type { StoryCommentItem } from '../src/data/comments';
import {
  COMMENT_MAX_GRAPHEMES,
  STORY_CHAT_COPY,
  STORY_CHAT_GROUP_WINDOW_MS,
  beginCommentPost,
  buildCommentRows,
  canSendDraft,
  classifyCommentPostError,
  closeCommentsSheet,
  commentDraftChanged,
  commentsLoadFailed,
  commentsLoaded,
  commentsPostFailed,
  commentsPostSucceeded,
  commentsRetry,
  initialCommentsSheetState,
  openCommentsSheet,
  storyChatCount,
  storyChatHandleAriaLabel,
  storyChatHandleLabel,
  syncCommentsTime,
} from '../src/views/comments-sheet';

const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const MIN = 60 * 1000;
const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';

function at(offsetMs: number): string {
  return new Date(NOW_MS + offsetMs).toISOString();
}

function comment(
  overrides: Partial<StoryCommentItem> & Pick<StoryCommentItem, 'repo' | 'rkey'>,
): StoryCommentItem {
  const base: StoryCommentItem = {
    repo: overrides.repo,
    rkey: overrides.rkey,
    storyUri: 'at:space/did:plc:bob/space.chatmo.community/self/did:plc:bob/space.chatmo.story/s1',
    text: 'hello',
    createdAt: at(-2 * MIN),
    expiresAt: at(3 * 60 * MIN),
  };
  return { ...base, ...overrides };
}

describe('comments sheet view model', () => {
  it('starts closed and opens into a loading sheet for a story key', () => {
    const closed = initialCommentsSheetState();
    expect(closed).toMatchObject({
      status: 'closed',
      open: false,
      detent: 'photo',
      storyKey: null,
      heading: 'story chat',
      count: 0,
      countLabel: '0 messages',
      empty: false,
      draft: '',
      canSend: false,
      posting: false,
    });
    expect(closeCommentsSheet(closed)).toBe(closed);

    const opened = openCommentsSheet(closed, `${ALICE}/s1`);
    expect(opened).toMatchObject({
      status: 'loading',
      open: true,
      detent: 'comments',
      storyKey: `${ALICE}/s1`,
      items: [],
      count: 0,
      countLabel: '0 messages',
      empty: false,
      draft: '',
      canSend: false,
      posting: false,
    });
    expect(openCommentsSheet(opened, `${ALICE}/s1`)).toBe(opened);

    const otherStory = openCommentsSheet(opened, `${ALICE}/s2`);
    expect(otherStory.storyKey).toBe(`${ALICE}/s2`);
    expect(otherStory.status).toBe('loading');
    expect(otherStory.items).toEqual([]);
  });

  it('loads rows deterministically with relative times, grouping and author lines', () => {
    const opened = openCommentsSheet(initialCommentsSheetState(), `${BOB}/s1`);
    const loaded = commentsLoaded(
      opened,
      [
        comment({
          repo: BOB,
          rkey: 'b2',
          createdAt: at(-2 * MIN),
          text: 'second',
          author: { displayName: 'Bob', handle: 'bob.bsky.social' },
        }),
        comment({
          repo: ALICE,
          rkey: 'a1',
          createdAt: at(-15 * MIN),
          text: 'first',
          author: { handle: 'alice.bsky.social' },
        }),
        comment({
          repo: BOB,
          rkey: 'b1',
          createdAt: at(-8 * MIN),
          text: 'same group',
          author: { displayName: 'Bob', handle: 'bob.bsky.social' },
        }),
        comment({
          repo: BOB,
          rkey: 'b0',
          createdAt: at(-25 * MIN),
          text: 'fifteen min later breaks group',
          author: { displayName: 'Bob', handle: 'bob.bsky.social' },
        }),
      ],
      NOW,
      { viewerDid: ALICE },
    );
    expect(loaded.status).toBe('ready');
    expect(loaded.open).toBe(true);
    expect(loaded.count).toBe(4);
    expect(loaded.countLabel).toBe('4 messages');
    expect(loaded.empty).toBe(false);
    expect(loaded.items.map((row) => row.rkey)).toEqual(['b0', 'a1', 'b1', 'b2']);
    const [b0, a1, b1, b2] = loaded.items;
    expect(b0!.continuation).toBe(false);
    expect(b0!.groupStart).toBe(true);
    expect(a1!.groupStart).toBe(true);
    expect(a1!.name).toBe('@alice.bsky.social');
    expect(a1!.secondary).toBeUndefined();
    expect(a1!.own).toBe(true);
    expect(b1!.groupStart).toBe(true);
    expect(b1!.continuation).toBe(false);
    expect(b1!.name).toBe('Bob');
    expect(b1!.secondary).toBe('@bob.bsky.social');
    expect(b1!.own).toBe(false);
    expect(b2!.continuation).toBe(true);
    expect(b2!.groupStart).toBe(false);
    expect(b0!.relativeTime).toBe('25m');
    expect(a1!.relativeTime).toBe('15m');
    expect(b2!.relativeTime).toBe('2m');
    expect(b2!.absoluteTime).toBe('Dec 25, 11:58');
    expect(loaded.canSend).toBe(false);
  });

  it('groups consecutive same-author messages exactly up to 10 minutes', () => {
    const rows = buildCommentRows(
      [
        comment({ repo: BOB, rkey: '1', createdAt: at(-30 * MIN), text: 'a' }),
        comment({ repo: BOB, rkey: '2', createdAt: at(-20 * MIN), text: 'b' }),
        comment({ repo: BOB, rkey: '3', createdAt: at(-10 * MIN), text: 'c' }),
        comment({ repo: ALICE, rkey: '4', createdAt: at(-5 * MIN), text: 'd' }),
      ],
      NOW,
    );
    expect(STORY_CHAT_GROUP_WINDOW_MS).toBe(10 * MIN);
    expect(rows.map((row) => [row.continuation, row.groupStart])).toEqual([
      [false, true],
      [true, false],
      [true, false],
      [false, true],
    ]);
  });

  it('empty room has fixed copy and zero-message label; invalid timestamps do not group', () => {
    const opened = openCommentsSheet(initialCommentsSheetState(), `${BOB}/s1`);
    const empty = commentsLoaded(opened, [], NOW);
    expect(empty.status).toBe('ready');
    expect(empty.empty).toBe(true);
    expect(empty.count).toBe(0);
    expect(empty.countLabel).toBe('0 messages');
    expect(STORY_CHAT_COPY.emptyTitle).toBe('no messages yet');
    expect(STORY_CHAT_COPY.emptyBody).toBe('start the chat — say something nice.');

    const rows = buildCommentRows(
      [
        comment({ repo: BOB, rkey: '1', createdAt: 'invalid', text: 'a' }),
        comment({ repo: BOB, rkey: '2', createdAt: 'invalid', text: 'b' }),
      ],
      NOW,
    );
    expect(rows.every((row) => row.groupStart && !row.continuation)).toBe(true);
  });

  it('handles load errors, partial errors and retry', () => {
    const opened = openCommentsSheet(initialCommentsSheetState(), `${BOB}/s1`);
    const failed = commentsLoadFailed(opened);
    expect(failed.status).toBe('error');
    expect(failed.loadError).toBe(STORY_CHAT_COPY.loadError);
    expect(failed.empty).toBe(false);

    const retrying = commentsRetry(failed);
    expect(retrying.status).toBe('loading');
    expect(retrying.loadError).toBeUndefined();

    const partial = commentsLoaded(
      retrying,
      [comment({ repo: ALICE, rkey: 'a1' })],
      NOW,
      { partialError: true },
    );
    expect(partial.status).toBe('ready');
    expect(partial.items).toHaveLength(1);
    expect(partial.loadError).toBe(STORY_CHAT_COPY.loadError);

    const recovered = commentsLoaded(partial, [comment({ repo: ALICE, rkey: 'a1' })], NOW);
    expect(recovered.loadError).toBeUndefined();

    const closed = closeCommentsSheet(partial);
    expect(closed.open).toBe(false);
    expect(closed.detent).toBe('photo');
    expect(closed.status).toBe('closed');
    expect(closed.posting).toBe(false);
    expect(closed.items).toHaveLength(1);
    expect(commentsLoaded(closed, [], NOW)).toBe(closed);
  });

  it('validates drafts (non-empty, grapheme and byte limits) and updates canSend', () => {
    const opened = openCommentsSheet(initialCommentsSheetState(), `${BOB}/s1`);
    const loaded = commentsLoaded(opened, [], NOW);
    expect(canSendDraft('   ', false)).toBe(false);
    expect(canSendDraft('hello', true)).toBe(false);
    expect(canSendDraft('hello', false)).toBe(true);
    expect(canSendDraft('a'.repeat(COMMENT_MAX_GRAPHEMES), false)).toBe(true);
    expect(canSendDraft('a'.repeat(COMMENT_MAX_GRAPHEMES + 1), false)).toBe(false);
    // A single grapheme cluster repeated 150 times is under 300 graphemes but
    // over the 3000-byte payload budget.
    const heavy = 'e\u0301\u0302\u0303\u0304\u0305\u0306\u0307\u0308\u0309\u030a'.repeat(150);
    expect(canSendDraft(heavy, false)).toBe(false);

    const typed = commentDraftChanged(loaded, 'hi there');
    expect(typed.draft).toBe('hi there');
    expect(typed.canSend).toBe(true);
    const blank = commentDraftChanged(typed, '  ');
    expect(blank.canSend).toBe(false);
    const closed = closeCommentsSheet(typed);
    expect(commentDraftChanged(closed, 'ignored')).toBe(closed);
  });

  it('locks posting, maps post errors to fixed copy and clears the draft on success', () => {
    const loaded = commentsLoaded(
      openCommentsSheet(initialCommentsSheetState(), `${BOB}/s1`),
      [],
      NOW,
    );
    const invalid = beginCommentPost(loaded);
    expect(invalid).toBe(loaded);

    const typed = commentDraftChanged(loaded, '  hello  ');
    const posting = beginCommentPost(typed);
    expect(posting.posting).toBe(true);
    expect(posting.canSend).toBe(false);
    expect(posting.error).toBeUndefined();
    expect(beginCommentPost(posting)).toBe(posting);
    expect(commentDraftChanged(posting, 'more').canSend).toBe(false);

    const expired = commentsPostFailed(posting, new Error('story has expired'));
    expect(expired.posting).toBe(false);
    expect(expired.error).toBe(STORY_CHAT_COPY.sendErrorExpired);
    expect(expired.draft).toBe('  hello  ');
    expect(expired.canSend).toBe(true);

    const expiredAgain = beginCommentPost(expired);
    const mutuals = commentsPostFailed(expiredAgain, new Error('only mutuals can comment on this story'));
    expect(mutuals.error).toBe(STORY_CHAT_COPY.sendErrorMutuals);
    const gone = commentsPostFailed(beginCommentPost(mutuals), new Error('story not found'));
    expect(gone.error).toBe(STORY_CHAT_COPY.sendErrorGone);
    const offline = commentsPostFailed(beginCommentPost(gone), new Error('anything'), { online: false });
    expect(offline.error).toBe(STORY_CHAT_COPY.sendErrorOffline);
    const unknown = commentsPostFailed(beginCommentPost(offline), new Error('boom https://secret'));
    expect(unknown.error).toBe(STORY_CHAT_COPY.sendError);
    expect(JSON.stringify(unknown)).not.toContain('https://secret');

    const succeeded = commentsPostSucceeded(beginCommentPost(unknown));
    expect(succeeded.posting).toBe(false);
    expect(succeeded.draft).toBe('');
    expect(succeeded.canSend).toBe(false);
    expect(succeeded.error).toBeUndefined();

    expect(classifyCommentPostError(new Error('story reference mismatch'))).toBe(
      STORY_CHAT_COPY.sendErrorGone,
    );
  });

  it('formats counts, handle labels and aria labels', () => {
    expect(storyChatCount(0)).toBe('0 messages');
    expect(storyChatCount(1)).toBe('1 message');
    expect(storyChatCount(8)).toBe('8 messages');
    expect(storyChatHandleLabel(0)).toBe('start the chat');
    expect(storyChatHandleLabel(1)).toBe('1 message');
    expect(storyChatHandleAriaLabel(0)).toBe('Open story chat');
    expect(storyChatHandleAriaLabel(2)).toBe('Open story chat (2 messages)');
  });

  it('syncs relative comment times with a new explicit now', () => {
    const loaded = commentsLoaded(
      openCommentsSheet(initialCommentsSheetState(), `${BOB}/s1`),
      [comment({ repo: ALICE, rkey: 'a1', createdAt: at(-5 * MIN) })],
      NOW,
    );
    expect(loaded.items[0]!.relativeTime).toBe('5m');
    const later = syncCommentsTime(loaded, at(15 * MIN));
    expect(later.items[0]!.relativeTime).toBe('20m');
  });
});
