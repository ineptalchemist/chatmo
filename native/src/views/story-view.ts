// Pure expanded story view model (D38/D31 native form): selects one active
// story from the rail, tracks the photo load state, author line, compact
// time-left pill and the open-comments affordance. Explicit now.
// Tests: native/test/views-story-view.test.ts.
import { storyRecordUri, type BlobRefView, type StoryItem } from '../data/stories';
import {
  storyChatHandleAriaLabel,
  storyChatHandleLabel,
} from './comments-sheet';
import { authorLine, type AuthorLine } from './author';
import {
  isStoryActiveAt,
  timeLeftLabel,
  type TimeInput,
  type TimeLeftInfo,
} from './time';
import type { StoriesRailState } from './stories-rail';

export const STORY_VIEW_COPY = {
  loading: 'loading story…',
  expiredTitle: 'This story has expired',
  expiredBody: 'stories stay up for 24 hours. this one is gone.',
  emptyTitle: 'Nothing in the circle right now',
  emptyBody: 'when you or your circle share a photo, it shows up here for 24 hours.',
  photoError: 'photo unavailable',
  closeLabel: 'Close story',
  backLabel: 'Back to the circle',
  retryCommentsLabel: 'try again',
} as const;

export type StoryPhotoState =
  | { status: 'loading' }
  | { status: 'ready'; url: string }
  | { status: 'error'; message: string };

export interface StoryTarget {
  repo: string;
  rkey: string;
}

export interface StorySlideView {
  key: string;
  repo: string;
  rkey: string;
  uri: string;
  cid?: string;
  own: boolean;
  photo: BlobRefView;
  author: AuthorLine;
  label: string;
  caption?: string;
  createdAt: string;
  expiresAt: string;
}

export interface StoryCommentsAffordance {
  label: string;
  ariaLabel: string;
  open: boolean;
}

export interface StoryViewReady {
  status: 'ready';
  story: StorySlideView;
  photo: StoryPhotoState;
  timeLeft: TimeLeftInfo;
  author: AuthorLine;
  own: boolean;
  commentsOpen: boolean;
  commentCount: number;
  commentsAffordance: StoryCommentsAffordance;
}

export type StoryViewState =
  | { status: 'loading' }
  | { status: 'empty'; title: string; body: string }
  | { status: 'expired'; title: string; body: string }
  | StoryViewReady;

export interface SelectStoryOptions {
  now: TimeInput;
  photo?: StoryPhotoState;
  commentsOpen?: boolean;
  commentCount?: number;
}

function expiredState(): StoryViewState {
  return {
    status: 'expired',
    title: STORY_VIEW_COPY.expiredTitle,
    body: STORY_VIEW_COPY.expiredBody,
  };
}

function emptyState(): StoryViewState {
  return {
    status: 'empty',
    title: STORY_VIEW_COPY.emptyTitle,
    body: STORY_VIEW_COPY.emptyBody,
  };
}

function affordance(count: number, open: boolean): StoryCommentsAffordance {
  return {
    label: storyChatHandleLabel(count),
    ariaLabel: storyChatHandleAriaLabel(count),
    open,
  };
}

function slideFromStory(story: StoryItem, own: boolean): StorySlideView {
  const author = authorLine(story.author, story.repo);
  const caption = story.text?.trim();
  return {
    key: `${story.repo}/${story.rkey}`,
    repo: story.repo,
    rkey: story.rkey,
    uri: story.uri ?? storyRecordUri(story.repo, story.rkey),
    ...(story.cid !== undefined ? { cid: story.cid } : {}),
    own,
    photo: { ...story.image },
    author,
    label: own ? 'your story' : author.name,
    ...(caption ? { caption } : {}),
    createdAt: story.createdAt,
    expiresAt: story.expiresAt,
  };
}

export function selectStoryView(
  rail: StoriesRailState,
  target: StoryTarget | null,
  options: SelectStoryOptions,
): StoryViewState {
  if (rail.status === 'loading') return { status: 'loading' };
  const entries = rail.cards.flatMap((card) =>
    card.stories.map((story) => ({ story, own: card.own, label: card.label })),
  );
  let selected = target
    ? entries.find(
        (entry) => entry.story.repo === target.repo && entry.story.rkey === target.rkey,
      )
    : entries[0];
  if (!selected) {
    return target ? expiredState() : emptyState();
  }
  if (!isStoryActiveAt(selected.story.expiresAt, options.now)) {
    return expiredState();
  }
  const story = slideFromStory(selected.story, selected.own);
  const commentsOpen = options.commentsOpen ?? false;
  const commentCount = options.commentCount ?? 0;
  return {
    status: 'ready',
    story,
    photo: options.photo ?? { status: 'loading' },
    timeLeft: timeLeftLabel(story.expiresAt, options.now),
    author: story.author,
    own: selected.own,
    commentsOpen,
    commentCount,
    commentsAffordance: affordance(commentCount, commentsOpen),
  };
}

export function withStoryPhoto(view: StoryViewState, photo: StoryPhotoState): StoryViewState {
  if (view.status !== 'ready') return view;
  return { ...view, photo };
}

export function withStoryComments(
  view: StoryViewState,
  options: { open: boolean; count?: number },
): StoryViewState {
  if (view.status !== 'ready') return view;
  const count = options.count ?? view.commentCount;
  return {
    ...view,
    commentsOpen: options.open,
    commentCount: count,
    commentsAffordance: affordance(count, options.open),
  };
}

// Recompute the pill and expire the selected story once now passes expiresAt.
export function refreshStoryViewTime(view: StoryViewState, now: TimeInput): StoryViewState {
  if (view.status !== 'ready') return view;
  if (!isStoryActiveAt(view.story.expiresAt, now)) return expiredState();
  return { ...view, timeLeft: timeLeftLabel(view.story.expiresAt, now) };
}
