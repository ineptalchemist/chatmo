// Pure feed and story helpers, kept free of OAuth/PDS imports so unit tests
// can exercise ordering, limiting and expiry without a space.
import type { StoryItem } from './space-view';
import { resolveLimit, sortEntries, timeValue, type SortableListEntry } from './list';

// Newest first, then at most `limit` items. Returns a new array.
export function sortFeed<T extends SortableListEntry>(
  items: readonly T[],
  limit = 50,
): T[] {
  return sortEntries(items).slice(0, resolveLimit(limit));
}

// A story is active only while its expiresAt is strictly after `now`.
export function filterActiveStories<T extends Pick<StoryItem, 'expiresAt'>>(
  stories: readonly T[],
  now: string = new Date().toISOString(),
): T[] {
  const nowValue = timeValue(now);
  return stories.filter((story) => timeValue(story.expiresAt) > nowValue);
}
