// Native opportunistic cleanup of the viewer's own expired story/comment
// records (D38 slice B). Expired records are always hidden on read; deleting
// them is best effort, only ever in the viewer's own repo, with bounded
// concurrency and collected errors. Mirrors src/server/story-cleanup.ts.
// Tests: native/test/data-stories.test.ts.
export const DEFAULT_CLEANUP_CONCURRENCY = 4;
export const MAX_CLEANUP_CONCURRENCY = 16;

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
  concurrency?: number;
  warn?: (message: string) => void;
}

// A record is expired when its expiresAt parses to a finite timestamp at or
// before now. Missing, empty or unparseable values are never treated as
// expired (and never eligible for deletion); an unparseable `now` also yields
// false rather than risking deleting active records.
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

function resolveConcurrency(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_CLEANUP_CONCURRENCY;
  return Math.max(1, Math.min(MAX_CLEANUP_CONCURRENCY, Math.floor(value)));
}

// Delete only expired records whose repo is the viewer's own. Entries in
// other repos, active records and records with unparseable expiry are left
// alone. Deletes run with bounded concurrency; failures are collected (and
// optionally warned about) but never thrown, so listing can continue and
// still return the active records.
export async function deleteExpiredStories({
  entries,
  viewerDid,
  now = Date.now(),
  deleteRecord,
  concurrency,
  warn,
}: DeleteExpiredStoriesOptions): Promise<StoryCleanupResult> {
  const eligible: Array<{ repo: string; rkey: string; expiresAt: string }> = [];
  for (const entry of entries) {
    if (!entry || entry.repo !== viewerDid) continue;
    if (!isExpiredStory(entry.expiresAt, now)) continue;
    eligible.push({
      repo: entry.repo,
      rkey: entry.rkey,
      expiresAt: entry.expiresAt as string,
    });
  }
  const outcomes: Array<{ ok: true } | { ok: false; message: string }> = new Array(eligible.length);
  const limit = resolveConcurrency(concurrency);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= eligible.length) return;
      const entry = eligible[index];
      if (!entry) return;
      try {
        await deleteRecord(entry);
        outcomes[index] = { ok: true };
      } catch (error) {
        outcomes[index] = { ok: false, message: errorMessage(error) };
      }
    }
  }

  const workerCount = Math.min(limit, eligible.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const errors: StoryCleanupError[] = [];
  let deleted = 0;
  for (let index = 0; index < eligible.length; index += 1) {
    const entry = eligible[index];
    const outcome = outcomes[index];
    if (!entry || !outcome) continue;
    if (outcome.ok) {
      deleted += 1;
      continue;
    }
    errors.push({ repo: entry.repo, rkey: entry.rkey, message: outcome.message });
    warn?.(`failed to delete expired story ${entry.repo}/${entry.rkey}: ${outcome.message}`);
  }
  return { deleted, failed: errors.length, errors };
}
