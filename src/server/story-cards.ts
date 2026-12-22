// Pure story-card helpers for the v1.7 stories rail. No Date.now() and no
// OAuth/PDS imports: callers pass an explicit `now`, so unit tests and the
// deterministic /dev/stories preview always agree on the same card set and
// time-left labels.
import type { StoryItem } from './space-view';
import { compareEntries, sortEntries } from './list';

export interface StoryCardItem {
  repo: string;
  own: boolean;
  // Newest active story for this person; this is the card's representative.
  story: StoryItem;
  // Every active story for this person, newest first (representative first).
  stories: StoryItem[];
}

export interface StoryFeedInput {
  own: readonly StoryItem[];
  mutuals: readonly StoryItem[];
}

export interface StoryCardsResult {
  cards: StoryCardItem[];
  // Mutuals (never own) with at least one active story. Drives the
  // "N from your circle" meta line.
  activeMutualCount: number;
}

export interface GroupStoryCardsOptions {
  // Optional viewer DID, so a viewer's own repo is excluded from the mutual
  // count even if it appears in the mutuals feed.
  viewerDid?: string;
}

export type TimeInput = Date | string | number;

function toMs(value: TimeInput): number {
  if (value instanceof Date) return value.valueOf();
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

// A story is active while its expiresAt is a valid timestamp strictly after
// now. Invalid expiresAt values (and an invalid now) are treated as inactive
// rather than as an error.
export function isStoryActive(
  story: Pick<StoryItem, 'expiresAt'> | null | undefined,
  now: TimeInput,
): boolean {
  if (!story || typeof story.expiresAt !== 'string') return false;
  const expiresMs = Date.parse(story.expiresAt);
  const nowMs = toMs(now);
  return Number.isFinite(expiresMs) && Number.isFinite(nowMs) && expiresMs > nowMs;
}

function activeCardsForRepos(
  stories: readonly StoryItem[],
  now: TimeInput,
  own: boolean,
): StoryCardItem[] {
  const byRepo = new Map<string, StoryItem[]>();
  for (const story of stories) {
    if (!story || typeof story.repo !== 'string' || typeof story.rkey !== 'string') continue;
    if (!isStoryActive(story, now)) continue;
    const existing = byRepo.get(story.repo);
    if (existing) existing.push(story);
    else byRepo.set(story.repo, [story]);
  }

  const cards: StoryCardItem[] = [];
  for (const [repo, active] of byRepo) {
    const sorted = sortEntries(active);
    const representative = sorted[0];
    if (!representative) continue;
    cards.push({ repo, own, story: representative, stories: sorted });
  }
  // Newest active story first (representative createdAt desc), deterministic
  // repo/rkey tie-break through compareEntries.
  cards.sort((a, b) => compareEntries(a.story, b.story));
  return cards;
}

// One card per person with active stories: own card(s) first as "your story",
// then mutuals newest active story first (grouped by repo, representative =
// newest active story). Expired and invalid-date records are ignored.
export function groupStoryCards(
  feed: StoryFeedInput,
  now: TimeInput,
  options: GroupStoryCardsOptions = {},
): StoryCardsResult {
  const ownInput = Array.isArray(feed?.own) ? feed.own : [];
  const mutualInput = Array.isArray(feed?.mutuals) ? feed.mutuals : [];

  const ownRepos = new Set<string>();
  for (const story of ownInput) {
    if (story && typeof story.repo === 'string') ownRepos.add(story.repo);
  }
  if (options.viewerDid) ownRepos.add(options.viewerDid);

  const ownCards = activeCardsForRepos(ownInput, now, true);
  const mutualCards = activeCardsForRepos(
    mutualInput.filter((story) => !story || !ownRepos.has(story.repo)),
    now,
    false,
  );

  return {
    cards: [...ownCards, ...mutualCards],
    activeMutualCount: mutualCards.length,
  };
}

// Urgent starts strictly under one hour remaining. Exactly 1h left is not
// urgent; expired/invalid is reported through `expired`, not `urgent`.
export const STORY_URGENT_THRESHOLD_MS = 60 * 60 * 1000;
const HOUR_MS = STORY_URGENT_THRESHOLD_MS;

export interface TimeLeftInfo {
  label: string;
  urgent: boolean;
  expired: boolean;
}

// Deterministic time-left pill text:
//   remaining >= 1h  -> whole hours rounded down: "3h left", "1h left"
//   0 < remaining < 1h -> "<1h left" (urgent)
//   remaining <= 0 or invalid timestamp -> "expired" (expired = true)
// A negative/invalid `now` is also treated as expired rather than throwing.
export function timeLeftLabel(expiresAt: string, now: TimeInput): TimeLeftInfo {
  const expiresMs = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN;
  const nowMs = toMs(now);
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs)) {
    return { label: 'expired', urgent: false, expired: true };
  }
  const remainingMs = expiresMs - nowMs;
  if (remainingMs <= 0) {
    return { label: 'expired', urgent: false, expired: true };
  }
  if (remainingMs < HOUR_MS) {
    return { label: '<1h left', urgent: true, expired: false };
  }
  const hours = Math.floor(remainingMs / HOUR_MS);
  return { label: `${hours}h left`, urgent: false, expired: false };
}

// Stable, HTML-safe anchor id for a card's expanded-view rail position.
export function storyCardAnchorId(repo: string): string {
  const slug = String(repo ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `story-card-${slug || 'unknown'}`;
}

export type StoryAvatarTone = 'rose' | 'iris' | 'foam';

// Deterministic pastel avatar chip tone from a repo DID (rose / iris / foam),
// shared by the card author row and the desktop comments column.
export function avatarToneFor(repo: string): StoryAvatarTone {
  let hash = 0;
  for (let i = 0; i < repo.length; i += 1) {
    hash = (hash * 31 + repo.charCodeAt(i)) >>> 0;
  }
  const tones: readonly StoryAvatarTone[] = ['rose', 'iris', 'foam'];
  return tones[hash % tones.length] ?? 'rose';
}

// First alphanumeric grapheme of a display name or handle, uppercased; '?'
// when nothing usable is present.
export function storyInitial(source: string): string {
  const letter = String(source ?? '')
    .replace(/[^A-Za-z0-9]/g, '')
    .charAt(0);
  return letter ? letter.toUpperCase() : '?';
}
