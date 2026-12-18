// Pure feed and story helpers, kept free of OAuth/PDS imports so unit tests
// can exercise ordering, limiting and expiry without a space.
import type { FeedItem, StoryItem } from './space-view';

// Lexicon datetime allows numeric offsets (±hh:mm), so compare parsed times,
// not raw strings. Unparseable timestamps sort last / count as expired.
function timeValue(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? -Infinity : parsed;
}

// Newest first, then at most `limit` items. Returns a new array.
export function sortFeed<T extends Pick<FeedItem, 'createdAt'>>(
  items: readonly T[],
  limit = 50,
): T[] {
  return items
    .slice()
    .sort((a, b) => timeValue(b.createdAt) - timeValue(a.createdAt))
    .slice(0, limit);
}

// A story is active only while its expiresAt is strictly after `now`.
export function filterActiveStories<T extends Pick<StoryItem, 'expiresAt'>>(
  stories: readonly T[],
  now: string = new Date().toISOString(),
): T[] {
  const nowValue = timeValue(now);
  return stories.filter((story) => timeValue(story.expiresAt) > nowValue);
}
