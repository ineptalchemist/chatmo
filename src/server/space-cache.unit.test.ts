import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemberspacePolicyManager, SpaceClient, SpaceManager } from '@atproto/lex-space';
import { FriendLocalStateStore } from './friend-local-state';
import { LegacyFriendsStore } from './legacy-friends';
import { encodeHomePayload, encodeMessagePayload, encodeProfilePayload, encodeStoryCommentPayload, encodeStoryPayload } from './payload';
import { runWithRequestContext } from './request-context';
import { RendezvousStore } from './rendezvous';
import { createSpaceService, directSpaceUriFor, pairDirectKey } from './space';

const cacheMocks = vi.hoisted(() => ({
  credential: vi.fn(() => vi.fn(async () => ({ needsRenewal: false }))),
}));

vi.mock('@atproto/lex-space', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@atproto/lex-space')>()),
  buildSpaceCredentialProvider: cacheMocks.credential,
}));

const UPLOAD_CID = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';

const ALICE = 'did:plc:cachealice111111111111111111';
const BOB = 'did:plc:cachebob22222222222222222222';
const CAROL = 'did:plc:cachecarol333333333333333333';
const DIDS = [ALICE, BOB, CAROL] as const;
const directCollection = 'space.chatmo.message';
const memberCollection = 'space.chatmo.member';
const profileCollection = 'space.chatmo.profile';
const homeCollection = 'space.chatmo.home';
const storyCollection = 'space.chatmo.story';
const storyCommentCollection = 'space.chatmo.storyComment';
const openDbs: DatabaseSync[] = [];

function blob(cid = 'bafycache') {
  return { $type: 'blob' as const, ref: { $link: cid }, mimeType: 'image/png', size: 4 };
}

function memberRecord(subject: string) {
  return {
    $type: memberCollection,
    subject,
    role: 'friend',
    addedAt: '2026-01-01T00:00:00.000Z',
  };
}

interface MessageRecord {
  rkey: string;
  cid: string;
  text: string;
  createdAt: string;
}

interface StoryRecord {
  rkey: string;
  cid: string;
  text?: string;
  createdAt: string;
  expiresAt: string;
}

interface StoryCommentRecord { rkey: string; cid?: string; storyUri: string; storyCid?: string; text?: string; createdAt?: string; expiresAt?: string; }

interface CacheFixtureOptions {
  mutual?: boolean | ((viewer: string, other: string) => boolean);
  now?: { value: number };
  readCacheTtlMs?: number;
  failStoryCommentsFor?: (actor: string, owner: string, repo: string) => boolean;
}

function setupCacheService(options: CacheFixtureOptions = {}) {
  const now = options.now ?? { value: Date.UTC(2026, 0, 1) };
  const mutual = options.mutual ?? true;
  const members = new Map<string, Set<string>>(
    DIDS.map((did) => [did, new Set<string>()]),
  );
  const rosters = new Map<string, Set<string>>(
    DIDS.map((did) => [did, new Set<string>()]),
  );
  members.set(ALICE, new Set([BOB, CAROL]));
  members.set(BOB, new Set([ALICE, CAROL]));
  members.set(CAROL, new Set([ALICE, BOB]));
  rosters.set(ALICE, new Set([BOB, CAROL]));
  rosters.set(BOB, new Set([ALICE, CAROL]));
  rosters.set(CAROL, new Set([ALICE, BOB]));

  const profiles = new Map<string, { displayName: string; bio?: string }>();
  for (const viewer of DIDS) {
    for (const subject of DIDS) {
      profiles.set(`${viewer}\0${subject}`, {
        displayName: viewer === subject ? subject : `${viewer === ALICE ? 'Alice' : viewer === BOB ? 'Bob' : 'Carol'} sees ${subject === ALICE ? 'Alice' : subject === BOB ? 'Bob' : 'Carol'}`,
      });
    }
  }
  const homes = new Map<string, { headline?: string }>(DIDS.map((did) => [did, { headline: `${did}-home` }]));
  const stories = new Map<string, StoryRecord[]>(
    DIDS.map((did) => [did, [{
      rkey: `${did}-story`,
      cid: `${did}-story-cid`,
      text: `${did} story`,
      createdAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
    }]]),
  );
  const storyComments = new Map<string, StoryCommentRecord[]>();
  const messages = new Map<string, MessageRecord[]>();
  messages.set(`${ALICE}\0${CAROL}`, [{
    rkey: 'alice-carol-1', cid: 'cid-ac', text: 'alice to carol', createdAt: '2026-01-01T01:00:00.000Z',
  }]);
  messages.set(`${BOB}\0${CAROL}`, [{
    rkey: 'bob-carol-1', cid: 'cid-bc', text: 'bob to carol', createdAt: '2026-01-01T02:00:00.000Z',
  }]);
  messages.set(`${CAROL}\0${ALICE}`, [{
    rkey: 'carol-alice-1', cid: 'cid-ca', text: 'carol to alice', createdAt: '2026-01-01T03:00:00.000Z',
  }]);
  messages.set(`${CAROL}\0${BOB}`, [{
    rkey: 'carol-bob-1', cid: 'cid-cb', text: 'carol to bob', createdAt: '2026-01-01T04:00:00.000Z',
  }]);
  messages.set(`${ALICE}\0${BOB}`, [{
    rkey: 'alice-bob-1', cid: 'cid-ab', text: 'alice to bob', createdAt: '2026-01-01T05:00:00.000Z',
  }]);
  const directMembers = new Map<string, Set<string>>();
  for (const author of DIDS) {
    for (const peer of DIDS) {
      if (author !== peer) directMembers.set(directSpaceUriFor(author, peer), new Set([peer]));
    }
  }

  const counts = {
    restores: new Map<string, number>(),
    rosters: new Map<string, number>(),
    members: new Map<string, number>(),
    profiles: new Map<string, number>(),
    homes: new Map<string, number>(),
    stories: new Map<string, number>(),
    directLists: new Map<string, number>(),
    directGets: new Map<string, number>(),
    publicProfiles: 0,
    storyCommentLists: new Map<string, number>(),
    storyCommentCreates: 0,
  };
  const increment = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  const ownerOf = (ref: unknown) => /^at:space\/([^/]+)\//.exec(String(ref))?.[1] ?? '';
  const credentials = new Map<string, (space: unknown) => Promise<unknown>>();

  const makeSpace = (_schema: unknown, ref: unknown, clientOptions: { agent: { did: string }; credentialProvider?: (space: unknown) => Promise<unknown> }) => {
    const uri = String(ref);
    const owner = ownerOf(ref);
    const actor = clientOptions.agent.did;
    const direct = uri.includes('/space.chatmo.direct/');
    const spaceRef = { toString: () => uri, spaceDid: owner };
    if (clientOptions.credentialProvider) credentials.set(`${actor}\0${uri}`, clientOptions.credentialProvider);
    return {
      ref: spaceRef,
      async authorize() {},
      async *writers() { return; },
      async *listAll(collection: string, params: { repo?: string } = {}) {
        const repo = params.repo ?? actor;
        if (clientOptions.credentialProvider) await clientOptions.credentialProvider(spaceRef);
        if (collection === memberCollection) {
          increment(counts.rosters, `${actor}\0${owner}`);
          for (const subject of rosters.get(owner) ?? []) {
            yield { valid: true, rkey: subject, value: memberRecord(subject) };
          }
        } else if (collection === profileCollection) {
          increment(counts.profiles, `${actor}\0${owner}\0${repo}`);
          const profile = profiles.get(`${owner}\0${repo}`);
          if (profile) yield {
            valid: true,
            rkey: 'self',
            value: {
              $type: profileCollection,
              updatedAt: '2026-01-01T00:00:00.000Z',
              payload: encodeProfilePayload(profile),
            },
          };
        } else if (collection === homeCollection) {
          increment(counts.homes, `${actor}\0${owner}`);
          const home = homes.get(owner);
          if (home) yield {
            valid: true,
            rkey: 'self',
            value: {
              $type: homeCollection,
              updatedAt: '2026-01-01T00:00:00.000Z',
              payload: encodeHomePayload(home),
            },
          };
        } else if (collection === storyCommentCollection) {
          increment(counts.storyCommentLists, `${actor}\0${owner}\0${repo}`);
          if (options.failStoryCommentsFor?.(actor, owner, repo)) throw new Error('comment read failed');
          for (const item of storyComments.get(`${owner}\0${repo}`) ?? []) yield {
            valid: true,
            rkey: item.rkey,
            cid: item.cid,
            value: {
              $type: storyCommentCollection,
              story: { uri: item.storyUri, ...(item.storyCid ? { cid: item.storyCid } : {}) },
              createdAt: item.createdAt ?? '2099-01-01T00:00:00.000Z',
              expiresAt: item.expiresAt ?? '2099-01-01T00:00:00.000Z',
              payload: item.text === undefined ? '' : encodeStoryCommentPayload({ text: item.text }),
            },
          };
        } else if (collection === storyCollection) {
          increment(counts.stories, `${actor}\0${owner}`);
          for (const item of stories.get(owner) ?? []) yield {
            valid: true,
            rkey: item.rkey,
            cid: item.cid,
            value: {
              $type: storyCollection,
              createdAt: item.createdAt,
              expiresAt: item.expiresAt,
              image: blob(`${item.cid}-image`),
              payload: encodeStoryPayload(item.text === undefined ? {} : { text: item.text }),
            },
          };
        }
      },
      async list(collection: string, params: { repo?: string }) {
        expect(collection).toBe(directCollection);
        expect(direct).toBe(true);
        const repo = params.repo ?? owner;
        increment(counts.directLists, `${actor}\0${uri}\0${repo}`);
        const peer = DIDS.find((candidate) => directSpaceUriFor(owner, candidate) === uri);
        const items = peer ? messages.get(`${repo}\0${peer}`) ?? [] : [];
        return {
          records: items.map((item) => ({
            valid: true,
            rkey: item.rkey,
            cid: item.cid,
            value: {
              $type: directCollection,
              createdAt: item.createdAt,
              payload: encodeMessagePayload({ text: item.text }),
            },
          })),
        };
      },
      async put(record: unknown, params: { rkey: string }) {
        const value = record as { $type?: string; subject?: string; payload?: string };
        if (value.$type === memberCollection && value.subject) {
          rosters.get(owner)?.add(value.subject);
        } else if (value.$type === profileCollection) {
          const decoded = JSON.parse(value.payload ?? '{}') as { displayName: string; bio?: string };
          profiles.set(`${owner}\0${actor}`, decoded);
        } else if (value.$type === homeCollection) {
          homes.set(owner, JSON.parse(value.payload ?? '{}') as { headline?: string });
        }
        return { uri: `${uri}/${actor}/${value.$type ?? 'record'}/${params.rkey}` };
      },
      async delete(collection: string, params: { rkey: string }) {
        if (collection === memberCollection) rosters.get(owner)?.delete(params.rkey);
        if (collection === homeCollection) homes.delete(owner);
        if (collection === storyCollection) {
          const index = (stories.get(owner) ?? []).findIndex((item) => item.rkey === params.rkey);
          if (index >= 0) stories.get(owner)!.splice(index, 1);
          else throw Object.assign(new Error('missing'), { error: 'RecordNotFound' });
        }
        if (collection === storyCommentCollection) {
          const key = `${owner}\0${actor}`;
          storyComments.set(key, (storyComments.get(key) ?? []).filter((item) => item.rkey !== params.rkey));
        }
        if (collection === directCollection) {
          const peer = DIDS.find((candidate) => directSpaceUriFor(owner, candidate) === uri);
          if (peer) messages.set(`${owner}\0${peer}`, (messages.get(`${owner}\0${peer}`) ?? []).filter((item) => item.rkey !== params.rkey));
        }
      },
      async create(record: unknown, createParams?: { rkey?: string }) {
        const value = record as { $type?: string; payload?: string; createdAt?: string; expiresAt?: string };
        const rkey = createParams?.rkey ?? `${owner}-${Date.now()}-${Math.random()}`;
        if (value.$type === storyCollection) {
          const decoded = JSON.parse(value.payload ?? '{}') as { text?: string };
          const list = stories.get(owner) ?? [];
          list.push({ rkey, cid: `cid-${rkey}`, createdAt: value.createdAt!, expiresAt: value.expiresAt!, ...(decoded.text === undefined ? {} : { text: decoded.text }) });
          stories.set(owner, list);
        } else if (value.$type === storyCommentCollection) {
          const decoded = JSON.parse(value.payload ?? '{}') as { text: string };
          const storyRef = value as unknown as { story: { uri: string; cid: string } };
          const list = storyComments.get(`${owner}\0${actor}`) ?? [];
          if (list.some((item) => item.rkey === rkey)) throw Object.assign(new Error('exists'), { error: 'RecordAlreadyExists' });
          list.push({ rkey, cid: `cid-${rkey}`, storyUri: storyRef.story.uri, storyCid: storyRef.story.cid, text: decoded.text, createdAt: value.createdAt!, expiresAt: value.expiresAt! });
          storyComments.set(`${owner}\0${actor}`, list);
          counts.storyCommentCreates += 1;
        } else if (value.$type === directCollection) {
          const peer = DIDS.find((candidate) => directSpaceUriFor(owner, candidate) === uri);
          if (peer) {
            const decoded = JSON.parse(value.payload ?? '{}') as { text: string };
            const list = messages.get(`${owner}\0${peer}`) ?? [];
            list.push({ rkey, cid: `cid-${rkey}`, text: decoded.text, createdAt: value.createdAt! });
            messages.set(`${owner}\0${peer}`, list);
          }
        }
        return { uri: `${uri}/${actor}/${value.$type ?? 'record'}/${rkey}`, cid: `cid-${rkey}` };
      },
      async get(collection: string, params: { repo: string; rkey: string }) {
        if (collection === storyCollection) {
          const item = (stories.get(owner) ?? []).find((entry) => entry.rkey === params.rkey);
          if (!item) throw Object.assign(new Error('missing'), { error: 'RecordNotFound' });
          return {
            uri: `${uri}/${params.repo}/${storyCollection}/${params.rkey}`,
            cid: item.cid,
            value: { expiresAt: item.expiresAt },
          };
        }
        if (collection === storyCommentCollection) {
          const item = (storyComments.get(`${owner}\0${params.repo}`) ?? []).find((entry) => entry.rkey === params.rkey);
          if (!item) throw Object.assign(new Error('missing'), { error: 'RecordNotFound' });
          return {
            uri: `${uri}/${params.repo}/${storyCommentCollection}/${params.rkey}`,
            cid: item.cid,
            value: {
              $type: storyCommentCollection,
              story: { uri: item.storyUri, ...(item.storyCid ? { cid: item.storyCid } : {}) },
              createdAt: item.createdAt ?? '2099-01-01T00:00:00.000Z',
              expiresAt: item.expiresAt ?? '2099-01-01T00:00:00.000Z',
              payload: item.text === undefined ? '' : encodeStoryCommentPayload({ text: item.text }),
            },
          };
        }
        if (collection === directCollection) {
          const peer = DIDS.find((candidate) => directSpaceUriFor(owner, candidate) === uri);
          const item = peer
            ? (messages.get(`${params.repo}\0${peer}`) ?? []).find((entry) => entry.rkey === params.rkey)
            : undefined;
          if (!item) throw Object.assign(new Error('missing'), { error: 'RecordNotFound' });
          return {
            uri: `${uri}/${params.repo}/${directCollection}/${params.rkey}`,
            cid: item.cid,
            value: {
              $type: directCollection,
              createdAt: item.createdAt,
              payload: encodeMessagePayload({ text: item.text }),
            },
          };
        }
        throw Object.assign(new Error('missing'), { error: 'RecordNotFound' });
      },
    } as never;
  };

  vi.spyOn(SpaceClient, 'openSpace').mockImplementation(makeSpace as never);
  vi.spyOn(SpaceClient, 'createSpace').mockImplementation(async (agent, schema, options) => {
    const actor = (agent as { did: string }).did;
    const peer = DIDS.find((did) => did !== actor && pairDirectKey(actor, did) === options.skey);
    if (!peer) throw new Error('unknown direct pair');
    return makeSpace(schema, directSpaceUriFor(actor, peer), { agent } as never) as never;
  });
  vi.spyOn(SpaceManager, 'open').mockImplementation(async (agent, ref) => {
    const actor = (agent as { did: string }).did;
    const uri = String(ref);
    const owner = ownerOf(ref);
    const direct = uri.includes('/space.chatmo.direct/');
    const manager = Object.create(MemberspacePolicyManager.prototype);
    manager.members = async function* () {
      increment(counts.members, `${actor}\0${uri}`);
      const values = direct ? directMembers.get(uri) ?? new Set<string>() : members.get(owner) ?? new Set<string>();
      for (const did of values) yield { did, read: true, write: !direct };
    };
    manager.getMembers = async () => {
      increment(counts.directGets, `${actor}\0${uri}`);
      return [...(directMembers.get(uri) ?? [])].map((did) => ({ did }));
    };
    manager.putMembers = async (entries: { did: string }[]) => {
      const target = direct
        ? (directMembers.get(uri) ?? new Set<string>())
        : (members.get(owner) ?? new Set<string>());
      for (const entry of entries) target.add(entry.did);
      if (direct) directMembers.set(uri, target);
      else members.set(owner, target);
    };
    manager.removeMembers = async (dids: string[]) => {
      const target = direct ? directMembers.get(uri) : members.get(owner);
      for (const did of dids) target?.delete(did);
    };
    return manager;
  });

  const rendezvousDb = new DatabaseSync(':memory:');
  const localDb = new DatabaseSync(':memory:');
  const legacyDb = new DatabaseSync(':memory:');
  openDbs.push(rendezvousDb, localDb, legacyDb);
  const local = new FriendLocalStateStore({ db: localDb });
  const verifier = vi.fn(async (viewerDid: string, otherDid: string) => {
    const allowed = typeof mutual === 'function' ? mutual(viewerDid, otherDid) : mutual;
    return {
      self: false,
      mutual: allowed,
      hidden: !allowed,
      ownHalf: allowed,
      otherHalf: allowed,
      reason: allowed ? 'verified' as const : 'other-roster-lacks-viewer' as const,
    };
  });
  const service = createSpaceService({
    getOAuthClient: async () => ({
      restore: async (did: string) => {
        increment(counts.restores, did);
        return {
          did,
          fetchHandler: async (request: Request | string) => new Response(JSON.stringify((typeof request === 'string' ? request : request.url).includes('uploadBlob') ? { blob: { $type: 'blob', ref: { $link: UPLOAD_CID }, mimeType: 'image/png', size: 8 } } : {
            spaces: [
              { space: `at:space/${did}/space.chatmo.community/self` },
              ...DIDS.filter((peer) => peer !== did).map((peer) => ({ space: directSpaceUriFor(did, peer) })),
            ],
          }), { headers: { 'content-type': 'application/json' } }),
        };
      },
    }) as never,
    rendezvousStore: new RendezvousStore({ db: rendezvousDb, now: () => now.value }),
    friendLocalState: local,
    legacyFriends: new LegacyFriendsStore({ db: legacyDb }),
    publicProfiles: { lookupMany: async (dids: string[]) => {
      counts.publicProfiles += 1;
      return new Map(dids.map((did) => [did, { did, displayName: did, handle: `${did}.test` }]));
    } } as never,
    mutualVerifier: verifier,
    now: () => now.value,
    ...(options.readCacheTtlMs === undefined ? {} : { readCacheTtlMs: options.readCacheTtlMs }),
  });

  const requestService = new Proxy(service, {
    get(target, key, receiver) {
      if (key === 'clearViewerCaches') return Reflect.get(target, key, receiver);
      const value = Reflect.get(target, key, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => runWithRequestContext(async () =>
        (value as (...callArgs: unknown[]) => unknown).apply(target, args),
      );
    },
  });
  return { service: requestService, state: { members, rosters, profiles, homes, stories, storyComments, messages, local, credentials }, counts, now, verifier };
}

function count(map: Map<string, number>, prefix = '') {
  return [...map].filter(([key]) => key.startsWith(prefix)).reduce((total, [, value]) => total + value, 0);
}

afterEach(() => {
  vi.restoreAllMocks();
  cacheMocks.credential.mockClear();
  while (openDbs.length > 0) openDbs.pop()?.close();
});

describe('space process read caches', () => {
  it('caches story comments and invalidates after writes, deletion, and unfriends', async () => {
    const { service, state, counts } = setupCacheService({ readCacheTtlMs: 10_000 });
    const story = state.stories.get(ALICE)![0]!;
    const ref = { uri: `at:space/${ALICE}/space.chatmo.community/self/${ALICE}/${storyCollection}/${story.rkey}`, cid: story.cid };
    state.storyComments.set(`${ALICE}\0${ALICE}`, [{ rkey: 'comment-1', cid: 'comment-cid-1', storyUri: ref.uri, storyCid: ref.cid, text: 'hello', createdAt: '2026-01-01T01:00:00.000Z', expiresAt: story.expiresAt }]);
    await service.listStoryComments(ALICE, ref);
    await service.listStoryComments(ALICE, ref);
    const cachedReads = count(counts.storyCommentLists, `${ALICE}\0${ALICE}`);
    expect(cachedReads).toBe(4);
    expect(count(counts.storyCommentLists, `${ALICE}\0${ALICE}\0${BOB}`)).toBe(1);
    await service.createStoryComment(ALICE, ref, 'new comment', 'submission-comment');
    await service.listStoryComments(ALICE, ref);
    expect(count(counts.storyCommentLists, `${ALICE}\0${ALICE}`)).toBeGreaterThan(cachedReads);
    const beforeDelete = count(counts.storyCommentLists, `${ALICE}\0${ALICE}`);
    await service.deleteStory(ALICE, story.rkey);
    state.stories.set(ALICE, [story]);
    await service.listStoryComments(ALICE, ref);
    expect(count(counts.storyCommentLists, `${ALICE}\0${ALICE}`)).toBeGreaterThan(beforeDelete);
    await service.listStoryComments(ALICE, ref);
    const beforeUnfriend = count(counts.storyCommentLists, `${ALICE}\0${ALICE}`);
    await service.unfriend(ALICE, BOB);
    await service.listStoryComments(ALICE, ref);
    expect(count(counts.storyCommentLists, `${ALICE}\0${ALICE}`)).toBeGreaterThan(beforeUnfriend);
  });

  it('cleans an own expired comment added after a cached read', async () => {
    const { service, state } = setupCacheService({ readCacheTtlMs: 10_000 });
    const story = state.stories.get(ALICE)![0]!;
    const ref = { uri: `at:space/${ALICE}/space.chatmo.community/self/${ALICE}/${storyCollection}/${story.rkey}`, cid: story.cid };
    await service.listStoryComments(ALICE, ref);
    state.storyComments.set(`${ALICE}\0${ALICE}`, [{ rkey: 'expired-after-cache', cid: 'expired-cid', storyUri: ref.uri, storyCid: ref.cid, text: 'old', createdAt: '2020-01-01T00:00:00.000Z', expiresAt: '2020-01-02T00:00:00.000Z' }]);
    expect((await service.listStoryComments(ALICE, ref)).items).toEqual([]);
    expect(state.storyComments.get(`${ALICE}\0${ALICE}`)).toEqual([]);
  });

  it('does not cache story comments when a repo read reports an error', async () => {
    const { service, state, counts } = setupCacheService({ readCacheTtlMs: 10_000, failStoryCommentsFor: (actor, owner, repo) => actor === ALICE && owner === ALICE && repo === BOB });
    const story = state.stories.get(ALICE)![0]!;
    const ref = { uri: `at:space/${ALICE}/space.chatmo.community/self/${ALICE}/${storyCollection}/${story.rkey}`, cid: story.cid };
    expect((await service.listStoryComments(ALICE, ref)).errors).toHaveLength(1);
    expect((await service.listStoryComments(ALICE, ref)).errors).toHaveLength(1);
    expect(count(counts.storyCommentLists, `${ALICE}\0${ALICE}\0${BOB}`)).toBe(2);
  });


  it('partitions own/peer feeds, threads, friends, profiles and homes by viewer', async () => {
    const { service, state } = setupCacheService();

    const aliceFeed = await service.getStoryFeed(ALICE);
    const bobFeed = await service.getStoryFeed(BOB);
    expect(aliceFeed.own[0]?.repo).toBe(ALICE);
    expect(bobFeed.own[0]?.repo).toBe(BOB);

    const aliceHalf = await service.listDirectThreads(ALICE);
    const bobHalf = await service.listDirectThreads(BOB);
    expect(aliceHalf.items.map((item) => item.peerDid).sort()).toEqual([BOB, CAROL]);
    expect(bobHalf.items.map((item) => item.peerDid).sort()).toEqual([ALICE, CAROL]);

    const aliceCarol = await service.listDirectThread(ALICE, CAROL);
    const bobCarol = await service.listDirectThread(BOB, CAROL);
    expect(aliceCarol.items.map((item) => item.text)).toContain('alice to carol');
    expect(aliceCarol.items.map((item) => item.text)).not.toContain('bob to carol');
    expect(bobCarol.items.map((item) => item.text)).toContain('bob to carol');
    expect(bobCarol.items.map((item) => item.text)).not.toContain('alice to carol');

    const aliceFriends = await service.getFriendsState(ALICE);
    const bobFriends = await service.getFriendsState(BOB);
    expect(aliceFriends.friends.map((item) => item.did).sort()).toEqual([BOB, CAROL]);
    expect(bobFriends.friends.map((item) => item.did).sort()).toEqual([ALICE, CAROL]);

    expect((await service.getProfile(ALICE))?.displayName).toBe(ALICE);
    expect((await service.getProfile(BOB))?.displayName).toBe(BOB);
    state.profiles.set(`${BOB}\0${CAROL}`, { displayName: 'bob sees carol v2' });
    expect((await service.getProfile(ALICE, CAROL))?.displayName).toBe('Alice sees Carol');
    expect((await service.getProfile(BOB, CAROL))?.displayName).toBe('bob sees carol v2');

    expect((await service.getHome(ALICE, ALICE))?.payload.headline).toBe(`${ALICE}-home`);
    expect((await service.getHome(BOB, BOB))?.payload.headline).toBe(`${BOB}-home`);
    expect((await service.getHome(ALICE, CAROL))?.payload.headline).toBe(`${CAROL}-home`);
    state.homes.set(CAROL, { headline: 'carol v2' });
    expect((await service.getHome(BOB, CAROL))?.payload.headline).toBe('carol v2');
  });

  it('expires ownHalf after 15 seconds using clock()', async () => {
    const now = { value: 1_000_000 };
    const { service, counts } = setupCacheService({ now });
    await service.listDirectThreads(ALICE);
    const initial = count(counts.members, ALICE);
    now.value += 4_999;
    await service.listDirectThreads(ALICE);
    expect(count(counts.members, ALICE)).toBe(initial);
    now.value += 2;
    await service.listDirectThreads(ALICE);
    expect(count(counts.members, ALICE)).toBe(initial);
    now.value += 10_000;
    const fresh = await service.listDirectThreads(ALICE);
    expect(count(counts.members, ALICE)).toBeGreaterThan(initial);
    expect(fresh.errors).toEqual([]);
  });

  it('expires storyFeed after 10 seconds using clock()', async () => {
    const now = { value: 1_000_000 };
    const { service, counts } = setupCacheService({ now });
    await service.getStoryFeed(ALICE);
    const initial = count(counts.stories, ALICE);
    now.value += 9_999;
    await service.getStoryFeed(ALICE);
    expect(count(counts.stories, ALICE)).toBe(initial);
    now.value += 2;
    await service.getStoryFeed(ALICE);
    expect(count(counts.stories, ALICE)).toBeGreaterThan(initial);
  });

  it('expires directThread after 5 seconds using clock()', async () => {
    const now = { value: 1_000_000 };
    const { service, counts } = setupCacheService({ now });
    await service.listDirectThread(ALICE, CAROL);
    const initial = count(counts.directLists, ALICE);
    now.value += 4_999;
    await service.listDirectThread(ALICE, CAROL);
    expect(count(counts.directLists, ALICE)).toBe(initial);
    now.value += 2;
    await service.listDirectThread(ALICE, CAROL);
    expect(count(counts.directLists, ALICE)).toBeGreaterThan(initial);
  });

  it('expires friendsState after 10 seconds using clock()', async () => {
    const now = { value: 1_000_000 };
    const { service, counts } = setupCacheService({ now });
    await service.getFriendsState(ALICE);
    const initial = counts.publicProfiles;
    now.value += 9_999;
    await service.getFriendsState(ALICE);
    expect(counts.publicProfiles).toBe(initial);
    now.value += 2;
    await service.getFriendsState(ALICE);
    expect(counts.publicProfiles).toBeGreaterThan(initial);
  });

  it('expires ownProfile and ownHome after 30 seconds using clock()', async () => {
    const now = { value: 1_000_000 };
    const { service, counts } = setupCacheService({ now });
    await service.getProfile(ALICE);
    await service.getHome(ALICE, ALICE);
    const profiles = count(counts.profiles, `${ALICE}\0`);
    const homes = count(counts.homes, `${ALICE}\0`);
    now.value += 29_999;
    await service.getProfile(ALICE);
    await service.getHome(ALICE, ALICE);
    expect(count(counts.profiles, `${ALICE}\0`)).toBe(profiles);
    expect(count(counts.homes, `${ALICE}\0`)).toBe(homes);
    now.value += 2;
    await service.getProfile(ALICE);
    await service.getHome(ALICE, ALICE);
    expect(count(counts.profiles, `${ALICE}\0`)).toBeGreaterThan(profiles);
    expect(count(counts.homes, `${ALICE}\0`)).toBeGreaterThan(homes);
  });

  it('rechecks D34 mutual verification before directThread and peerHome cache hits', async () => {
    const now = { value: 1_000_000 };
    let allowed = true;
    const { service, counts, verifier } = setupCacheService({
      now,
      readCacheTtlMs: 60_000,
      mutual: () => allowed,
    });
    expect((await service.listDirectThread(ALICE, CAROL)).items.length).toBeGreaterThan(0);
    expect((await service.getHome(ALICE, CAROL))?.payload.headline).toBe(`${CAROL}-home`);
    const directReads = count(counts.directLists, ALICE);
    const homeReads = count(counts.homes, ALICE);

    allowed = false;
    now.value += 30_001;
    await expect(service.listDirectThread(ALICE, CAROL)).rejects.toThrow('not a mutual');
    await expect(service.getHome(ALICE, CAROL)).resolves.toBeNull();
    expect(verifier).toHaveBeenCalledTimes(2);
    expect(count(counts.directLists, ALICE)).toBe(directReads);
    expect(count(counts.homes, ALICE)).toBe(homeReads);
  });

  it('invalidates friend and own-half caches synchronously after accepting an invite and unfriending', async () => {
    let mutual = false;
    const { service } = setupCacheService({ mutual: () => mutual });
    for (const did of DIDS) service.clearViewerCaches(did);
    for (const owner of DIDS) {
      service.clearViewerCaches(owner);
    }
    await service.inviteFriend(ALICE, BOB);
    expect((await service.getFriendsState(BOB)).incoming).toHaveLength(1);
    mutual = true;
    await service.acceptInvite(BOB, ALICE);
    expect((await service.getFriendsState(BOB)).incoming).toEqual([]);


    expect((await service.getFriendsState(BOB)).friends.some((friend) => friend.did === ALICE)).toBe(true);
    await service.unfriend(BOB, ALICE);
    mutual = false;
    expect((await service.getFriendsState(BOB)).friends.some((friend) => friend.did === ALICE)).toBe(false);
  });

  it('invalidates own and peer profile caches after putProfile', async () => {
    const { service } = setupCacheService();
    expect((await service.getProfile(ALICE))?.displayName).toBe(ALICE);
    expect((await service.getProfile(BOB, ALICE))?.displayName).toBe('Bob sees Alice');
    await service.putProfile(ALICE, 'Alice updated', 'fresh bio');
    expect(await service.getProfile(ALICE)).toMatchObject({ displayName: 'Alice updated', bio: 'fresh bio' });
    expect(await service.getProfile(BOB, ALICE)).toMatchObject({ displayName: 'Alice updated', bio: 'fresh bio' });
  });

  it('invalidates own and peer home caches after putHome and deleteHome', async () => {
    const { service } = setupCacheService();
    expect((await service.getHome(ALICE, ALICE))?.payload.headline).toBe(`${ALICE}-home`);
    expect((await service.getHome(BOB, ALICE))?.payload.headline).toBe(`${ALICE}-home`);
    await service.putHome(ALICE, { headline: 'Alice home updated' });
    expect((await service.getHome(ALICE, ALICE))?.payload.headline).toBe('Alice home updated');
    expect((await service.getHome(BOB, ALICE))?.payload.headline).toBe('Alice home updated');
    await service.deleteHome(ALICE);
    expect(await service.getHome(ALICE, ALICE)).toBeNull();
    expect(await service.getHome(BOB, ALICE)).toBeNull();
  });

  it('invalidates every viewer story feed after createOwnStory', async () => {
    const { service } = setupCacheService();
    await service.getStoryFeed(ALICE);
    await service.getStoryFeed(BOB);
    await service.createOwnStory(ALICE, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), 'image/png', 'new story');
    expect((await service.getStoryFeed(ALICE)).own.some((story) => story.text === 'new story')).toBe(true);
    expect((await service.getStoryFeed(BOB)).mutuals.some((story) => story.text === 'new story')).toBe(true);
  });

  it('deletes own stories and matching own comments idempotently, then invalidates all story feeds', async () => {
    const { service, state } = setupCacheService();
    const rkey = `${ALICE}-story`;
    const uri = `at:space/${ALICE}/space.chatmo.community/self/${ALICE}/space.chatmo.story/${rkey}`;
    state.storyComments.set(`${ALICE}\0${ALICE}`, [
      { rkey: 'own-match', storyUri: uri },
      { rkey: 'own-other', storyUri: `${uri}-other` },
    ]);
    state.storyComments.set(`${ALICE}\0${BOB}`, [
      { rkey: 'mutual-match', storyUri: uri },
    ]);
    expect((await service.getStoryFeed(ALICE)).own.some((story) => story.rkey === rkey)).toBe(true);
    expect((await service.getStoryFeed(BOB)).mutuals.some((story) => story.rkey === rkey)).toBe(true);

    await service.deleteStory(ALICE, rkey);
    await service.deleteStory(ALICE, rkey);

    expect((await service.getStoryFeed(ALICE)).own.some((story) => story.rkey === rkey)).toBe(false);
    expect((await service.getStoryFeed(BOB)).mutuals.some((story) => story.rkey === rkey)).toBe(false);
    expect(state.storyComments.get(`${ALICE}\0${ALICE}`)).toEqual([
      { rkey: 'own-other', storyUri: `${uri}-other` },
    ]);
    expect(state.storyComments.get(`${ALICE}\0${BOB}`)).toEqual([
      { rkey: 'mutual-match', storyUri: uri },
    ]);
  });

  it('rejects an empty story rkey before opening a space', async () => {
    const { service, counts } = setupCacheService();
    await expect(service.deleteStory(ALICE, '')).rejects.toThrow('story rkey is required');
    expect(count(counts.restores, ALICE)).toBe(0);
  });
  it('invalidates both-direction thread and inbox caches after DM create and replay', async () => {
    const { service } = setupCacheService();
    await Promise.all([
      service.listDirectThread(ALICE, BOB),
      service.listDirectThread(BOB, ALICE),
      service.listDirectThreads(ALICE),
      service.listDirectThreads(BOB),
    ]);

    const submissionId = '3kcachecreat2';
    const created = await service.sendDirectMessage(ALICE, BOB, 'canonical create', submissionId);
    expect(created).toMatchObject({ rkey: submissionId, text: 'canonical create', replayed: false });
    for (const [viewer, peer] of [[ALICE, BOB], [BOB, ALICE]] as const) {
      expect((await service.listDirectThread(viewer, peer)).items).toContainEqual(
        expect.objectContaining({ rkey: submissionId, text: 'canonical create' }),
      );
      expect((await service.listDirectThreads(viewer)).items.find((item) => item.peerDid === peer)?.messages).toContainEqual(
        expect.objectContaining({ rkey: submissionId, text: 'canonical create' }),
      );
    }

    await service.listDirectThread(ALICE, BOB);
    await service.listDirectThread(BOB, ALICE);
    const replay = await service.sendDirectMessage(ALICE, BOB, 'retry must not replace it', submissionId);
    expect(replay).toMatchObject({
      uri: created.uri,
      cid: created.cid,
      createdAt: created.createdAt,
      text: 'canonical create',
      replayed: true,
    });
    for (const [viewer, peer] of [[ALICE, BOB], [BOB, ALICE]] as const) {
      expect((await service.listDirectThread(viewer, peer)).items.filter((item) => item.rkey === submissionId)).toHaveLength(1);
      expect((await service.listDirectThreads(viewer)).items.find((item) => item.peerDid === peer)?.messages.filter((item) => item.rkey === submissionId)).toHaveLength(1);
    }
  });

  it('invalidates both-direction caches and stays a no-op when deleting a peer or absent DM rkey', async () => {
    const { service } = setupCacheService();
    const own = await service.sendDirectMessage(ALICE, BOB, 'alice owns this');
    const peer = await service.sendDirectMessage(BOB, ALICE, 'bob owns this');
    await service.listDirectThread(ALICE, BOB);
    await service.listDirectThread(BOB, ALICE);
    await service.listDirectThreads(ALICE);
    await service.listDirectThreads(BOB);

    await service.deleteDirectMessage(ALICE, BOB, peer.rkey);
    for (const [viewer, peerDid] of [[ALICE, BOB], [BOB, ALICE]] as const) {
      expect((await service.listDirectThread(viewer, peerDid)).items.map((item) => item.rkey)).toEqual(
        expect.arrayContaining([own.rkey, peer.rkey]),
      );
    }
    await service.deleteDirectMessage(ALICE, BOB, '3kcachecreat3');
    await service.deleteDirectMessage(BOB, ALICE, own.rkey);

    await service.deleteDirectMessage(ALICE, BOB, own.rkey);
    for (const [viewer, peerDid] of [[ALICE, BOB], [BOB, ALICE]] as const) {
      const thread = await service.listDirectThread(viewer, peerDid);
      expect(thread.items.some((item) => item.rkey === own.rkey)).toBe(false);
      expect(thread.items.some((item) => item.rkey === peer.rkey)).toBe(true);
      const inbox = await service.listDirectThreads(viewer);
      expect(inbox.items.find((item) => item.peerDid === peerDid)?.messages.some((item) => item.rkey === own.rkey)).toBe(false);
    }
  });

  it('invalidates cached reads immediately when maybeCleanupOwnHalf removes a stale half', async () => {
    let allowed = true;
    const { service, state, now } = setupCacheService({ mutual: () => allowed });
    expect((await service.listDirectThreads(ALICE)).items.some((thread) => thread.peerDid === BOB)).toBe(true);
    state.rosters.get(BOB)?.delete(ALICE);
    state.local.markAcceptedPending(ALICE, BOB, now.value + 1);
    allowed = false;
    now.value += 30_002;
    await service.getFriendsState(ALICE);
    expect(state.members.get(ALICE)).not.toContain(BOB);
    expect((await service.listDirectThreads(ALICE)).items.some((thread) => thread.peerDid === BOB)).toBe(false);
  });

  it('clearViewerCaches clears OAuth, credential and read caches only for that viewer', async () => {
    const { service, state, counts } = setupCacheService();
    service.clearViewerCaches(ALICE);
    service.clearViewerCaches(BOB);
    cacheMocks.credential.mockClear();

    await runWithRequestContext(async () => {
      state.profiles.set(`${ALICE}\0${ALICE}`, { displayName: 'clear alice' });
      state.profiles.set(`${BOB}\0${BOB}`, { displayName: 'clear bob' });
      expect((await service.getProfile(ALICE))?.displayName).toBe('clear alice');
      expect((await service.getProfile(BOB))?.displayName).toBe('clear bob');
      const aliceRestores = counts.restores.get(ALICE) ?? 0;
      const bobRestores = counts.restores.get(BOB) ?? 0;
      const mints = cacheMocks.credential.mock.calls.length;

      service.clearViewerCaches(ALICE);
      state.profiles.set(`${ALICE}\0${ALICE}`, { displayName: 'clear alice v2' });
      expect((await service.getProfile(ALICE))?.displayName).toBe('clear alice v2');
      expect((await service.getProfile(BOB))?.displayName).toBe('clear bob');
      expect(counts.restores.get(ALICE)).toBe(aliceRestores + 1);
      expect(counts.restores.get(BOB)).toBe(bobRestores);
      expect(cacheMocks.credential.mock.calls.length).toBe(mints + 1);
    });
  });
});
