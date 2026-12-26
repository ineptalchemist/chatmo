// Pure story-chat comments sheet view model (D18/D31 native form): comment
// rows in deterministic chronological order, 10-minute same-author bubble
// grouping, relative timestamps, counts, draft validation, posting lock and
// fixed load/send error copy. Explicit now; no DOM, no network.
// Tests: native/test/views-comments-sheet.test.ts.
import { countGraphemes, PAYLOAD_LIMITS, utf8ByteLength } from '../../../shared/payload';
import type { StoryCommentItem } from '../data/comments';
import { authorLine, type AuthorLine } from './author';
import { absoluteChatTime, relativeTimeLabel, type TimeInput } from './time';

export const STORY_CHAT_GROUP_WINDOW_MS = 10 * 60 * 1000;
export const COMMENT_MAX_GRAPHEMES = PAYLOAD_LIMITS.storyComment.text.maxGraphemes;
export const COMMENT_MAX_BYTES = PAYLOAD_LIMITS.storyComment.text.maxBytes;

export const STORY_CHAT_COPY = {
  heading: 'story chat',
  emptyTitle: 'no messages yet',
  emptyBody: 'start the chat — say something nice.',
  loadError: 'Some messages could not be loaded.',
  sendError: "message couldn't be sent. try again.",
  sendErrorExpired: 'This story has expired.',
  sendErrorMutuals: 'Only mutuals can comment on this story.',
  sendErrorGone: 'This story is no longer available.',
  sendErrorOffline: "You're offline. Check your connection and try again.",
  placeholder: 'write a message…',
  inputLabel: 'Write a message',
  sendLabel: 'Send message',
  loading: 'loading messages…',
} as const;

export function storyChatCount(count: number): string {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${total} ${total === 1 ? 'message' : 'messages'}`;
}

export function storyChatHandleLabel(count: number): string {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return total === 0 ? 'start the chat' : storyChatCount(total);
}

export function storyChatHandleAriaLabel(count: number): string {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return total === 0 ? 'Open story chat' : `Open story chat (${storyChatCount(total)})`;
}

export interface CommentRowView {
  key: string;
  repo: string;
  rkey: string;
  text: string;
  createdAt: string;
  relativeTime: string;
  absoluteTime: string;
  author: AuthorLine;
  name: string;
  handle?: string;
  secondary?: string;
  initial: string;
  tone: AuthorLine['tone'];
  avatarCid?: string;
  own: boolean;
  groupStart: boolean;
  continuation: boolean;
}

function stampMs(stamp: string): number {
  const ms = Date.parse(stamp);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

// Deterministic order: createdAt ascending, then repo, then rkey. Invalid
// timestamps sort last.
export function sortStoryComments(comments: readonly StoryCommentItem[]): StoryCommentItem[] {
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

export function buildCommentRows(
  comments: readonly StoryCommentItem[],
  now: TimeInput,
  viewerDid = '',
): CommentRowView[] {
  const sorted = sortStoryComments(comments);
  const rows: CommentRowView[] = [];
  let previous: StoryCommentItem | undefined;
  for (const comment of sorted) {
    const author = authorLine(comment.author, comment.repo);
    const currentMs = stampMs(comment.createdAt);
    const previousMs = previous ? stampMs(previous.createdAt) : Number.NaN;
    const sameAuthor = previous !== undefined && previous.repo === comment.repo;
    const gap = currentMs - previousMs;
    const continuation =
      sameAuthor && Number.isFinite(gap) && gap >= 0 && gap <= STORY_CHAT_GROUP_WINDOW_MS;
    rows.push({
      key: `${comment.repo}/${comment.rkey}`,
      repo: comment.repo,
      rkey: comment.rkey,
      text: comment.text,
      createdAt: comment.createdAt,
      relativeTime: relativeTimeLabel(comment.createdAt, now),
      absoluteTime: absoluteChatTime(comment.createdAt),
      author,
      name: author.name,
      ...(author.handle !== undefined ? { handle: author.handle } : {}),
      ...(author.secondary !== undefined ? { secondary: author.secondary } : {}),
      initial: author.initial,
      tone: author.tone,
      ...(author.avatarCid !== undefined ? { avatarCid: author.avatarCid } : {}),
      own: viewerDid.length > 0 && comment.repo === viewerDid,
      groupStart: !continuation,
      continuation,
    });
    previous = comment;
  }
  return rows;
}

export function canSendDraft(draft: string, posting: boolean): boolean {
  if (posting) return false;
  if (typeof draft !== 'string' || draft.trim().length === 0) return false;
  if (countGraphemes(draft) > COMMENT_MAX_GRAPHEMES) return false;
  if (utf8ByteLength(draft) > COMMENT_MAX_BYTES) return false;
  return true;
}

export interface CommentsSheetState {
  status: 'closed' | 'loading' | 'ready' | 'error';
  open: boolean;
  detent: 'photo' | 'comments';
  storyKey: string | null;
  heading: string;
  items: CommentRowView[];
  count: number;
  countLabel: string;
  empty: boolean;
  draft: string;
  canSend: boolean;
  posting: boolean;
  loadError?: string;
  error?: string;
}

export function initialCommentsSheetState(): CommentsSheetState {
  return {
    status: 'closed',
    open: false,
    detent: 'photo',
    storyKey: null,
    heading: STORY_CHAT_COPY.heading,
    items: [],
    count: 0,
    countLabel: storyChatCount(0),
    empty: false,
    draft: '',
    canSend: false,
    posting: false,
  };
}

export function openCommentsSheet(state: CommentsSheetState, storyKey: string): CommentsSheetState {
  if (state.open && state.storyKey === storyKey) return state;
  const sameStory = state.storyKey === storyKey;
  const draft = sameStory ? state.draft : '';
  const items = sameStory ? state.items : [];
  return {
    status: 'loading',
    open: true,
    detent: 'comments',
    storyKey,
    heading: STORY_CHAT_COPY.heading,
    items,
    count: items.length,
    countLabel: storyChatCount(items.length),
    empty: false,
    draft,
    canSend: canSendDraft(draft, false),
    posting: false,
  };
}

export function closeCommentsSheet(state: CommentsSheetState): CommentsSheetState {
  if (!state.open) return state;
  return {
    ...state,
    status: 'closed',
    open: false,
    detent: 'photo',
    posting: false,
  };
}

export function commentsLoading(state: CommentsSheetState): CommentsSheetState {
  if (!state.open) return state;
  return { ...state, status: 'loading', loadError: undefined, error: undefined };
}

export function commentsLoaded(
  state: CommentsSheetState,
  comments: readonly StoryCommentItem[],
  now: TimeInput,
  options: { partialError?: boolean; viewerDid?: string } = {},
): CommentsSheetState {
  if (!state.open) return state;
  const items = buildCommentRows(comments, now, options.viewerDid ?? '');
  const count = items.length;
  return {
    ...state,
    status: 'ready',
    items,
    count,
    countLabel: storyChatCount(count),
    empty: count === 0,
    canSend: canSendDraft(state.draft, state.posting),
    loadError: options.partialError ? STORY_CHAT_COPY.loadError : undefined,
  };
}

export function commentsLoadFailed(state: CommentsSheetState): CommentsSheetState {
  if (!state.open) return state;
  return {
    ...state,
    status: 'error',
    loadError: STORY_CHAT_COPY.loadError,
    empty: false,
  };
}

export function commentsRetry(state: CommentsSheetState): CommentsSheetState {
  if (!state.open) return state;
  return { ...state, status: 'loading', loadError: undefined };
}

export function commentDraftChanged(state: CommentsSheetState, draft: string): CommentsSheetState {
  if (!state.open) return state;
  const nextDraft = typeof draft === 'string' ? draft : '';
  return {
    ...state,
    draft: nextDraft,
    canSend: canSendDraft(nextDraft, state.posting),
    error: undefined,
  };
}

export function beginCommentPost(state: CommentsSheetState): CommentsSheetState {
  if (!state.open || state.posting || !state.canSend) return state;
  return { ...state, posting: true, canSend: false, error: undefined };
}

export function commentsPostSucceeded(state: CommentsSheetState): CommentsSheetState {
  return {
    ...state,
    posting: false,
    draft: '',
    canSend: false,
    error: undefined,
  };
}

export function classifyCommentPostError(
  error: unknown,
  context: { online?: boolean } = {},
): string {
  if (context.online === false) return STORY_CHAT_COPY.sendErrorOffline;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (message.includes('expired')) return STORY_CHAT_COPY.sendErrorExpired;
  if (message.includes('mutual')) return STORY_CHAT_COPY.sendErrorMutuals;
  if (message.includes('not found') || message.includes('mismatch')) {
    return STORY_CHAT_COPY.sendErrorGone;
  }
  return STORY_CHAT_COPY.sendError;
}

export function commentsPostFailed(
  state: CommentsSheetState,
  error: unknown,
  context: { online?: boolean } = {},
): CommentsSheetState {
  return {
    ...state,
    posting: false,
    error: classifyCommentPostError(error, context),
    canSend: canSendDraft(state.draft, false),
  };
}

export function syncCommentsTime(
  state: CommentsSheetState,
  now: TimeInput,
): CommentsSheetState {
  if (state.items.length === 0) return state;
  return {
    ...state,
    items: state.items.map((row) => ({
      ...row,
      relativeTime: relativeTimeLabel(row.createdAt, now),
    })),
  };
}
