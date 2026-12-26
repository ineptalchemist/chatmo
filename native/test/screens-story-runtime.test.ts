import { describe, expect, it, vi } from 'vitest';
import { encodeProfilePayload, encodeStoryCommentPayload, encodeStoryPayload } from '../../shared/payload';
import type { AppSession } from '../src/data/session';
import {
  MEMBER_COLLECTION,
  PROFILE_COLLECTION,
  STORY_COLLECTION,
  STORY_COMMENT_COLLECTION,
} from '../src/data/records';
import { ownSpaceUri } from '../src/data/spaces';
import { STORY_TTL_MS, storyRecordUri } from '../src/data/stories';
import { newStorySubmissionId } from '../../shared/story-submission';
import { BlobValidationError, type BlobBytesSource } from '../src/data/blobs';
import {
  createFriendsMutualDirectory,
  createStoryRuntime,
  StoryDataService,
  type CreateStoryRuntimeOptions,
  type StoryCredentialManager,
  type StoryFriendsSource,
  type StoryIdentity,
} from '../src/screens/story-runtime';
import {
  FakeStoriesWorld,
  fakeIdentity,
  makeViewer,
  type FakeIdentity,
} from './fake-stories-world';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';
const DAVE = 'did:plc:dave';
const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const HOUR = 60 * 60 * 1000;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 2]);
const PNG_BLOB = {
  $type: 'blob',
  ref: { $link: 'bafyimage' },
  mimeType: 'image/png',
  size: PNG.byteLength,
};

function at(offsetMs: number): string {
  return new Date(NOW_MS + offsetMs).toISOString();
}

function seedStory(
  world: FakeStoriesWorld,
  owner: string,
  input: { rkey: string; text?: string; createdAt?: string; expiresAt?: string },
): void {
  const spaceUri = ownSpaceUri(owner);
  world.ensureSpace(spaceUri);
  world.storeFor(spaceUri, owner).putStored({
    collection: STORY_COLLECTION,
    rkey: input.rkey,
    cid: `cid-${input.rkey}`,
    value: {
      $type: STORY_COLLECTION,
      image: PNG_BLOB,
      createdAt: input.createdAt ?? at(-HOUR),
      expiresAt: input.expiresAt ?? at(3 * HOUR),
      payload: encodeStoryPayload(input.text !== undefined ? { text: input.text } : {}),
    },
  });
}

function seedProfile(world: FakeStoriesWorld, owner: string, displayName: string): void {
  const spaceUri = ownSpaceUri(owner);
  world.ensureSpace(spaceUri);
  world.storeFor(spaceUri, owner).putStored({
    collection: PROFILE_COLLECTION,
    rkey: 'self',
    cid: `cid-profile-${owner}`,
    value: {
      $type: PROFILE_COLLECTION,
      updatedAt: at(-HOUR),
      payload: encodeProfilePayload({ displayName }),
    },
  });
}

function seedMember(world: FakeStoriesWorld, owner: string, subject: string): void {
  const spaceUri = ownSpaceUri(owner);
  world.ensureSpace(spaceUri);
  world.storeFor(spaceUri, owner).putStored({
    collection: MEMBER_COLLECTION,
    rkey: subject,
    cid: `cid-member-${subject}`,
    value: {
      $type: MEMBER_COLLECTION,
      subject,
      role: 'friend',
      addedAt: at(-2 * HOUR),
    },
  });
}

function seedComment(
  world: FakeStoriesWorld,
  owner: string,
  commenter: string,
  input: {
    rkey: string;
    storyUri: string;
    storyCid: string;
    text: string;
    createdAt: string;
    expiresAt: string;
  },
): void {
  const spaceUri = ownSpaceUri(owner);
  world.storeFor(spaceUri, commenter).putStored({
    collection: STORY_COMMENT_COLLECTION,
    rkey: input.rkey,
    cid: `cid-${input.rkey}`,
    value: {
      $type: STORY_COMMENT_COLLECTION,
      story: { $type: 'com.atproto.repo.strongRef', uri: input.storyUri, cid: input.storyCid },
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
      payload: encodeStoryCommentPayload({ text: input.text }),
    },
  });
}

interface FriendsFake extends StoryFriendsSource {
  readCalls: string[];
  verifyCalls: Array<{ viewerDid: string; otherDid: string }>;
}

function fakeFriends(
  options: {
    roster?: Array<{ subject: string; role: string }>;
    members?: string[];
    mutual?: (other: string) => boolean;
    readError?: Error;
  } = {},
): FriendsFake {
  const roster = (options.roster ?? []).map((entry) => ({
    subject: entry.subject,
    role: entry.role,
    addedAt: at(-2 * HOUR),
  }));
  const friendship: FriendsFake = {
    readCalls: [],
    verifyCalls: [],
    async readOwnHalf(viewerDid: string) {
      friendship.readCalls.push(viewerDid);
      if (options.readError) throw options.readError;
      return { roster, members: options.members ?? [] };
    },
    async verifyMutual(viewerDid: string, otherDid: string) {
      friendship.verifyCalls.push({ viewerDid, otherDid });
      return { mutual: (options.mutual ?? (() => false))(otherDid) };
    },
  };
  return friendship;
}

function fakeBlobs(
  resolver: (repo: string, cid: string) => Uint8Array | Error,
): { source: BlobBytesSource; calls: Array<{ repo: string; cid: string }> } {
  const calls: Array<{ repo: string; cid: string }> = [];
  const source: BlobBytesSource = {
    async getBlob({ repo, cid }) {
      calls.push({ repo, cid });
      const value = resolver(repo, cid);
      if (value instanceof Error) throw value;
      return { body: value };
    },
  };
  return { source, calls };
}

type FakeIdentityEntryMap = NonNullable<Parameters<typeof fakeIdentity>[0]>;

function identityFor(entries: FakeIdentityEntryMap = {}): FakeIdentity {
  const merged: FakeIdentityEntryMap = {
    [ALICE]: { handle: 'alice.test', displayName: 'Alice A', ...(entries[ALICE] ?? {}) },
    [BOB]: { handle: 'bob.test', displayName: 'Bob B', ...(entries[BOB] ?? {}) },
    [CAROL]: { handle: 'carol.test', displayName: 'Carol C', ...(entries[CAROL] ?? {}) },
    ...entries,
  };
  return fakeIdentity(merged);
}

describe('createFriendsMutualDirectory (slice C -> slice B adapter)', () => {
  it('derives candidates from own-half roster + membership via candidateMutualDids', async () => {
    const friends = fakeFriends({
      roster: [
        { subject: CAROL, role: 'friend' },
        { subject: BOB, role: 'friend' },
        { subject: DAVE, role: 'moderator' },
        { subject: ALICE, role: 'friend' },
      ],
      members: [ALICE, BOB, CAROL, DAVE],
    });
    const directory = createFriendsMutualDirectory(friends);
    const candidates = await directory.candidateMutuals(ALICE);
    expect(candidates).toEqual([BOB, CAROL]);
    expect(friends.readCalls).toEqual([ALICE]);
    expect(friends.verifyCalls).toEqual([]);
  });

  it('verifies each candidate and exposes only the mutual boolean', async () => {
    const friends = fakeFriends({
      roster: [{ subject: BOB, role: 'friend' }],
      members: [BOB],
      mutual: (other) => other === BOB,
    });
    const directory = createFriendsMutualDirectory(friends);
    await expect(directory.verifyMutual(ALICE, BOB)).resolves.toEqual({ mutual: true });
    await expect(directory.verifyMutual(ALICE, CAROL)).resolves.toEqual({ mutual: false });
    expect(friends.verifyCalls).toEqual([
      { viewerDid: ALICE, otherDid: BOB },
      { viewerDid: ALICE, otherDid: CAROL },
    ]);
  });

  it('accepts FriendsService-shaped MutualEvaluation results (extra fields ignored)', async () => {
    const directory = createFriendsMutualDirectory({
      async readOwnHalf() {
        return { roster: [], members: [] };
      },
      async verifyMutual() {
        return { mutual: true, self: false, hidden: false, ownHalf: true, otherHalf: true } as never;
      },
    });
    await expect(directory.verifyMutual(ALICE, BOB)).resolves.toEqual({ mutual: true });
  });

  it('propagates own-half read failures (the feed catches them into errors)', async () => {
    const directory = createFriendsMutualDirectory(
      fakeFriends({ readError: new Error('own half unavailable') }),
    );
    await expect(directory.candidateMutuals(ALICE)).rejects.toThrow('own half unavailable');
  });
});

describe('StoryDataService feed wiring (slice A-C)', () => {
  it('loads own + verified mutual stories via getStoryFeed with the friends adapter', async () => {
    const world = new FakeStoriesWorld();
    seedStory(world, ALICE, { rkey: 'a1', text: 'mine' });
    seedStory(world, BOB, { rkey: 'b1', text: 'bob story' });
    seedStory(world, CAROL, { rkey: 'c1', text: 'carol story' });
    seedProfile(world, BOB, 'Space Bob');
    const viewer = makeViewer(world, ALICE);
    const friends = fakeFriends({
      roster: [
        { subject: BOB, role: 'friend' },
        { subject: CAROL, role: 'friend' },
      ],
      members: [BOB, CAROL],
      mutual: (other) => other === BOB,
    });
    const identity = identityFor();
    const { source } = fakeBlobs(() => PNG);
    const service = new StoryDataService({
      viewerDid: ALICE,
      spaces: viewer.spaces,
      identity,
      friends,
      openBlobSpace: () => source,
      now: () => NOW_MS,
    });

    const feed = await service.loadFeed(NOW);
    expect(feed.errors).toEqual([]);
    expect(feed.own.map((item) => item.rkey)).toEqual(['a1']);
    expect(feed.own[0]!.author?.displayName).toBe('Alice A');
    expect(feed.mutuals.map((item) => item.repo)).toEqual([BOB]);
    expect(feed.mutuals[0]!.rkey).toBe('b1');
    expect(feed.mutuals[0]!.author).toMatchObject({
      displayName: 'Bob B',
      handle: 'bob.test',
    });
    expect(friends.readCalls).toEqual([ALICE]);
    expect(friends.verifyCalls.map((call) => call.otherDid)).toEqual([BOB, CAROL]);
    expect(service.feedDeps.mutuals).toBe(service.mutuals);
  });

  it('keeps own stories when the candidate list fails and records a feed error', async () => {
    const world = new FakeStoriesWorld();
    seedStory(world, ALICE, { rkey: 'a1' });
    const viewer = makeViewer(world, ALICE);
    const friends = fakeFriends({ readError: new Error('own half unavailable') });
    const { source } = fakeBlobs(() => PNG);
    const service = new StoryDataService({
      viewerDid: ALICE,
      spaces: viewer.spaces,
      identity: identityFor(),
      friends,
      openBlobSpace: () => source,
      now: () => NOW_MS,
    });
    const feed = await service.loadFeed(NOW);
    expect(feed.own).toHaveLength(1);
    expect(feed.mutuals).toEqual([]);
    expect(feed.errors.length).toBe(1);
  });

  it('requires a viewer DID', () => {
    const world = new FakeStoriesWorld();
    const viewer = makeViewer(world, ALICE);
    expect(
      () =>
        new StoryDataService({
          viewerDid: '',
          spaces: viewer.spaces,
          identity: identityFor(),
          friends: fakeFriends(),
        }),
    ).toThrow(TypeError);
  });
});

describe('StoryDataService comments wiring', () => {
  it('lists comments, posts a comment with the story expiry, and lists it after posting', async () => {
    const world = new FakeStoriesWorld();
    seedStory(world, BOB, { rkey: 's1', text: 'photo' });
    seedProfile(world, BOB, 'Bob B');
    seedMember(world, BOB, ALICE);
    const storyUri = storyRecordUri(BOB, 's1');
    const storyCid = 'cid-s1';
    const storyExpires = at(3 * HOUR);
    seedComment(world, BOB, BOB, {
      rkey: 'c1',
      storyUri,
      storyCid,
      text: 'first!',
      createdAt: at(-5 * 60_000),
      expiresAt: storyExpires,
    });
    const viewer = makeViewer(world, ALICE);
    const friends = fakeFriends({
      roster: [{ subject: BOB, role: 'friend' }],
      members: [BOB],
      mutual: (other) => other === BOB,
    });
    const { source } = fakeBlobs(() => PNG);
    const service = new StoryDataService({
      viewerDid: ALICE,
      spaces: viewer.spaces,
      identity: identityFor(),
      friends,
      openBlobSpace: () => source,
      now: () => NOW_MS,
    });

    const before = await service.loadComments({ uri: storyUri, cid: storyCid }, NOW);
    expect(before.errors).toEqual([]);
    expect(before.items.map((item) => item.text)).toEqual(['first!']);
    expect(before.items[0]!.author?.displayName).toBe('Bob B');

    const posted = await service.postComment({ uri: storyUri, cid: storyCid }, 'hello from alice', NOW);
    expect(posted.uri).toContain(STORY_COMMENT_COLLECTION);
    expect(posted.cid).toBeTruthy();
    const stored = [...(world.storeFor(ownSpaceUri(BOB), ALICE).records.values() ?? [])].find(
      (record) => record.collection === STORY_COMMENT_COLLECTION,
    );
    expect(stored).toBeDefined();
    const storedValue = stored?.value as { expiresAt: string; story: { uri: string; cid: string } };
    expect(storedValue.expiresAt).toBe(storyExpires);
    expect(storedValue.story).toMatchObject({ uri: storyUri, cid: storyCid });

    const after = await service.loadComments({ uri: storyUri, cid: storyCid }, NOW);
    expect(after.items.map((item) => item.text)).toEqual(['first!', 'hello from alice']);
    expect(after.items[1]!.repo).toBe(ALICE);
    expect(friends.verifyCalls.every((call) => call.otherDid === BOB)).toBe(true);
  });

  it('enforces the mutual rule for reads and writes on a stranger story', async () => {
    const world = new FakeStoriesWorld();
    seedStory(world, CAROL, { rkey: 's1' });
    const viewer = makeViewer(world, ALICE);
    const friends = fakeFriends({
      roster: [{ subject: CAROL, role: 'friend' }],
      members: [CAROL],
      mutual: () => false,
    });
    const { source } = fakeBlobs(() => PNG);
    const service = new StoryDataService({
      viewerDid: ALICE,
      spaces: viewer.spaces,
      identity: identityFor(),
      friends,
      openBlobSpace: () => source,
      now: () => NOW_MS,
    });
    const ref = { uri: storyRecordUri(CAROL, 's1'), cid: 'cid-s1' };
    await expect(service.loadComments(ref, NOW)).rejects.toThrow('not a mutual');
    await expect(service.postComment(ref, 'hi', NOW)).rejects.toThrow(
      'only mutuals can comment on this story',
    );
  });
});

describe('StoryDataService photo and avatar blobs', () => {
  it('loads story photo bytes through the personal-space blob reader and sniffs the type', async () => {
    const world = new FakeStoriesWorld();
    seedStory(world, BOB, { rkey: 's1' });
    const viewer = makeViewer(world, ALICE);
    const { source, calls } = fakeBlobs((_repo, cid) => (cid === 'bad' ? GIF : PNG));
    const service = new StoryDataService({
      viewerDid: ALICE,
      spaces: viewer.spaces,
      identity: identityFor(),
      friends: fakeFriends(),
      openBlobSpace: () => source,
      now: () => NOW_MS,
    });
    const photo = await service.loadStoryPhoto({
      repo: BOB,
      image: { cid: 'img1', mimeType: 'image/jpeg', size: PNG.byteLength },
    });
    expect(photo.mimeType).toBe('image/png');
    expect(Array.from(photo.bytes)).toEqual(Array.from(PNG));
    expect(calls).toEqual([{ repo: BOB, cid: 'img1' }]);

    await expect(
      service.loadStoryPhoto({
        repo: BOB,
        image: { cid: 'bad', mimeType: 'image/png', size: GIF.byteLength },
      }),
    ).rejects.toMatchObject({ code: 'unsupported_image_type' });
    try {
      await service.loadStoryPhoto({
        repo: BOB,
        image: { cid: 'bad', mimeType: 'image/png', size: GIF.byteLength },
      });
    } catch (error) {
      expect(error).toBeInstanceOf(BlobValidationError);
    }
  });

  it('prefers the public PDS avatar and falls back to the space profile blob', async () => {
    const world = new FakeStoriesWorld();
    seedStory(world, BOB, { rkey: 's1' });
    const viewer = makeViewer(world, ALICE);
    const identity = identityFor() as FakeIdentity & {
      getAvatarBytes?: StoryIdentity['getAvatarBytes'];
    };
    const avatarUrlResolver = vi.fn(async () => ({ bytes: PNG, mimeType: 'image/png', cid: 'av1' }));
    identity.getAvatarBytes = avatarUrlResolver as unknown as StoryIdentity['getAvatarBytes'];
    const { source, calls } = fakeBlobs(() => PNG);
    const service = new StoryDataService({
      viewerDid: ALICE,
      spaces: viewer.spaces,
      identity,
      friends: fakeFriends(),
      openBlobSpace: () => source,
      now: () => NOW_MS,
    });
    const publicAvatar = await service.loadAvatar(BOB, { cid: 'av1' });
    expect(publicAvatar?.mimeType).toBe('image/png');
    expect(calls).toEqual([]);
    expect(avatarUrlResolver).toHaveBeenCalledWith(BOB, expect.objectContaining({ cid: 'av1' }));

    identity.getAvatarBytes = async () => {
      throw new Error('public avatar unavailable');
    };
    const fallback = await service.loadAvatar(BOB, { cid: 'av-space' });
    expect(fallback?.mimeType).toBe('image/png');
    expect(calls).toEqual([{ repo: BOB, cid: 'av-space' }]);

    const failing = new StoryDataService({
      viewerDid: ALICE,
      spaces: viewer.spaces,
      identity,
      friends: fakeFriends(),
      openBlobSpace: () => ({
        async getBlob() {
          throw new Error('blob missing');
        },
      }),
      now: () => NOW_MS,
    });
    await expect(failing.loadAvatar(BOB, { cid: 'av-nope' })).resolves.toBeNull();
  });
});

describe('createStoryRuntime wiring', () => {
  it('builds the runtime from session + factories and disposes credentials and caches once', async () => {
    const world = new FakeStoriesWorld();
    seedStory(world, ALICE, { rkey: 'a1', text: 'own story' });
    const viewer = makeViewer(world, ALICE);
    const identity = identityFor();
    const friends = fakeFriends({
      roster: [{ subject: BOB, role: 'friend' }],
      members: [BOB],
      mutual: () => false,
    });
    const clearMutualCache = vi.fn();
    const friendsWithClear = { ...friends, clearMutualCache };
    const providerStub = vi.fn();
    const credentials: StoryCredentialManager = {
      toSpaceCredentialProvider: () => providerStub as never,
      clear: vi.fn(),
    };
    const { source } = fakeBlobs(() => PNG);
    const session = {
      did: ALICE,
      client: viewer.client,
      agent: viewer.agent,
      oauthSession: { fetchHandler: async () => new Response('{}') },
    } as unknown as AppSession;
    const spacesFactory = vi.fn((_session: AppSession, _credentials: StoryCredentialManager) => viewer.spaces);
    const identityFactory = vi.fn(() => identity);
    const friendsFactory = vi.fn(
      (_input: Parameters<NonNullable<CreateStoryRuntimeOptions['friendsFactory']>>[0]) =>
        friendsWithClear,
    );

    const runtime = createStoryRuntime(session, {
      credentialsFactory: () => credentials,
      spacesFactory,
      identityFactory,
      friendsFactory,
      openBlobSpace: () => source,
      now: () => NOW_MS,
    });

    expect(runtime.session).toBe(session);
    expect(runtime.viewerDid).toBe(ALICE);
    expect(runtime.credentials).toBe(credentials);
    expect(runtime.spaces).toBe(viewer.spaces);
    expect(runtime.identity).toBe(identity);
    expect(runtime.friends).toBe(friendsWithClear);
    expect(spacesFactory).toHaveBeenCalledWith(session, credentials);
    expect(identityFactory).toHaveBeenCalledWith(session, expect.any(Function));
    expect(friendsFactory).toHaveBeenCalledTimes(1);
    expect(friendsFactory.mock.calls[0]![0]).toMatchObject({
      session,
      spaces: viewer.spaces,
      identity,
      friendState: expect.anything(),
      now: expect.any(Function),
    });

    const feed = await runtime.data.loadFeed(NOW);
    expect(feed.own).toHaveLength(1);
    expect(feed.own[0]!.text).toBe('own story');

    runtime.dispose();
    runtime.dispose();
    expect(credentials.clear).toHaveBeenCalledTimes(1);
    expect(clearMutualCache).toHaveBeenCalledTimes(1);
  });
});

describe('createStoryRuntime create-story wiring (D38 slice E, D32)', () => {
  function makeRuntimeFor(world: FakeStoriesWorld, did: string) {
    const viewer = makeViewer(world, did);
    const credentials: StoryCredentialManager = {
      toSpaceCredentialProvider: () => (() => undefined) as never,
      clear: vi.fn(),
    };
    const identity = identityFor();
    const friends = fakeFriends();
    const session = {
      did,
      client: viewer.client,
      agent: viewer.agent,
      oauthSession: { fetchHandler: async () => new Response('{}') },
    } as unknown as AppSession;
    const runtime = createStoryRuntime(session, {
      credentialsFactory: () => credentials,
      spacesFactory: () => viewer.spaces,
      identityFactory: () => identity,
      friendsFactory: () => friends,
      openBlobSpace: () => ({
        async getBlob() {
          throw new Error('blob reads are not used for create');
        },
      }),
      now: () => NOW_MS,
    });
    return { runtime, viewer };
  }

  it('creates an own story with blob upload, D32 submission rkey, payload and expiry', async () => {
    const world = new FakeStoriesWorld();
    const { runtime, viewer } = makeRuntimeFor(world, ALICE);
    const submissionId = newStorySubmissionId(NOW_MS);

    const created = await runtime.createStory(
      { image: PNG, mime: 'image/png', caption: 'hello world' },
      { submissionId, now: NOW },
    );

    expect(created.uri).toBe(storyRecordUri(ALICE, submissionId));
    expect(created.cid).toBeTruthy();
    expect(viewer.uploads).toHaveLength(1);
    expect(Array.from(viewer.uploads[0]!.body)).toEqual(Array.from(PNG));
    expect(viewer.uploads[0]!.options).toMatchObject({ encoding: 'image/png' });

    const stored = world.storedRecord(ownSpaceUri(ALICE), ALICE, STORY_COLLECTION, submissionId);
    expect(stored?.value).toMatchObject({
      $type: STORY_COLLECTION,
      createdAt: NOW,
      expiresAt: new Date(NOW_MS + STORY_TTL_MS).toISOString(),
      payload: encodeStoryPayload({ text: 'hello world' }),
      image: {
        $type: 'blob',
        mimeType: 'image/png',
        size: PNG.byteLength,
      },
    });
  });

  it('replays a retried submission id without a second upload or overwrite', async () => {
    const world = new FakeStoriesWorld();
    const { runtime, viewer } = makeRuntimeFor(world, ALICE);
    const submissionId = newStorySubmissionId(NOW_MS);

    const first = await runtime.createStory(
      { image: PNG, mime: 'image/png', caption: 'original' },
      { submissionId, now: NOW },
    );
    const replay = await runtime.createStory(
      { image: PNG, mime: 'image/png', caption: 'changed retry caption' },
      { submissionId, now: '2026-12-25T12:00:05.000Z' },
    );

    expect(replay).toEqual(first);
    expect(viewer.uploads).toHaveLength(1);
    const stored = world.storedRecord(ownSpaceUri(ALICE), ALICE, STORY_COLLECTION, submissionId);
    expect((stored?.value as { payload: string }).payload).toBe(
      encodeStoryPayload({ text: 'original' }),
    );
  });

  it('rejects invalid uploads before uploading and exposes the data service method', async () => {
    const world = new FakeStoriesWorld();
    const { runtime, viewer } = makeRuntimeFor(world, ALICE);

    await expect(
      runtime.createStory(
        { image: GIF, mime: 'image/gif' },
        { submissionId: newStorySubmissionId(NOW_MS), now: NOW },
      ),
    ).rejects.toMatchObject({ code: 'unsupported' });

    await expect(
      runtime.data.createStory(
        { image: PNG, mime: 'image/png', caption: 'a'.repeat(201) },
        { submissionId: newStorySubmissionId(NOW_MS + 1), now: NOW },
      ),
    ).rejects.toThrow(/exceeds 200 graphemes/);

    expect(viewer.uploads).toHaveLength(0);
    expect(world.storedRecord(ownSpaceUri(ALICE), ALICE, STORY_COLLECTION, 'anything')).toBeUndefined();
  });
});
