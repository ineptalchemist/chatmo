// Opportunistic cleanup of the author's expired stories. Expired records are
// always hidden on read; deleting them is best-effort and can only happen in
// the signed-in author's own repo because com.atproto.space.deleteRecord
// forbids deleting another repo's records. Pure and dependency-injected so
// unit tests can exercise the selection and failure rules directly.

import { mapBounded } from './list';

export interface ExpirableStoryEntry {
  repo: string;
  rkey: string;
  expiresAt: unknown;
}

export interface StoryCleanupError {
  repo: string;
  rkey: string;
  message: string;
}

export interface StoryCleanupResult {
  deleted: number;
  failed: number;
  errors: StoryCleanupError[];
}

export interface DeleteExpiredStoriesOptions {
  entries: Iterable<ExpirableStoryEntry>;
  viewerDid: string;
  now?: string | number;
  deleteRecord: (entry: {
    repo: string;
    rkey: string;
    expiresAt: string;
  }) => void | Promise<void>;
  warn?: (message: string) => void;
  concurrency?: number;
}

// A story is expired when its expiresAt parses to a finite timestamp at or
// before now. Missing, empty or unparseable values are never treated as
// expired (and are never eligible for deletion); an unparseable `now` also
// yields false rather than risking deleting active records.
export function isExpiredStory(
  expiresAt: unknown,
  now: string | number = Date.now(),
): boolean {
  if (typeof expiresAt !== 'string' || expiresAt.trim() === '') return false;
  const expires = Date.parse(expiresAt);
  if (!Number.isFinite(expires)) return false;
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  if (!Number.isFinite(nowMs)) return false;
  return expires <= nowMs;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

// Delete only expired stories whose repo is the viewer's own. Entries in other
// repos, active stories and stories with unparseable expiry are left alone. A
// failed delete is collected and warned about but never thrown, so listing can
// continue and still return the active stories.
export async function deleteExpiredStories({
  entries,
  viewerDid,
  now = Date.now(),
  deleteRecord,
  warn = (message) => console.warn(message),
  concurrency = 4,
}: DeleteExpiredStoriesOptions): Promise<StoryCleanupResult> {
  const eligible = Array.from(entries).filter(
    (entry) => entry.repo === viewerDid && isExpiredStory(entry.expiresAt, now),
  );
  const outcomes = await mapBounded(eligible, concurrency, async (entry) => {
    try {
      await deleteRecord({
        repo: entry.repo,
        rkey: entry.rkey,
        expiresAt: entry.expiresAt as string,
      });
      return { deleted: true as const };
    } catch (error) {
      return {
        deleted: false as const,
        error: { repo: entry.repo, rkey: entry.rkey, message: errorMessage(error) },
      };
    }
  });
  const errors: StoryCleanupError[] = [];
  let deleted = 0;
  for (const outcome of outcomes) {
    if (outcome.deleted) {
      deleted += 1;
    } else {
      errors.push(outcome.error);
      warn(
        `failed to delete expired story ${outcome.error.repo}/${outcome.error.rkey}: ${outcome.error.message}`,
      );
    }
  }
  return { deleted, failed: errors.length, errors };
}
