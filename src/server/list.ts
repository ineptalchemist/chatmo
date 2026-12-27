// Pure list/timeline helpers shared by the real and fake SpaceView services:
// deterministic ordering, opaque cursors, page slicing, profile joining and
// per-repo failure collection. No OAuth/PDS imports so unit tests can exercise
// the contract directly (D15).
// Tests: list.unit.test.ts, list.properties.unit.test.ts.
import type {
  ListError,
  ListOptions,
  ListResult,
  ProfileItem,
  PublicProfile,
} from './space-view';

export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 100;
export const DEFAULT_BOUNDED_CONCURRENCY = 4;

export interface SortableListEntry {
  repo: string;
  rkey: string;
  kind?: string;
  createdAt?: string;
}

export interface ListCursor {
  createdAt?: string;
  repo: string;
  rkey: string;
  kind?: string;
}

// Lexicon datetime allows numeric offsets (±hh:mm), so compare parsed times,
// not raw strings. Unparseable/missing timestamps sort last (-Infinity).
export function timeValue(value: string | undefined): number {
  if (!value) return -Infinity;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? -Infinity : parsed;
}

function plainCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Newest first; invalid/missing createdAt last; deterministic tie-break on
// repo then rkey (and kind as a last resort). Never mutates the input.
export function compareEntries(a: SortableListEntry, b: SortableListEntry): number {
  const ta = timeValue(a.createdAt);
  const tb = timeValue(b.createdAt);
  if (ta !== tb) {
    if (ta === -Infinity) return 1;
    if (tb === -Infinity) return -1;
    return tb - ta;
  }
  const repo = plainCompare(a.repo, b.repo);
  if (repo !== 0) return repo;
  const rkey = plainCompare(a.rkey, b.rkey);
  if (rkey !== 0) return rkey;
  return plainCompare(a.kind ?? '', b.kind ?? '');
}

export function sortEntries<T extends SortableListEntry>(items: readonly T[]): T[] {
  return items.slice().sort(compareEntries);
}

// Shuffle/merge records from several collections (posts + media) into one
// newest-first timeline. Returns a new array.
export function mergeTimeline<T extends SortableListEntry>(
  ...groups: readonly (readonly T[])[]
): T[] {
  const merged: T[] = [];
  for (const group of groups) merged.push(...group);
  return sortEntries(merged);
}

export function resolveLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIST_LIMIT;
  return Math.max(1, Math.min(Math.floor(limit), MAX_LIST_LIMIT));
}

// The cursor is opaque to callers: base64url JSON of the last returned item's
// position. Keeping repo/rkey/kind alongside createdAt makes paging stable even
// when several items share the exact same timestamp (or when timestamps are
// missing, as on stories).
export function encodeCursor(entry: SortableListEntry): string {
  const payload = {
    v: 1,
    createdAt: entry.createdAt ?? null,
    repo: entry.repo,
    rkey: entry.rkey,
    ...(entry.kind !== undefined ? { kind: entry.kind } : {}),
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function invalidCursor(): Error {
  return new Error('invalid cursor');
}

export function decodeCursor(cursor: string): ListCursor {
  if (typeof cursor !== 'string' || cursor.length === 0 || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw invalidCursor();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalidCursor();
  const candidate = parsed as Record<string, unknown>;
  if (candidate.v !== 1 || typeof candidate.repo !== 'string' || typeof candidate.rkey !== 'string') {
    throw invalidCursor();
  }
  if (candidate.createdAt !== null && typeof candidate.createdAt !== 'string') {
    throw invalidCursor();
  }
  if (candidate.kind !== undefined && typeof candidate.kind !== 'string') throw invalidCursor();
  return {
    ...(candidate.createdAt !== null ? { createdAt: candidate.createdAt as string } : {}),
    repo: candidate.repo,
    rkey: candidate.rkey,
    ...(candidate.kind !== undefined ? { kind: candidate.kind as string } : {}),
  };
}

export interface PageResult<T> {
  items: T[];
  cursor?: string;
}

// Slice one page from an already sorted list. The cursor marks the last item of
// the previous page; the next page starts strictly after it in sort order, so
// identical timestamps neither duplicate nor drop items.
export function paginate<T extends SortableListEntry>(
  sorted: readonly T[],
  opts: ListOptions = {},
): PageResult<T> {
  const limit = resolveLimit(opts.limit);
  let start = 0;
  if (opts.cursor !== undefined) {
    const marker = decodeCursor(opts.cursor);
    start = sorted.findIndex((item) => compareEntries(marker, item) < 0);
    if (start === -1) start = sorted.length;
  }
  const items = sorted.slice(start, start + limit);
  const hasMore = start + items.length < sorted.length;
  const last = items[items.length - 1];
  return { items, ...(hasMore && last ? { cursor: encodeCursor(last) } : {}) };
}

// Sort, page and attach the list result envelope (errors included even when
// empty). `cursor` is present only when more items remain.
export function toListResult<T extends SortableListEntry>(
  items: readonly T[],
  opts: ListOptions = {},
  errors: ListError[] = [],
): ListResult<T> {
  const page = paginate(sortEntries(items), opts);
  return {
    items: page.items,
    ...(page.cursor !== undefined ? { cursor: page.cursor } : {}),
    errors,
  };
}

export function profileToPublicProfile(profile: ProfileItem): PublicProfile {
  return {
    ...(profile.displayName !== undefined ? { displayName: profile.displayName } : {}),
    ...(profile.bio !== undefined ? { bio: profile.bio } : {}),
    ...(profile.avatar !== undefined ? { avatar: { ...profile.avatar } } : {}),
  };
}

export function buildProfileMap(profiles: readonly ProfileItem[]): Map<string, PublicProfile> {
  const map = new Map<string, PublicProfile>();
  for (const profile of profiles) map.set(profile.did, profileToPublicProfile(profile));
  return map;
}

const emptyAuthorMap: ReadonlyMap<string, PublicProfile> = new Map();

export function withAuthor<T extends { repo: string }>(
  item: T,
  authors: ReadonlyMap<string, PublicProfile> = emptyAuthorMap,
): T & { author?: PublicProfile } {
  const author = authors.get(item.repo);
  if (!author) return { ...item };
  return {
    ...item,
    author: {
      ...author,
      ...(author.avatar !== undefined ? { avatar: { ...author.avatar } } : {}),
    },
  };
}

// Run async work with a bounded number of in-flight tasks. Results retain input
// order even when later tasks finish first.
export async function mapBounded<T, U>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<U>,
): Promise<U[]> {
  if (items.length === 0) return [];
  const concurrency = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 1;
  const results = new Array<U>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index] as T, index);
    }
  });
  await Promise.all(workers);
  return results;
}

function collectionError(error: unknown): string {
  const message =
    error instanceof Error && error.message
      ? error.message
      : String(error instanceof Error ? error.name : error);
  return message || 'failed to read records';
}

// Read one collection per repo. A failure in one repo is recorded in `errors`
// (repo + message) and does not stop the remaining repos or collections.
export async function collectPerRepo<T, R extends string = string>(
  repos: readonly R[],
  read: (repo: R) => AsyncIterable<T>,
  onItem: (item: T, repo: R) => void | Promise<void>,
  errors: ListError[],
  options: { concurrency?: number } = {},
): Promise<void> {
  const concurrency = options.concurrency ?? 1;
  if (!(concurrency > 1)) {
    for (const repo of repos) {
      try {
        for await (const item of read(repo)) {
          await onItem(item, repo);
        }
      } catch (error) {
        errors.push({ repo, message: collectionError(error) });
      }
    }
    return;
  }

  const results = await mapBounded(repos, concurrency, async (repo) => {
    const items: T[] = [];
    const repoErrors: ListError[] = [];
    try {
      for await (const item of read(repo)) items.push(item);
    } catch (error) {
      repoErrors.push({ repo, message: collectionError(error) });
    }
    return { items, errors: repoErrors };
  });
  for (let index = 0; index < results.length; index += 1) {
    const repo = repos[index] as R;
    const result = results[index];
    const repoErrors = [...result.errors];
    try {
      for (const item of result.items) await onItem(item, repo);
    } catch (error) {
      errors.push({ repo, message: collectionError(error) });
      continue;
    }
    errors.push(...repoErrors);
  }
}
