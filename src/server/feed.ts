// Pure feed and story helpers, kept free of OAuth/PDS imports so unit tests
// can exercise ordering, limiting and expiry without a space.
import type { FeedItem, StoryItem } from './space-view';

// Newest first, then at most `limit` items. Returns a new array.
export function sortFeed<T extends Pick<FeedItem, 'createdAt'>>(
  items: readonly T[],
  limit = 50,
): T[] {
  return items
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

// A story is active only while its expiresAt is strictly after `now`. Lexicon
// datetimes are ISO-8601 UTC strings, so string comparison is chronological.
export function filterActiveStories<T extends Pick<StoryItem, 'expiresAt'>>(
  stories: readonly T[],
  now: string = new Date().toISOString(),
): T[] {
  return stories.filter((story) => story.expiresAt > now);
}
