import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIST_LIMIT,
  MAX_LIST_LIMIT,
  buildProfileMap,
  collectPerRepo,
  compareEntries,
  decodeCursor,
  encodeCursor,
  mergeTimeline,
  mapBounded,
  paginate,
  resolveLimit,
  sortEntries,
  toListResult,
  withAuthor,
  type SortableListEntry,
} from './list';
import type { FeedItem, MediaItem, ProfileItem } from './space-view';


function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('condition was not reached');
}

function entry(
  repo: string,
  rkey: string,
  createdAt: string | undefined,
  kind: string = 'post',
): SortableListEntry {
  return { repo, rkey, kind, ...(createdAt !== undefined ? { createdAt } : {}) };
}

function post(repo: string, rkey: string, createdAt: string): FeedItem {
  return { kind: 'post', repo, rkey, text: `${repo}:${rkey}`, createdAt };
}

function media(repo: string, rkey: string, createdAt: string): MediaItem {
  return {
    kind: 'media',
    repo,
    rkey,
    blobs: [{ cid: `cid-${rkey}`, mimeType: 'image/png', size: 1 }],
    caption: rkey,
    createdAt,
  };
}

describe('list ordering', () => {
  it('sorts newest first by parsed createdAt and puts invalid/missing last', () => {
    const sorted = sortEntries([
      entry('did:plc:a', 'invalid', 'not-a-date'),
      entry('did:plc:a', 'old', '2026-12-17T08:00:00.000Z'),
      entry('did:plc:a', 'missing', undefined),
      entry('did:plc:a', 'newest', '2026-12-17T13:00:00.000Z'),
      entry('did:plc:a', 'offset', '2026-12-17T15:00:00+02:00'), // 13:00Z
    ]);

    expect(sorted.map((i) => i.rkey)).toEqual([
      'newest',
      'offset',
      'old',
      'invalid',
      'missing',
    ]);
  });

  it('tie-breaks identical timestamps deterministically by repo then rkey then kind', () => {
    const sorted = sortEntries([
      entry('did:plc:b', '1', '2026-12-17T10:00:00.000Z'),
      entry('did:plc:a', '2', '2026-12-17T10:00:00.000Z'),
      entry('did:plc:a', '1', '2026-12-17T10:00:00.000Z'),
      entry('did:plc:a', '1', '2026-12-17T10:00:00.000Z', 'media'),
    ]);

    expect(sorted.map((i) => `${i.repo}/${i.rkey}/${i.kind}`)).toEqual([
      'did:plc:a/1/media',
      'did:plc:a/1/post',
      'did:plc:a/2/post',
      'did:plc:b/1/post',
    ]);
    expect(compareEntries(sorted[0]!, sorted[0]!)).toBe(0);
  });

  it('merges posts and media into one interleaved timeline without mutating inputs', () => {
    const posts = [
      post('did:plc:a', 'p-old', '2026-12-17T08:00:00.000Z'),
      post('did:plc:a', 'p-new', '2026-12-17T12:00:00.000Z'),
    ];
    const images = [
      media('did:plc:b', 'm-mid', '2026-12-17T10:00:00.000Z'),
      media('did:plc:b', 'm-newest', '2026-12-17T13:00:00.000Z'),
    ];
    const before = posts.map((p) => p.rkey);

    const merged = mergeTimeline<FeedItem | MediaItem>(posts, images);

    expect(merged.map((i) => `${i.kind}:${i.rkey}`)).toEqual([
      'media:m-newest',
      'post:p-new',
      'media:m-mid',
      'post:p-old',
    ]);
    expect(posts.map((p) => p.rkey)).toEqual(before);
  });
});

describe('opaque cursor + pagination', () => {
  it('encodes a base64url cursor that round-trips the last item position', () => {
    const last = entry('did:plc:a', 'rkey1', '2026-12-17T10:00:00.000Z', 'media');
    const cursor = encodeCursor(last);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cursor).not.toContain('=');
    expect(decodeCursor(cursor)).toEqual(last);
  });

  it('pages limit 2 over identical timestamps without duplicates or skips', () => {
    const items = Array.from({ length: 5 }, (_, i) =>
      entry('did:plc:a', `r${i}`, '2026-12-17T10:00:00.000Z'),
    );
    const seen: string[] = [];
    const pageSizes: number[] = [];
    let cursor: string | undefined;
    let guard = 0;

    do {
      const page = paginate(sortEntries(items), {
        limit: 2,
        ...(cursor !== undefined ? { cursor } : {}),
      });
      pageSizes.push(page.items.length);
      seen.push(...page.items.map((i) => i.rkey));
      cursor = page.cursor;
      guard += 1;
    } while (cursor !== undefined && guard < 10);

    expect(pageSizes).toEqual([2, 2, 1]);
    expect(cursor).toBeUndefined();
    expect(seen).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
    expect(new Set(seen).size).toBe(5);
  });

  it('pages through interleaved posts/media with no duplicates or skips', () => {
    const items: (FeedItem | MediaItem)[] = [
      post('did:plc:a', 'p1', '2026-12-17T10:00:00.000Z'),
      media('did:plc:a', 'm1', '2026-12-17T10:00:00.000Z'),
      post('did:plc:b', 'p2', '2026-12-17T11:00:00.000Z'),
      media('did:plc:b', 'm2', '2026-12-17T09:00:00.000Z'),
      post('did:plc:a', 'p3', '2026-12-17T12:00:00.000Z'),
    ];
    const all = sortEntries(items).map((i) => `${i.kind}:${i.repo}/${i.rkey}`);
    const paged: string[] = [];
    let cursor: string | undefined;
    let pages = 0;

    do {
      const page = paginate(sortEntries(items), {
        limit: 2,
        ...(cursor !== undefined ? { cursor } : {}),
      });
      paged.push(...page.items.map((i) => `${i.kind}:${i.repo}/${i.rkey}`));
      cursor = page.cursor;
      pages += 1;
    } while (cursor !== undefined && pages < 10);

    expect(pages).toBe(3);
    expect(paged).toEqual(all);
    expect(new Set(paged).size).toBe(5);
  });

  it('throws Error("invalid cursor") for malformed cursors', () => {
    const badCursors = [
      'not-a-cursor',
      '',
      '!!!',
      Buffer.from('not json', 'utf8').toString('base64url'),
      Buffer.from('{}', 'utf8').toString('base64url'),
      Buffer.from(JSON.stringify({ v: 2, repo: 'did:plc:a', rkey: '1', createdAt: null }), 'utf8').toString('base64url'),
      Buffer.from(JSON.stringify({ v: 1, repo: 7, rkey: '1', createdAt: null }), 'utf8').toString('base64url'),
      Buffer.from(JSON.stringify({ v: 1, repo: 'did:plc:a', rkey: '1', createdAt: 5 }), 'utf8').toString('base64url'),
      Buffer.from('null', 'utf8').toString('base64url'),
    ];
    for (const bad of badCursors) {
      expect(() => decodeCursor(bad)).toThrow(new Error('invalid cursor'));
      expect(() => paginate([], { cursor: bad })).toThrow(new Error('invalid cursor'));
    }
  });

  it('uses default limit 50 and caps the limit at 100', () => {
    expect(DEFAULT_LIST_LIMIT).toBe(50);
    expect(MAX_LIST_LIMIT).toBe(100);
    expect(resolveLimit(undefined)).toBe(50);
    expect(resolveLimit(Number.NaN)).toBe(50);
    expect(resolveLimit(0)).toBe(1);
    expect(resolveLimit(500)).toBe(100);

    const sixty = Array.from({ length: 60 }, (_, i) =>
      entry('did:plc:a', `r${String(i).padStart(2, '0')}`, '2026-12-17T10:00:00.000Z'),
    );
    const defaultPage = paginate(sortEntries(sixty));
    expect(defaultPage.items).toHaveLength(50);
    expect(defaultPage.cursor).toBeDefined();

    const hundredTwenty = Array.from({ length: 120 }, (_, i) =>
      entry('did:plc:a', `r${String(i).padStart(3, '0')}`, '2026-12-17T10:00:00.000Z'),
    );
    const capped = paginate(sortEntries(hundredTwenty), { limit: 500 });
    expect(capped.items).toHaveLength(100);
    expect(capped.cursor).toBeDefined();
  });

  it('includes cursor only when more items exist and always includes errors', () => {
    const items = [
      entry('did:plc:a', '1', '2026-12-17T10:00:00.000Z'),
      entry('did:plc:a', '2', '2026-12-17T09:00:00.000Z'),
    ];
    const all = toListResult(items, { limit: 10 }, [{ repo: 'did:plc:b', message: 'nope' }]);
    expect(all.items.map((i) => i.rkey)).toEqual(['1', '2']);
    expect(all.cursor).toBeUndefined();
    expect(all.errors).toEqual([{ repo: 'did:plc:b', message: 'nope' }]);

    const partial = toListResult(items, { limit: 1 });
    expect(partial.items.map((i) => i.rkey)).toEqual(['1']);
    expect(partial.cursor).toBeTypeOf('string');
    expect(partial.errors).toEqual([]);
  });
});

describe('profile join helpers', () => {
  const profiles: ProfileItem[] = [
    { did: 'did:plc:a', rkey: 'self', displayName: 'Alice', bio: 'Gardener', updatedAt: '2026-12-14T12:00:00Z' },
    {
      did: 'did:plc:b',
      rkey: 'self',
      displayName: 'Bob',
      avatar: { cid: 'avatar-cid', mimeType: 'image/png', size: 10 },
      updatedAt: '2026-12-14T12:00:00Z',
    },
  ];

  it('maps profiles by DID and attaches author only when a profile exists', () => {
    const authors = buildProfileMap(profiles);
    const alice = withAuthor(post('did:plc:a', '1', '2026-12-17T10:00:00.000Z'), authors);
    expect(alice.author).toEqual({ displayName: 'Alice', bio: 'Gardener' });

    const bob = withAuthor(media('did:plc:b', '1', '2026-12-17T10:00:00.000Z'), authors);
    expect(bob.author?.avatar?.cid).toBe('avatar-cid');

    const unknown = withAuthor(post('did:plc:c', '1', '2026-12-17T10:00:00.000Z'), authors);
    expect(unknown.author).toBeUndefined();
  });
});

describe('per-repo failure collection', () => {
  it('records a failing repo and continues with the remaining repos', async () => {
    const errors = [{ repo: 'did:plc:existing', message: 'already failed' }];
    const collected: string[] = [];
    const repos = ['did:plc:a', 'did:plc:b', 'did:plc:c'];

    async function* read(repo: string): AsyncIterable<string> {
      if (repo === 'did:plc:b') throw new Error('boom');
      yield `${repo}:1`;
      yield `${repo}:2`;
    }

    await collectPerRepo(repos, read, (item, repo) => {
      collected.push(`${repo}=${item}`);
    }, errors);

    expect(collected).toEqual([
      'did:plc:a=did:plc:a:1',
      'did:plc:a=did:plc:a:2',
      'did:plc:c=did:plc:c:1',
      'did:plc:c=did:plc:c:2',
    ]);
    expect(errors).toEqual([
      { repo: 'did:plc:existing', message: 'already failed' },
      { repo: 'did:plc:b', message: 'boom' },
    ]);
  });
});


describe('bounded async list helpers', () => {
  it('mapBounded caps in-flight work and preserves input order after out-of-order completion', async () => {
    const gates = Array.from({ length: 8 }, () => deferred<void>());
    const started: number[] = [];
    const completed: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;

    const resultPromise = mapBounded([0, 1, 2, 3, 4, 5, 6, 7], 4, async (item, index) => {
      started.push(index);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await gates[index]!.promise;
      completed.push(index);
      inFlight -= 1;
      return `value-${item}`;
    });

    await waitUntil(() => started.length === 4);
    expect(started).toEqual([0, 1, 2, 3]);
    gates[3]!.resolve();
    gates[2]!.resolve();
    gates[1]!.resolve();
    gates[0]!.resolve();
    await waitUntil(() => started.length === 8);
    gates[7]!.resolve();
    gates[6]!.resolve();
    gates[5]!.resolve();
    gates[4]!.resolve();

    expect(await resultPromise).toEqual(Array.from({ length: 8 }, (_, i) => `value-${i}`));
    expect(maxInFlight).toBe(4);
    expect(completed.indexOf(3)).toBeLessThan(completed.indexOf(0));
    expect(inFlight).toBe(0);
  });

  it('mapBounded handles empty input without invoking the task', async () => {
    let calls = 0;
    await expect(mapBounded([], 4, async () => { calls += 1; return 1; })).resolves.toEqual([]);
    expect(calls).toBe(0);
  });

  it('mapBounded clamps non-positive limits to one worker', async () => {
    const gates = Array.from({ length: 3 }, () => deferred<void>());
    const started: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const resultPromise = mapBounded([0, 1, 2], 0, async (_item, index) => {
      started.push(index);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await gates[index]!.promise;
      inFlight -= 1;
      return index;
    });

    await waitUntil(() => started.length === 1);
    expect(started).toEqual([0]);
    gates[0]!.resolve();
    await waitUntil(() => started.length === 2);
    gates[1]!.resolve();
    await waitUntil(() => started.length === 3);
    gates[2]!.resolve();

    await expect(resultPromise).resolves.toEqual([0, 1, 2]);
    expect(maxInFlight).toBe(1);
  });

  it('mapBounded surfaces task rejections', async () => {
    const failure = new Error('worker failed');
    await expect(mapBounded([0, 1, 2, 3], 2, async (item) => {
      if (item === 2) throw failure;
      return item;
    })).rejects.toBe(failure);
  });

  it('collectPerRepo bounds reads and restores repo order for items and errors', async () => {
    const repos = Array.from({ length: 7 }, (_, index) => `did:plc:repo${index}`);
    const gates = Array.from({ length: repos.length }, () => deferred<void>());
    const started: number[] = [];
    const collected: string[] = [];
    const errors = [{ repo: 'did:plc:existing', message: 'already failed' }];
    let inFlight = 0;
    let maxInFlight = 0;

    async function* read(repo: string): AsyncIterable<string> {
      const index = repos.indexOf(repo);
      started.push(index);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await gates[index]!.promise;
        if (index === 1) throw new Error('repo one failed');
        if (index === 5) throw new Error('repo five failed');
        yield `${repo}:item`;
      } finally {
        inFlight -= 1;
      }
    }

    const resultPromise = collectPerRepo(
      repos,
      read,
      (item, repo) => { collected.push(`${repo}=${item}`); },
      errors,
      { concurrency: 4 },
    );

    await waitUntil(() => started.length === 4);
    expect(started).toEqual([0, 1, 2, 3]);
    gates[3]!.resolve();
    gates[2]!.resolve();
    gates[1]!.resolve();
    gates[0]!.resolve();
    await waitUntil(() => started.length === repos.length);
    gates[6]!.resolve();
    gates[5]!.resolve();
    gates[4]!.resolve();
    await resultPromise;

    expect(maxInFlight).toBe(4);
    expect(inFlight).toBe(0);
    expect(collected).toEqual([0, 2, 3, 4, 6].map((index) => `${repos[index]}=${repos[index]}:item`));
    expect(errors).toEqual([
      { repo: 'did:plc:existing', message: 'already failed' },
      { repo: repos[1], message: 'repo one failed' },
      { repo: repos[5], message: 'repo five failed' },
    ]);
  });
});
