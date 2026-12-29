// D46 experimental single-carousel story ordering: one card per active story
// record (not one per friend profile). The signed-in viewer's most recent
// active story is pinned first; every other active story (including the
// viewer's older stories and multiple stories from the same mutual) follows
// oldest-posted to newest-posted.
// Tests: story-carousel-order.unit.test.ts.
import type { StoryItem } from './space-view';
import {
  isStoryActive,
  type StoryFeedInput,
  type TimeInput,
} from './story-cards';

export interface CarouselStoryEntry {
  story: StoryItem;
  own: boolean;
}

export interface CarouselStoryOrder {
  slides: CarouselStoryEntry[];
  /** Distinct mutual authors with at least one active story (never own). */
  activeMutualCount: number;
}

function createdMs(story: StoryItem): number {
  const parsed = typeof story.createdAt === 'string' ? Date.parse(story.createdAt) : NaN;
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function compareOldestFirst(a: StoryItem, b: StoryItem): number {
  const ta = createdMs(a);
  const tb = createdMs(b);
  if (ta !== tb) return ta - tb;
  if (a.repo !== b.repo) return a.repo < b.repo ? -1 : 1;
  if (a.rkey !== b.rkey) return a.rkey < b.rkey ? -1 : 1;
  return 0;
}

export function orderCarouselStories(
  feed: StoryFeedInput,
  now: TimeInput,
  options: { viewerDid?: string } = {},
): CarouselStoryOrder {
  const ownInput = Array.isArray(feed?.own) ? feed.own : [];
  const mutualInput = Array.isArray(feed?.mutuals) ? feed.mutuals : [];

  const ownRepos = new Set<string>();
  for (const story of ownInput) {
    if (story && typeof story.repo === 'string') ownRepos.add(story.repo);
  }
  if (options.viewerDid) ownRepos.add(options.viewerDid);

  const ownActive: CarouselStoryEntry[] = ownInput
    .filter((story) => isStoryActive(story, now))
    .map((story) => ({ story, own: true }));
  const mutualActive: CarouselStoryEntry[] = mutualInput
    .filter(
      (story) =>
        isStoryActive(story, now) && !(story && typeof story.repo === 'string' && ownRepos.has(story.repo)),
    )
    .map((story) => ({ story, own: false }));

  const ownOldestFirst = ownActive.slice().sort((a, b) => compareOldestFirst(a.story, b.story));
  const pinned = ownOldestFirst[ownOldestFirst.length - 1] ?? null;

  const remaining = [...ownActive, ...mutualActive]
    .filter((entry) => entry !== pinned)
    .sort((a, b) => compareOldestFirst(a.story, b.story));

  return {
    slides: pinned ? [pinned, ...remaining] : remaining,
    activeMutualCount: new Set(mutualActive.map((entry) => entry.story.repo)).size,
  };
}
