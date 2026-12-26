import { describe, expect, it } from 'vitest';
import {
  IdentityError,
  IdentityService,
  didDocumentUrl,
  isValidDidDocumentView,
  isValidPublicProfileView,
  parseDidDocument,
  parsePublicProfile,
  type DidDocumentView,
  type PublicProfileView,
} from '../src/data/identity';
import type { DeviceHandleResolver, FetchLike } from '../src/handle-resolver';

const ALICE = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const BOB = 'did:plc:bobbobbobbobbobbobbobbob';
const CAROL = 'did:plc:carolcarolcarolcarolcarol';
const ALICE_PDS = 'https://pds.alice.example';
const BOB_PDS = 'https://pds.bob.example';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

function didDoc(did: string, handle: string | null, pds: string | null) {
  return {
    id: did,
    alsoKnownAs: handle ? [`at://${handle}`, 'https://example.test/profile'] : [],
    service: pds
      ? [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: pds }]
      : [],
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

interface FetchRecord {
  url: string;
  init?: RequestInit;
}

function makeFetch(
  handler: (url: URL, init?: RequestInit) => Response | Promise<Response>,
): { fetch: FetchLike; calls: FetchRecord[] } {
  const calls: FetchRecord[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, ...(init ? { init } : {}) });
    return handler(new URL(url), init);
  };
  return { fetch, calls };
}

function aliceProfileRecord() {
  return {
    uri: `at://${ALICE}/app.bsky.actor.profile/self`,
    cid: 'bafyprofile',
    value: {
      $type: 'app.bsky.actor.profile',
      displayName: 'Alice',
      description: 'hello',
      avatar: {
        $type: 'blob',
        ref: { $link: 'bafyavatar' },
        mimeType: 'image/png',
        size: PNG.byteLength,
      },
    },
  };
}

describe('DID documents (D38)', () => {
  it('derives plc.directory and did:web document URLs', () => {
    expect(didDocumentUrl(ALICE)).toBe(`https://plc.directory/${ALICE}`);
    expect(didDocumentUrl('did:web:example.com')).toBe('https://example.com/.well-known/did.json');
    expect(didDocumentUrl('did:web:sub.example.com')).toBe(
      'https://sub.example.com/.well-known/did.json',
    );
    expect(didDocumentUrl('did:web:example.com:path:to')).toBe(
      'https://example.com/path/to/did.json',
    );
    expect(didDocumentUrl('did:web:example.com%3A8443')).toBe(
      'https://example.com:8443/.well-known/did.json',
    );
    expect(() => didDocumentUrl('not-a-did')).toThrow(IdentityError);
    expect(() => didDocumentUrl('did:key:z6Mk')).toThrow(
      expect.objectContaining({ code: 'unsupported_did_method' }),
    );
    expect(() => didDocumentUrl('did:plc:')).toThrow(IdentityError);
    expect(() => didDocumentUrl('did:web:')).toThrow(IdentityError);
  });

  it('parses handle and PDS out of a DID document', () => {
    const parsed = parseDidDocument(ALICE, didDoc(ALICE, 'alice.bsky.social', ALICE_PDS));
    expect(parsed).toEqual({
      did: ALICE,
      handle: 'alice.bsky.social',
      pdsUrl: ALICE_PDS,
      alsoKnownAs: ['at://alice.bsky.social', 'https://example.test/profile'],
    });

    const noPds = parseDidDocument(ALICE, {
      id: ALICE,
      alsoKnownAs: ['at://not a handle', 'at://Alice.Bsky.Social'],
      service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'http://insecure' }],
    });
    expect(noPds.handle).toBe('alice.bsky.social');
    expect(noPds.pdsUrl).toBeNull();

    const arrayType = parseDidDocument(ALICE, {
      id: ALICE,
      alsoKnownAs: [],
      service: [
        { id: 'did:example:other#atproto_pds', type: ['AtprotoPersonalDataServer'], serviceEndpoint: `${ALICE_PDS}/base/` },
      ],
    });
    expect(arrayType.pdsUrl).toBe(`${ALICE_PDS}/base`);

    expect(() => parseDidDocument(ALICE, null)).toThrow(IdentityError);
    expect(() => parseDidDocument(ALICE, { id: BOB })).toThrow(
      expect.objectContaining({ code: 'did_document_invalid' }),
    );
    expect(() => parseDidDocument(ALICE, { id: ALICE, alsoKnownAs: 'nope' })).toThrow(IdentityError);
  });

  it('shape-validates cached DID documents and profiles', () => {
    const doc: DidDocumentView = {
      did: ALICE,
      handle: 'alice.bsky.social',
      pdsUrl: ALICE_PDS,
      alsoKnownAs: [],
    };
    expect(isValidDidDocumentView(doc, ALICE)).toBe(true);
    expect(isValidDidDocumentView(doc, BOB)).toBe(false);
    expect(isValidDidDocumentView({ ...doc, handle: 'BAD HANDLE' }, ALICE)).toBe(false);
    expect(isValidDidDocumentView({ ...doc, pdsUrl: 'http://pds.example' }, ALICE)).toBe(false);
    expect(isValidDidDocumentView({ ...doc, alsoKnownAs: [42] }, ALICE)).toBe(false);

    const profile: PublicProfileView = {
      did: ALICE,
      displayName: 'Alice',
      description: null,
      avatarCid: 'bafy',
      avatarMimeType: 'image/png',
      avatarSize: 10,
    };
    expect(isValidPublicProfileView(profile, ALICE)).toBe(true);
    expect(isValidPublicProfileView(profile, BOB)).toBe(false);
    expect(isValidPublicProfileView({ ...profile, displayName: 42 }, ALICE)).toBe(false);
    expect(isValidPublicProfileView({ ...profile, avatarSize: '10' }, ALICE)).toBe(false);
  });
});

describe('IdentityService', () => {
  it('resolves handles on-device and never touches public.api.bsky.app', async () => {
    const { fetch, calls } = makeFetch((url) => {
      if (url.href === 'https://alice.bsky.social/.well-known/atproto-did') {
        return new Response(ALICE, { status: 200, headers: { 'content-type': 'text/plain' } });
      }
      if (url.href === `https://plc.directory/${ALICE}`) {
        return jsonResponse(didDoc(ALICE, 'alice.bsky.social', ALICE_PDS));
      }
      throw new Error(`unexpected fetch: ${url.href}`);
    });
    const identity = new IdentityService({ fetch, timeoutMs: 1000 });
    const resolved = await identity.resolveIdentity('@Alice.Bsky.Social');
    expect(resolved).toEqual({
      did: ALICE,
      handle: 'alice.bsky.social',
      pdsUrl: ALICE_PDS,
      alsoKnownAs: ['at://alice.bsky.social', 'https://example.test/profile'],
    });
    expect(calls.map((c) => c.url)).toEqual([
      'https://alice.bsky.social/.well-known/atproto-did',
      `https://plc.directory/${ALICE}`,
    ]);
    for (const call of calls) expect(call.url).not.toContain('public.api.bsky.app');
    await expect(identity.resolveHandle('not a handle')).rejects.toMatchObject({
      code: 'invalid_handle',
    });
  });

  it('uses an injected handle resolver for handle -> DID', async () => {
    const { fetch } = makeFetch((url) => {
      if (url.href === `https://plc.directory/${ALICE}`) {
        return jsonResponse(didDoc(ALICE, 'alice.bsky.social', ALICE_PDS));
      }
      throw new Error(`unexpected fetch: ${url.href}`);
    });
    const handleResolver: DeviceHandleResolver = {
      resolve: async () => ALICE,
      clearCache: () => {},
    };
    const identity = new IdentityService({ fetch, handleResolver });
    const resolved = await identity.resolveIdentity('alice.bsky.social');
    expect(resolved?.did).toBe(ALICE);
  });

  it('caches DID documents positively and negatively within bounds', async () => {
    const counts = new Map<string, number>();
    let missing = false;
    const { fetch } = makeFetch((url) => {
      const key = url.href;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const did = url.pathname.slice(1);
      if (missing) return jsonResponse({ error: 'NotFound' }, 404);
      return jsonResponse(didDoc(did, null, null));
    });
    const identity = new IdentityService({ fetch, maxCacheEntries: 2 });

    await identity.resolveDidDocument(ALICE);
    await identity.resolveDidDocument(ALICE);
    expect(counts.get(`https://plc.directory/${ALICE}`)).toBe(1);

    await identity.resolveDidDocument(BOB);
    await identity.resolveDidDocument(CAROL);
    // ALICE was the oldest and got evicted by the 2-entry bound.
    await identity.resolveDidDocument(ALICE);
    expect(counts.get(`https://plc.directory/${ALICE}`)).toBe(2);
    await identity.resolveDidDocument(CAROL);
    expect(counts.get(`https://plc.directory/${CAROL}`)).toBe(1);

    missing = true;
    expect(await identity.resolveDidDocument('did:plc:missingmissingmissing00')).toBeNull();
    const missingKey = 'https://plc.directory/did:plc:missingmissingmissing00';
    expect(counts.get(missingKey)).toBe(1);
    expect(await identity.resolveDidDocument('did:plc:missingmissingmissing00')).toBeNull();
    expect(counts.get(missingKey)).toBe(1);
    expect(await identity.resolveDidDocument('did:plc:missingmissingmissing00', { noCache: true })).toBeNull();
    expect(counts.get(missingKey)).toBe(2);
  });

  it('times out DID document fetches with a fixed identity error', async () => {
    const { fetch } = makeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    const identity = new IdentityService({ fetch, timeoutMs: 10 });
    await expect(identity.resolveDidDocument(ALICE)).rejects.toMatchObject({
      code: 'request_timeout',
    });
  });

  it('reads and caches the public app.bsky.actor.profile/self record via the PDS', async () => {
    const profileCalls: URL[] = [];
    const { fetch, calls } = makeFetch((url) => {
      if (url.href === `https://plc.directory/${ALICE}`) {
        return jsonResponse(didDoc(ALICE, 'alice.bsky.social', ALICE_PDS));
      }
      if (url.href.startsWith(`${ALICE_PDS}/xrpc/com.atproto.repo.getRecord`)) {
        profileCalls.push(url);
        return jsonResponse(aliceProfileRecord());
      }
      throw new Error(`unexpected fetch: ${url.href}`);
    });
    const identity = new IdentityService({ fetch });
    const profile = await identity.getPublicProfile(ALICE);
    expect(profile).toEqual({
      did: ALICE,
      displayName: 'Alice',
      description: 'hello',
      avatarCid: 'bafyavatar',
      avatarMimeType: 'image/png',
      avatarSize: PNG.byteLength,
    });
    expect(profileCalls).toHaveLength(1);
    const first = profileCalls[0];
    expect(first?.searchParams.get('repo')).toBe(ALICE);
    expect(first?.searchParams.get('collection')).toBe('app.bsky.actor.profile');
    expect(first?.searchParams.get('rkey')).toBe('self');

    await identity.getPublicProfile(ALICE);
    expect(profileCalls).toHaveLength(1);
    for (const call of calls) expect(call.url).not.toContain('public.api.bsky.app');
  });

  it('handles missing, malformed and failing public profiles', async () => {
    let mode: 'missing' | 'invalid' | 'fail' = 'missing';
    const calls: string[] = [];
    const { fetch } = makeFetch((url) => {
      calls.push(url.href);
      if (url.href === `https://plc.directory/${ALICE}`) {
        return jsonResponse(didDoc(ALICE, 'alice.bsky.social', ALICE_PDS));
      }
      if (url.href.startsWith(`${ALICE_PDS}/xrpc/com.atproto.repo.getRecord`)) {
        if (mode === 'missing') return jsonResponse({ error: 'RecordNotFound', message: 'no' }, 400);
        if (mode === 'invalid') return jsonResponse({ value: { displayName: 42 } });
        return jsonResponse({ error: 'InternalServerError' }, 500);
      }
      throw new Error(`unexpected fetch: ${url.href}`);
    });
    const identity = new IdentityService({ fetch });
    expect(await identity.getPublicProfile(ALICE)).toBeNull();
    const recordCallsAfterMissing = calls.filter((url) => url.includes('getRecord')).length;
    expect(await identity.getPublicProfile(ALICE)).toBeNull();
    expect(calls.filter((url) => url.includes('getRecord')).length).toBe(recordCallsAfterMissing);

    mode = 'invalid';
    await expect(identity.getPublicProfile(ALICE, { noCache: true })).rejects.toMatchObject({
      code: 'profile_invalid',
    });
    mode = 'fail';
    await expect(identity.getPublicProfile(ALICE, { noCache: true })).rejects.toMatchObject({
      code: 'profile_fetch_failed',
    });
  });

  it('bounds the public profile cache', async () => {
    const counts = new Map<string, number>();
    const { fetch } = makeFetch((url) => {
      if (url.href.startsWith('https://pds.shared.example/xrpc/com.atproto.repo.getRecord')) {
        const did = url.searchParams.get('repo') ?? '';
        counts.set(did, (counts.get(did) ?? 0) + 1);
        return jsonResponse({ value: { displayName: did } });
      }
      throw new Error(`unexpected fetch: ${url.href}`);
    });
    const identity = new IdentityService({ fetch, maxCacheEntries: 2 });
    const options = { pdsUrl: 'https://pds.shared.example' };
    await identity.getPublicProfile(ALICE, options);
    await identity.getPublicProfile(BOB, options);
    await identity.getPublicProfile(CAROL, options);
    await identity.getPublicProfile(ALICE, options);
    expect(counts.get(ALICE)).toBe(2);
    await identity.getPublicProfile(CAROL, options);
    expect(counts.get(CAROL)).toBe(1);
  });

  it('fetches avatar bytes with magic-byte sniffing and the 2 MiB cap', async () => {
    let avatarMode: 'ok' | 'gif' | 'big' | 'missing' = 'ok';
    const calls: string[] = [];
    const { fetch } = makeFetch((url) => {
      calls.push(url.href);
      if (url.href === `https://plc.directory/${ALICE}`) {
        return jsonResponse(didDoc(ALICE, 'alice.bsky.social', ALICE_PDS));
      }
      if (url.href.startsWith(`${ALICE_PDS}/xrpc/com.atproto.repo.getRecord`)) {
        return jsonResponse(aliceProfileRecord());
      }
      if (url.href.startsWith(`${ALICE_PDS}/xrpc/com.atproto.sync.getBlob`)) {
        if (avatarMode === 'missing') return jsonResponse({ error: 'BlobNotFound' }, 404);
        if (avatarMode === 'gif') return new Response(GIF, { status: 200 });
        if (avatarMode === 'big') return new Response(new Uint8Array(2 * 1024 * 1024 + 1), { status: 200 });
        return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      throw new Error(`unexpected fetch: ${url.href}`);
    });
    const identity = new IdentityService({ fetch });
    const avatar = await identity.getAvatarBytes(ALICE);
    expect(avatar?.cid).toBe('bafyavatar');
    expect(avatar?.mimeType).toBe('image/png');
    expect(avatar?.bytes).toEqual(PNG);
    const blobUrl = calls.find((url) => url.includes('sync.getBlob'));
    expect(blobUrl).toContain(`did=${encodeURIComponent(ALICE)}`);
    expect(blobUrl).toContain('cid=bafyavatar');
    for (const url of calls) expect(url).not.toContain('public.api.bsky.app');

    avatarMode = 'gif';
    await expect(identity.getAvatarBytes(ALICE)).rejects.toMatchObject({
      code: 'avatar_not_image',
    });
    avatarMode = 'big';
    await expect(identity.getAvatarBytes(ALICE)).rejects.toMatchObject({
      code: 'avatar_too_large',
    });
    avatarMode = 'missing';
    expect(await identity.getAvatarBytes(ALICE)).toBeNull();

    const declaredTooLarge = makeFetch((url) => {
      if (url.href.startsWith(`${ALICE_PDS}/xrpc/com.atproto.sync.getBlob`)) {
        return new Response(PNG, {
          status: 200,
          headers: { 'content-length': String(2 * 1024 * 1024 + 1) },
        });
      }
      throw new Error(`unexpected fetch: ${url.href}`);
    });
    const capped = new IdentityService({ fetch: declaredTooLarge.fetch });
    await expect(
      capped.getAvatarBytes(ALICE, { pdsUrl: ALICE_PDS, cid: 'bafyavatar' }),
    ).rejects.toMatchObject({ code: 'avatar_too_large' });
  });

  it('parses public profile records and rejects malformed ones', () => {
    const parsed = parsePublicProfile(ALICE, aliceProfileRecord().value);
    expect(parsed.displayName).toBe('Alice');
    expect(parsed.avatarCid).toBe('bafyavatar');
    const noAvatar = parsePublicProfile(ALICE, { displayName: '' });
    expect(noAvatar.displayName).toBeNull();
    expect(noAvatar.avatarCid).toBeNull();
    expect(() => parsePublicProfile(ALICE, null)).toThrow(IdentityError);
    expect(() => parsePublicProfile(ALICE, { displayName: 42 })).toThrow(IdentityError);
  });
});
