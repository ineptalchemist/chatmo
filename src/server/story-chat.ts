// Pure story-chat helpers for the shared chat-room presentation (D18): message
// ordering/grouping (same author within 10 minutes), relative timestamps,
// counts and fixed room copy. Deterministic: callers pass `now`, no Date.now().
import type { StoryCommentItem } from './space-view';
import { profileName, profileSecondaryHandle, shortDidTail } from './profile-display';
import {
  avatarToneFor,
  storyInitial,
  type StoryAvatarTone,
  type TimeInput,
} from './story-cards';

export const STORY_CHAT_GROUP_WINDOW_MS = 10 * 60 * 1000;

export interface StoryChatRow {
  comment: StoryCommentItem;
  name: string;
  handle?: string;
  initial: string;
  tone: StoryAvatarTone;
  /** Avatar blob CID from the author profile when available (#76-compatible). */
  avatarCid?: string;
  relativeTime: string;
  absoluteTime: string;
  groupStart: boolean;
  continuation: boolean;
}

function toMs(value: TimeInput): number {
  if (value instanceof Date) return value.valueOf();
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

function stampMs(stamp: string): number {
  const ms = Date.parse(stamp);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

// Name for a chat author: profile displayName when present, then @handle,
// then a shortened repo DID (same contract as #76 profile display). Never
// invents a handle.
export function chatDisplayName(comment: Pick<StoryCommentItem, 'repo' | 'author'>): string {
  return profileName(comment.author, comment.repo, shortDidTail);
}

function absoluteTimeLabel(stamp: string): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.valueOf())) return stamp;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(date);
}

// Deterministic relative chat timestamp: `now`, `2m`, `1h`, `2h`, then the
// absolute UTC fallback for a day or more / invalid dates. Without `now` the
// absolute label is used (component previews).
export function chatRelativeTime(stamp: string, now?: TimeInput): string {
  if (now === undefined) return absoluteTimeLabel(stamp);
  const created = stampMs(stamp);
  const nowMs = toMs(now);
  if (!Number.isFinite(created) || !Number.isFinite(nowMs)) return absoluteTimeLabel(stamp);
  const minutes = Math.floor(Math.max(0, nowMs - created) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return absoluteTimeLabel(stamp);
}

// `0 messages`, `1 message`, `N messages`.
export function storyChatCount(count: number): string {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${total} ${total === 1 ? 'message' : 'messages'}`;
}

// Chat handle copy: `start the chat` when empty, otherwise `N messages`.
export function storyChatHandleLabel(count: number): string {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return total === 0 ? 'start the chat' : storyChatCount(total);
}

// Accessible handle label: `Open story chat` / `Open story chat (N messages)`.
export function storyChatHandleAriaLabel(count: number): string {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return total === 0 ? 'Open story chat' : `Open story chat (${storyChatCount(total)})`;
}

// Fixed chat-room copy (same for own and mutual stories).
export const STORY_CHAT_COPY = {
  heading: 'story chat',
  emptyTitle: 'no messages yet',
  emptyBody: 'start the chat — say something nice.',
  loadError: 'Some messages could not be loaded.',
} as const;

// Deterministic order: createdAt ascending, then repo, then rkey.
export function sortStoryComments(
  comments: readonly StoryCommentItem[],
): StoryCommentItem[] {
  return [...comments].sort((a, b) => {
    const aMs = stampMs(a.createdAt);
    const bMs = stampMs(b.createdAt);
    const aOrder = Number.isNaN(aMs) ? Number.POSITIVE_INFINITY : aMs;
    const bOrder = Number.isNaN(bMs) ? Number.POSITIVE_INFINITY : bMs;
    if (aOrder !== bOrder) return aOrder < bOrder ? -1 : 1;
    if (a.repo !== b.repo) return a.repo < b.repo ? -1 : 1;
    if (a.rkey !== b.rkey) return a.rkey < b.rkey ? -1 : 1;
    return 0;
  });
}

// Chat rows: consecutive messages by the same author within 10 minutes group
// into one bubble stack (first row carries avatar/name/time, continuation
// rows are compact bubbles aligned under it). New group on author change,
// gap > 10 minutes, or an invalid timestamp.
export function storyChatRows(
  comments: readonly StoryCommentItem[],
  now?: TimeInput,
): StoryChatRow[] {
  const sorted = sortStoryComments(comments);
  const rows: StoryChatRow[] = [];
  let previous: StoryCommentItem | undefined;
  for (const comment of sorted) {
    const name = chatDisplayName(comment);
    const currentMs = stampMs(comment.createdAt);
    const previousMs = previous ? stampMs(previous.createdAt) : Number.NaN;
    const sameAuthor = previous !== undefined && previous.repo === comment.repo;
    const gap = currentMs - previousMs;
    const continuation =
      sameAuthor &&
      Number.isFinite(gap) &&
      gap >= 0 &&
      gap <= STORY_CHAT_GROUP_WINDOW_MS;
    rows.push({
      comment,
      name,
      handle: profileSecondaryHandle(comment.author),
      initial: storyInitial(name),
      tone: avatarToneFor(comment.repo),
      avatarCid: comment.author?.avatar?.cid,
      relativeTime: chatRelativeTime(comment.createdAt, now),
      absoluteTime: absoluteTimeLabel(comment.createdAt),
      groupStart: !continuation,
      continuation,
    });
    previous = comment;
  }
  return rows;
}
