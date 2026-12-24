import { describe, expect, it } from 'vitest';
import type { StoryCommentItem } from './space-view';
import {
  STORY_CHAT_COPY,
  STORY_CHAT_GROUP_WINDOW_MS,
  chatDisplayName,
  chatRelativeTime,
  sortStoryComments,
  storyChatCount,
  storyChatHandleAriaLabel,
  storyChatHandleLabel,
  storyChatRows,
} from './story-chat';

const NOW = '2026-12-21T18:00:00.000Z';

function comment(
  repo: string,
  rkey: string,
  createdAt: string,
  text = `${repo}/${rkey}`,
  author?: StoryCommentItem['author'],
): StoryCommentItem {
  return {
    repo,
    rkey,
    storyUri: 'at:space/did:plc:maya/space.chatmo.community/self/did:plc:maya/space.chatmo.story/maya-dusk',
    text,
    createdAt,
    expiresAt: '2026-12-22T17:00:00.000Z',
    cid: 'bafkreicomment',
    author,
  };
}

describe('story chat copy helpers', () => {
  it('formats counts with singular/plural and empty handling', () => {
    expect(storyChatCount(0)).toBe('0 messages');
    expect(storyChatCount(1)).toBe('1 message');
    expect(storyChatCount(8)).toBe('8 messages');
    expect(storyChatHandleLabel(0)).toBe('start the chat');
    expect(storyChatHandleLabel(1)).toBe('1 message');
    expect(storyChatHandleLabel(8)).toBe('8 messages');
    expect(storyChatHandleAriaLabel(0)).toBe('Open story chat');
    expect(storyChatHandleAriaLabel(1)).toBe('Open story chat (1 message)');
    expect(storyChatHandleAriaLabel(8)).toBe('Open story chat (8 messages)');
  });

  it('keeps the fixed chat-room copy shared by mobile and desktop', () => {
    expect(STORY_CHAT_COPY).toEqual({
      heading: 'story chat',
      emptyTitle: 'no messages yet',
      emptyBody: 'start the chat — say something nice.',
      loadError: 'Some messages could not be loaded.',
    });
  });

  it('uses displayName, then @handle, then a shortened repo DID, and never invents a handle', () => {
    expect(chatDisplayName(comment('did:plc:maya', 'a', NOW, 'x', { displayName: '  maya ' }))).toBe(
      'maya',
    );
    expect(
      chatDisplayName(comment('did:plc:maya', 'a', NOW, 'x', { displayName: 'maya', handle: 'maya.bsky.social' })),
    ).toBe('maya');
    expect(
      chatDisplayName(comment('did:plc:maya', 'a', NOW, 'x', { handle: 'maya.bsky.social' })),
    ).toBe('@maya.bsky.social');
    expect(chatDisplayName(comment('did:plc:abcdefghijklmnopqrstuv', 'a', NOW))).toBe(
      'abcdefghijkl…stuv',
    );
  });
});

describe('chat relative timestamps', () => {
  it('formats now, minutes, hours and falls back to an absolute UTC stamp', () => {
    const at = (offsetMs: number) =>
      new Date(Date.parse(NOW) - offsetMs).toISOString();
    expect(chatRelativeTime(at(20_000), NOW)).toBe('now');
    expect(chatRelativeTime(at(60_000), NOW)).toBe('1m');
    expect(chatRelativeTime(at(2 * 60_000), NOW)).toBe('2m');
    expect(chatRelativeTime(at(60 * 60_000), NOW)).toBe('1h');
    expect(chatRelativeTime(at(2 * 60 * 60_000), NOW)).toBe('2h');
    expect(chatRelativeTime(at(24 * 60 * 60_000), NOW)).toBe('Dec 20, 18:00');
    expect(chatRelativeTime('not-a-date', NOW)).toBe('not-a-date');
    expect(chatRelativeTime(at(3 * 60_000), undefined)).toBe('Dec 21, 17:57');
  });
});

describe('storyChatRows grouping', () => {
  it('sorts deterministically by createdAt, repo then rkey and groups same-author within 10 minutes', () => {
    const rows = storyChatRows(
      [
        comment('did:plc:b', 'r1', '2026-12-21T17:50:00.000Z', 'later', { displayName: 'bo' }),
        comment('did:plc:a', 'r2', '2026-12-21T17:40:00.000Z', 'second', { displayName: 'al' }),
        comment('did:plc:a', 'r1', '2026-12-21T17:35:00.000Z', 'first', { displayName: 'al' }),
      ],
      NOW,
    );
    expect(rows.map((row) => row.comment.text)).toEqual(['first', 'second', 'later']);
    expect(rows.map((row) => row.groupStart)).toEqual([true, false, true]);
    expect(rows.map((row) => row.continuation)).toEqual([false, true, false]);
    expect(rows[0]?.relativeTime).toBe('25m');
    expect(rows[0]?.initial).toBe('A');
    expect(rows[0]?.handle).toBeUndefined();
    expect(rows[0]?.avatarCid).toBeUndefined();
  });

  it('starts a new group after a gap greater than 10 minutes or an author change', () => {
    const base = Date.parse('2026-12-21T17:00:00.000Z');
    const at = (ms: number) => new Date(base + ms).toISOString();
    const rows = storyChatRows(
      [
        comment('did:plc:a', 'r1', at(0)),
        comment('did:plc:a', 'r2', at(STORY_CHAT_GROUP_WINDOW_MS)),
        comment('did:plc:a', 'r3', at(STORY_CHAT_GROUP_WINDOW_MS * 2 + 1)),
        comment('did:plc:b', 'r4', at(STORY_CHAT_GROUP_WINDOW_MS * 2 + 2)),
        comment('did:plc:b', 'r5', at(STORY_CHAT_GROUP_WINDOW_MS * 2 + 3)),
      ],
      NOW,
    );
    expect(rows.map((row) => row.groupStart)).toEqual([true, false, true, true, false]);
  });

  it('ties deterministic order by repo then rkey and includes avatar CIDs when present', () => {
    const avatar = {
      cid: 'bafkreiavatar',
      mimeType: 'image/png',
      size: 100,
    };
    const input = [
      comment('did:plc:b', 'r1', '2026-12-21T17:00:00.000Z'),
      comment('did:plc:a', 'r2', '2026-12-21T17:00:00.000Z'),
      comment('did:plc:a', 'r1', '2026-12-21T17:00:00.000Z', 'with avatar', {
        displayName: 'al',
        avatar,
      }),
    ];
    expect(sortStoryComments(input).map((c) => `${c.repo}/${c.rkey}`)).toEqual([
      'did:plc:a/r1',
      'did:plc:a/r2',
      'did:plc:b/r1',
    ]);
    const rows = storyChatRows(input, NOW);
    expect(rows.map((row) => row.comment.rkey)).toEqual(['r1', 'r2', 'r1']);
    expect(rows[0]?.avatarCid).toBe('bafkreiavatar');
    expect(rows[0]?.tone).toBeTruthy();
    expect(rows[0]?.absoluteTime).toBe('Dec 21, 17:00');
  });
});
