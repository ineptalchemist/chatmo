// Pure stories-rail view model (D38 slice D): groups the slice B story feed
// into one card per author (own card first, then mutuals newest active story
// first), filters inactive stories with an explicit `now`, and derives
// time-left labels, author display lines and fixed empty/error/refresh copy.
// Tests: native/test/views-stories-rail.test.ts.
import type { BlobRefView, ListError, StoryItem } from '../data/stories';
import { authorLine, type AuthorLine } from './author';
import {
  isStoryActiveAt,
  timeLeftLabel,
  toMs,
  type TimeInput,
  type TimeLeftInfo,
} from './time';

export const STORIES_RAIL_COPY = {
  loading: 'loading stories…',
  refreshing: 'refreshing…',
  emptyTitle: 'Nothing in the circle right now',
  emptyBody: 'when you or your circle share a photo, it shows up here for 24 hours.',
  errorTitle: "couldn't load stories",
  errorBody: 'check your connection and try again.',
  partialError: 'some stories could not be loaded.',
  refreshError: "couldn't refresh stories.",
} as const;

export interface StoryCardView {
  key: string;
  repo: string;
  rkey: string;
  own: boolean;
  label: string;
  author: AuthorLine;
  photo: BlobRefView;
  caption?: string;
  createdAt: string;
  expiresAt: string;
  timeLeft: TimeLeftInfo;
  /** Every active story for this author, newest first (representative first). */
  stories: StoryItem[];
}

export interface RailErrorInfo {
  title: string;
  message: string;
}

export interface StoriesRailState {
  status: 'loading' | 'ready' | 'empty' | 'error';
  cards: StoryCardView[];
  activeMutualCount: number;
  refreshing: boolean;
  alerts: string[];
  generatedAt: number;
  error?: RailErrorInfo;
}

export interface RailFeedInput {
  own: readonly StoryItem[];
  mutuals: readonly StoryItem[];
  errors?: readonly ListError[];
}

export interface BuildRailOptions {
  now: TimeInput;
  viewerDid: string;
  refreshing?: boolean;
}

function timeValue(value: string | undefined): number {
  if (typeof value !== 'string' || value.length === 0) return Number.NEGATIVE_INFINITY;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

function plainCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Deterministic per-item order: newest createdAt first, then repo, then rkey.
export function sortStoryItems<T extends { repo?: string; rkey?: string; createdAt?: string }>(
  items: readonly T[],
): T[] {
  return items.slice().sort((a, b) => {
    const ta = timeValue(a.createdAt);
    const tb = timeValue(b.createdAt);
    if (ta !== tb) {
      if (ta === Number.NEGATIVE_INFINITY) return 1;
      if (tb === Number.NEGATIVE_INFINITY) return -1;
      return tb - ta;
    }
    const repo = plainCompare(a.repo ?? '', b.repo ?? '');
    if (repo !== 0) return repo;
    return plainCompare(a.rkey ?? '', b.rkey ?? '');
  });
}

function activeItems(stories: readonly StoryItem[], now: TimeInput): StoryItem[] {
  return stories.filter(
    (story) =>
      story &&
      typeof story.repo === 'string' &&
      story.repo.length > 0 &&
      typeof story.rkey === 'string' &&
      story.rkey.length > 0 &&
      isStoryActiveAt(story.expiresAt, now),
  );
}

function groupByRepo(items: readonly StoryItem[]): Map<string, StoryItem[]> {
  const byRepo = new Map<string, StoryItem[]>();
  for (const item of items) {
    const existing = byRepo.get(item.repo);
    if (existing) existing.push(item);
    else byRepo.set(item.repo, [item]);
  }
  for (const [repo, list] of byRepo) {
    byRepo.set(repo, sortStoryItems(list));
  }
  return byRepo;
}

function makeCard(repo: string, stories: StoryItem[], own: boolean, now: number): StoryCardView | null {
  const representative = stories[0];
  if (!representative) return null;
  const author = authorLine(representative.author, repo);
  const caption = representative.text?.trim();
  return {
    key: `${repo}/${representative.rkey}`,
    repo,
    rkey: representative.rkey,
    own,
    label: own ? 'your story' : author.name,
    author,
    photo: { ...representative.image },
    ...(caption ? { caption } : {}),
    createdAt: representative.createdAt,
    expiresAt: representative.expiresAt,
    timeLeft: timeLeftLabel(representative.expiresAt, now),
    stories,
  };
}

function compareCards(a: StoryCardView, b: StoryCardView): number {
  const ta = timeValue(a.createdAt);
  const tb = timeValue(b.createdAt);
  if (ta !== tb) {
    if (ta === Number.NEGATIVE_INFINITY) return 1;
    if (tb === Number.NEGATIVE_INFINITY) return -1;
    return tb - ta;
  }
  const repo = plainCompare(a.repo, b.repo);
  if (repo !== 0) return repo;
  return plainCompare(a.rkey, b.rkey);
}

export function loadingRailState(now: TimeInput, options: { refreshing?: boolean } = {}): StoriesRailState {
  return {
    status: 'loading',
    cards: [],
    activeMutualCount: 0,
    refreshing: options.refreshing ?? false,
    alerts: [],
    generatedAt: toMs(now),
  };
}

export function railErrorState(now: TimeInput, options: { refreshing?: boolean } = {}): StoriesRailState {
  return {
    status: 'error',
    cards: [],
    activeMutualCount: 0,
    refreshing: options.refreshing ?? false,
    alerts: [],
    generatedAt: toMs(now),
    error: { title: STORIES_RAIL_COPY.errorTitle, message: STORIES_RAIL_COPY.errorBody },
  };
}

export function railRefreshing(state: StoriesRailState, refreshing: boolean): StoriesRailState {
  return { ...state, refreshing };
}

// Refresh failed: keep cards and alert if there is something to show,
// otherwise surface the retry error state.
export function railRefreshFailed(state: StoriesRailState): StoriesRailState {
  if (state.cards.length === 0) return railErrorState(state.generatedAt);
  const alerts = state.alerts.includes(STORIES_RAIL_COPY.refreshError)
    ? state.alerts
    : [...state.alerts, STORIES_RAIL_COPY.refreshError];
  return { ...state, refreshing: false, alerts };
}

export function buildStoriesRailState(feed: RailFeedInput, options: BuildRailOptions): StoriesRailState {
  const nowMs = toMs(options.now);
  const ownItems = activeItems(feed.own ?? [], options.now);
  const ownRepos = new Set<string>(ownItems.map((item) => item.repo));
  ownRepos.add(options.viewerDid);
  const mutualItems = activeItems(feed.mutuals ?? [], options.now).filter(
    (item) => !ownRepos.has(item.repo),
  );

  const ownCards = [...groupByRepo(ownItems).entries()]
    .map(([repo, stories]) => makeCard(repo, stories, true, nowMs))
    .filter((card): card is StoryCardView => card !== null)
    .sort(compareCards);

  const mutualCards = [...groupByRepo(mutualItems).entries()]
    .map(([repo, stories]) => makeCard(repo, stories, false, nowMs))
    .filter((card): card is StoryCardView => card !== null)
    .sort(compareCards);

  const cards = [...ownCards, ...mutualCards];
  const feedErrorCount = feed.errors?.length ?? 0;
  const base = {
    cards,
    activeMutualCount: mutualCards.length,
    refreshing: options.refreshing ?? false,
    generatedAt: nowMs,
  };
  if (cards.length === 0) {
    if (feedErrorCount > 0) {
      return {
        ...base,
        status: 'error',
        alerts: [],
        error: { title: STORIES_RAIL_COPY.errorTitle, message: STORIES_RAIL_COPY.errorBody },
      };
    }
    return { ...base, status: 'empty', alerts: [] };
  }
  return {
    ...base,
    status: 'ready',
    alerts: feedErrorCount > 0 ? [STORIES_RAIL_COPY.partialError] : [],
  };
}

export function flattenRailStories(cards: readonly StoryCardView[]): Array<{ story: StoryItem; own: boolean }> {
  return cards.flatMap((card) => card.stories.map((story) => ({ story, own: card.own })));
}
