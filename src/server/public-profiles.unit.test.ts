import { describe, expect, it, vi } from 'vitest';
import {
  BoundedTtlCache,
  createPublicProfileService,
  extractHandleFromDidDocument,
  extractPdsEndpoint,
  mergePublicProfile,
  normalizeHandle,
  parseBlueskyProfileRecord,
  type ResolveDidFn,
} from './public-profiles';

const DID = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const DID_B = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const DID_C = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';
const PDS = 'https://pds.example';
const AVATAR_CID = 'bafkreif7yeehlme6jmawebx7h5oannf2zor45auq2chewt64ugwcu5piya';
const PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
    'base64',
  ),
);

function didDoc(did: string, handle: string, pds = PDS) {
  return {
    id: did,
    alsoKnownAs: [`at://${handle}`],
    service: [
      {
        id: `${did}#atproto_pds`,
        type: 'AtprotoPersonalDataServer',
        serviceEndpoint: pds,
      },
    ],
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function blobResponse(bytes: Uint8Array, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(bytes as unknown as BodyInit, {
    status,
    headers: { 'content-type': 'image/png', ...headers },
  });
}

describe('public profile parsing helpers', () => {
  it('normalizes and validates handles', () => {
    expect(normalizeHandle('Alice.Bsky.Social')).toBe('alice.bsky.social');
    expect(normalizeHandle('at://alice.test')).toBe('alice.test');
    expect(normalizeHandle('  alice.test  ')).toBe('alice.test');
    expect(normalizeHandle('singlelabel')).toBeUndefined();
    expect(normalizeHandle('bad..test')).toBeUndefined();
    expect(normalizeHandle('-bad.test')).toBeUndefined();
    expect(normalizeHandle('bad-.test')).toBeUndefined();
    expect(normalizeHandle('alice.test/path')).toBeUndefined();
    expect(normalizeHandle('did:plc:abc')).toBeUndefined();
    expect(normalizeHandle(123)).toBeUndefined();
    expect(normalizeHandle('')).toBeUndefined();
  });

  it('extracts the handle from DID document alsoKnownAs entries', () => {
    expect(
      extractHandleFromDidDocument({
        alsoKnownAs: ['https://example.com', 'at://bad..test', 'at://Alice.Test'],
      }),
    ).toBe('alice.test');
    expect(extractHandleFromDidDocument({ alsoKnownAs: [] })).toBeUndefined();
    expect(extractHandleFromDidDocument(null)).toBeUndefined();
    expect(extractHandleFromDidDocument({ alsoKnownAs: 'at://alice.test' })).toBeUndefined();
  });

  it('extracts the PDS service endpoint and enforces http policy', () => {
    const base = {
      service: [
        { id: `${DID}#atproto_pds`, type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example/' },
      ],
    };
    expect(extractPdsEndpoint(base)).toBe('https://pds.example');
    const httpDoc = {
      service: [
        { id: `${DID}#atproto_pds`, type: 'AtprotoPersonalDataServer', serviceEndpoint: 'http://127.0.0.1:1234' },
      ],
    };
    expect(extractPdsEndpoint(httpDoc)).toBeUndefined();
    expect(extractPdsEndpoint(httpDoc, true)).toBe('http://127.0.0.1:1234');
    expect(
      extractPdsEndpoint({
        service: [
          { id: `${DID}#atproto_pds`, type: ['Other', 'AtprotoPersonalDataServer'], serviceEndpoint: 'https://pds.example/base/' },
        ],
      }),
    ).toBe('https://pds.example/base');
    expect(
      extractPdsEndpoint({
        service: [
          { id: `${DID}#atproto_pds`, type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://user:pw@pds.example' },
        ],
      }),
    ).toBeUndefined();
    expect(
      extractPdsEndpoint({
        service: [
          { id: `${DID}#other`, type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' },
        ],
      }),
    ).toBeUndefined();
  });

  it('parses Bluesky profile records with validation', () => {
    const parsed = parseBlueskyProfileRecord({
      displayName: '  Alice\u0007 Bsky  ',
      avatar: {
        $type: 'blob',
        ref: { $link: AVATAR_CID },
        mimeType: 'image/png',
        size: 74,
      },
    });
    expect(parsed.displayName).toBe('Alice Bsky');
    expect(parsed.avatar).toEqual({ cid: AVATAR_CID, mimeType: 'image/png', size: 74 });

    expect(
      parseBlueskyProfileRecord({
        displayName: 'x'.repeat(300),
      }).displayName?.length,
    ).toBeLessThanOrEqual(64);

    expect(
      parseBlueskyProfileRecord({
        displayName: 'Bob',
        avatar: { ref: { $link: 'not-a-cid' }, mimeType: 'image/png', size: 10 },
      }).avatar,
    ).toBeUndefined();
    expect(
      parseBlueskyProfileRecord({
        displayName: 'Bob',
        avatar: { ref: { $link: AVATAR_CID }, mimeType: 'image/gif', size: 10 },
      }).avatar,
    ).toBeUndefined();
    expect(
      parseBlueskyProfileRecord({
        displayName: 'Bob',
        avatar: { ref: { $link: AVATAR_CID }, mimeType: 'image/png', size: 3 * 1024 * 1024 },
      }).avatar,
    ).toBeUndefined();
    expect(parseBlueskyProfileRecord({ displayName: '   ' }).displayName).toBeUndefined();
    expect(parseBlueskyProfileRecord(null)).toEqual({});
  });

  it('merges the space profile over the public Bluesky profile and falls back per field', () => {
    const merged = mergePublicProfile(
      {
        displayName: 'Space Alice',
        bio: 'Garden volunteer',
        avatar: { cid: AVATAR_CID, mimeType: 'image/png', size: 74 },
      },
      {
        handle: 'alice.test',
        displayName: 'Bluesky Alice',
        avatar: { cid: AVATAR_CID, mimeType: 'image/png', size: 74 },
      },
    );
    expect(merged).toEqual({
      displayName: 'Space Alice',
      bio: 'Garden volunteer',
      avatar: { cid: AVATAR_CID, mimeType: 'image/png', size: 74 },
      handle: 'alice.test',
    });

    // D42: a set space profile displayName/avatar win; the public profile is
    // the fallback when the space profile leaves a field unset.
    const spaceAvatar = { cid: AVATAR_CID, mimeType: 'image/png', size: 74 };
    const publicAvatar = { cid: 'bafyreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', mimeType: 'image/png', size: 75 };
    expect(
      mergePublicProfile(
        { displayName: 'Space Alice', avatar: spaceAvatar },
        { handle: 'alice.test', displayName: 'Bluesky Alice', avatar: publicAvatar },
      ),
    ).toEqual({
      displayName: 'Space Alice',
      avatar: spaceAvatar,
      handle: 'alice.test',
    });
    // Space-only profile (no public record) still shows and supplies bio.
    expect(
      mergePublicProfile({ displayName: 'Space Alice', bio: 'Garden volunteer' }, undefined),
    ).toEqual({ displayName: 'Space Alice', bio: 'Garden volunteer' });
    // Public-only profile (no space record) supplies displayName/avatar/handle.
    expect(
      mergePublicProfile(undefined, {
        handle: 'alice.test',
        displayName: 'Bluesky Alice',
        avatar: publicAvatar,
      }),
    ).toEqual({ displayName: 'Bluesky Alice', avatar: publicAvatar, handle: 'alice.test' });
    // Bio is always from the space profile; handle always from the identity.
    expect(
      mergePublicProfile(
        { displayName: 'Space Alice' },
        { handle: 'alice.test', displayName: 'Bluesky Alice' },
      ),
    ).toEqual({ displayName: 'Space Alice', handle: 'alice.test' });
    expect(mergePublicProfile({ displayName: 'Space Alice' }, { handle: 'alice.test' })).toEqual({
      displayName: 'Space Alice',
      handle: 'alice.test',
    });
    expect(mergePublicProfile(undefined, { handle: 'alice.test' })).toEqual({
      handle: 'alice.test',
    });
    expect(mergePublicProfile(undefined, {})).toBeUndefined();
    expect(mergePublicProfile(undefined, undefined)).toBeUndefined();
  });
});

describe('public profile service', () => {
  it('resolves handle + Bluesky profile once and caches the result', async () => {
    let now = 0;
    let resolverCalls = 0;
    let recordCalls = 0;
    const service = createPublicProfileService({
      now: () => now,
      resolveDid: async (did) => {
        resolverCalls += 1;
        return did === DID ? didDoc(did, 'alice.test') : null;
      },
      fetch: async (url) => {
        expect(url).toBe(
          `${PDS}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(DID)}` +
            `&collection=app.bsky.actor.profile&rkey=self`,
        );
        recordCalls += 1;
        return jsonResponse({
          value: {
            displayName: 'Alice Bsky',
            avatar: { ref: { $link: AVATAR_CID }, mimeType: 'image/png', size: 74 },
          },
        });
      },
    });

    const first = await service.lookup(DID);
    expect(first).toEqual({
      handle: 'alice.test',
      displayName: 'Alice Bsky',
      avatar: { cid: AVATAR_CID, mimeType: 'image/png', size: 74 },
    });
    const second = await service.lookup(DID);
    expect(second).toEqual(first);
    expect(resolverCalls).toBe(1);
    expect(recordCalls).toBe(1);

    now += 10 * 60_000 + 1;
    await service.lookup(DID);
    expect(resolverCalls).toBe(2);
    expect(recordCalls).toBe(2);
  });

  it('negative-caches a DID without a Bluesky profile and retries after the negative TTL', async () => {
    let now = 0;
    let resolverCalls = 0;
    let recordCalls = 0;
    const service = createPublicProfileService({
      now: () => now,
      resolveDid: async (did) => {
        resolverCalls += 1;
        return didDoc(did, 'bob.test');
      },
      fetch: async () => {
        recordCalls += 1;
        return jsonResponse({ error: 'RecordNotFound' }, 400);
      },
    });

    expect(await service.lookup(DID_B)).toEqual({ handle: 'bob.test' });
    expect(await service.lookup(DID_B)).toEqual({ handle: 'bob.test' });
    expect(resolverCalls).toBe(1);
    expect(recordCalls).toBe(1);

    now += 5 * 60_000 + 1;
    await service.lookup(DID_B);
    expect(resolverCalls).toBe(2);
    expect(recordCalls).toBe(2);
  });

  it('falls back on resolver failures and fetches with a short timeout', async () => {
    let now = 0;
    let resolverCalls = 0;
    const service = createPublicProfileService({
      now: () => now,
      timeoutMs: 25,
      resolveDid: async (did) => {
        resolverCalls += 1;
        if (did === DID_C) throw new Error('plc down');
        return didDoc(did, 'slow.test');
      },
      fetch: (url, init) => {
        if (url.includes('com.atproto.repo.getRecord')) {
          return new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          });
        }
        throw new Error('unexpected fetch');
      },
    });

    expect(await service.lookup(DID_C)).toEqual({});
    expect(await service.lookup(DID_C)).toEqual({});
    expect(resolverCalls).toBe(1);
    now += 60_000 + 1;
    await service.lookup(DID_C);
    expect(resolverCalls).toBe(2);

    // A PDS record fetch that hangs past timeoutMs degrades to the handle.
    expect(await service.lookup(DID)).toEqual({ handle: 'slow.test' });
    expect(await service.lookup(DID)).toEqual({ handle: 'slow.test' });
  });

  it('bounds the cache and evicts the oldest entry', async () => {
    const resolverCounts = new Map<string, number>();
    const service = createPublicProfileService({
      maxEntries: 2,
      resolveDid: async (did) => {
        resolverCounts.set(did, (resolverCounts.get(did) ?? 0) + 1);
        return didDoc(did, 'user.test');
      },
      fetch: async () => jsonResponse({ error: 'RecordNotFound' }, 404),
    });
    await service.lookup(DID);
    await service.lookup(DID_B);
    await service.lookup(DID_C);
    expect(resolverCounts.get(DID)).toBe(1);
    await service.lookup(DID); // evicted by DID/B/C
    expect(resolverCounts.get(DID)).toBe(2);
  });

  it('deduplicates lookupMany and supports an omitted DID document', async () => {
    let resolverCalls = 0;
    const service = createPublicProfileService({
      resolveDid: async (did) => {
        resolverCalls += 1;
        return did === DID ? didDoc(did, 'alice.test') : null;
      },
      fetch: async () => jsonResponse({ error: 'RecordNotFound' }, 404),
    });
    const result = await service.lookupMany([DID, DID, DID_B, DID_B]);
    expect(result.get(DID)).toEqual({ handle: 'alice.test' });
    expect(result.get(DID_B)).toEqual({});
    expect(resolverCalls).toBe(2);
  });

  it('serves avatar bytes through the PDS blob endpoint with validation and caching', async () => {
    let blobCalls = 0;
    const service = createPublicProfileService({
      resolveDid: async (did) => didDoc(did, 'alice.test'),
      fetch: async (url) => {
        if (url.includes('com.atproto.repo.getRecord')) {
          return jsonResponse({
            value: {
              displayName: 'Alice',
              avatar: { ref: { $link: AVATAR_CID }, mimeType: 'image/png', size: PNG.byteLength },
            },
          });
        }
        expect(url).toBe(
          `${PDS}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(DID)}` +
            `&cid=${encodeURIComponent(AVATAR_CID)}`,
        );
        blobCalls += 1;
        return blobResponse(PNG);
      },
    });

    const avatar = await service.getAvatar(DID);
    expect(avatar?.mimeType).toBe('image/png');
    expect(avatar?.version).toBe(AVATAR_CID);
    expect(Array.from(avatar?.data ?? [])).toEqual(Array.from(PNG));
    const again = await service.getAvatar(DID);
    expect(again?.version).toBe(AVATAR_CID);
    expect(blobCalls).toBe(1);
  });

  it('rejects non-image, oversized and missing avatar bytes', async () => {
    const makeService = (blob: () => Response, opts: Record<string, unknown> = {}) =>
      createPublicProfileService({
        ...opts,
        resolveDid: async (did) => didDoc(did, 'alice.test'),
        fetch: async (url) => {
          if (url.includes('com.atproto.repo.getRecord')) {
            return jsonResponse({
              value: {
                displayName: 'Alice',
                avatar: { ref: { $link: AVATAR_CID }, mimeType: 'image/png', size: 10 },
              },
            });
          }
          return blob();
        },
      });

    const notImage = makeService(() => blobResponse(new TextEncoder().encode('<html>no</html>')));
    expect(await notImage.getAvatar(DID)).toBeNull();

    const tooBig = makeService(() => blobResponse(PNG, 200, { 'content-length': String(3 * 1024 * 1024) }));
    expect(await tooBig.getAvatar(DID)).toBeNull();

    const missing = makeService(() => blobResponse(new Uint8Array(), 404));
    expect(await missing.getAvatar(DID)).toBeNull();

    // A DID without an avatar never calls the blob endpoint.
    let fetchCalls = 0;
    const noAvatar = createPublicProfileService({
      resolveDid: async (did) => didDoc(did, 'alice.test'),
      fetch: async (url) => {
        fetchCalls += 1;
        if (url.includes('com.atproto.repo.getRecord')) {
          return jsonResponse({ value: { displayName: 'Alice' } });
        }
        throw new Error('unexpected blob fetch');
      },
    });
    expect(await noAvatar.getAvatar(DID)).toBeNull();
    expect(fetchCalls).toBe(1);
  });

  it('exposes a bounded TTL cache directly', () => {
    let now = 0;
    const cache = new BoundedTtlCache<string>(2, () => now);
    cache.set('a', 'A', 10);
    cache.set('b', 'B', 10);
    expect(cache.get('a')).toBe('A');
    cache.set('c', 'C', 10);
    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBeUndefined();
    now += 11;
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('c')).toBeUndefined();
  });

  it('treats malformed DIDs as a cached miss without calling the resolver', async () => {
    let resolverCalls = 0;
    const resolveDid: ResolveDidFn = async () => {
      resolverCalls += 1;
      return null;
    };
    const service = createPublicProfileService({ resolveDid, fetch: async () => jsonResponse({}) });
    expect(await service.lookup('not-a-did')).toEqual({});
    expect(await service.lookup('not-a-did')).toEqual({});
    expect(resolverCalls).toBe(0);
  });

  it('blocks a private PDS endpoint on the default production lookup path', async () => {
    const globalFetch = vi.fn(async () => {
      throw new Error('global fetch must not be called for a private PDS');
    });
    vi.stubGlobal('fetch', globalFetch);
    try {
      const service = createPublicProfileService({
        resolveDid: async (did) => didDoc(did, 'local.test', 'https://127.0.0.1'),
      });
      expect(await service.lookup(DID)).toEqual({ handle: 'local.test' });
      expect(await service.getAvatar(DID)).toBeNull();
      expect(globalFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('cancels a stalled response body at the timeout', async () => {
    let cancelled = false;
    const service = createPublicProfileService({
      timeoutMs: 25,
      resolveDid: async (did) => didDoc(did, 'slowbody.test'),
      fetch: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{'));
            },
            cancel() {
              cancelled = true;
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    });
    expect(await service.lookup(DID)).toEqual({ handle: 'slowbody.test' });
    expect(cancelled).toBe(true);
  });

  it('does not follow a redirecting PDS response', async () => {
    const calls: string[] = [];
    const inits: Array<RequestInit | undefined> = [];
    const service = createPublicProfileService({
      resolveDid: async (did) => didDoc(did, 'redirect.test'),
      fetch: async (url, init) => {
        calls.push(url);
        inits.push(init);
        return new Response(null, {
          status: 302,
          headers: { location: 'https://127.0.0.1/private' },
        });
      },
    });
    expect(await service.lookup(DID)).toEqual({ handle: 'redirect.test' });
    expect(calls).toHaveLength(1);
    expect(inits).toHaveLength(1);
    expect(inits[0]?.redirect).toBeUndefined();
  });
});
