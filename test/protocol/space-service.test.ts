// Protocol tests for the real `createSpaceService()` methods against an
// in-process dev-env TestNetworkNoAppView (TestPlc + TestPds, no Postgres/Redis).
//
// The service normally restores an OAuth session and hands it to `new Client`.
// In these tests the injected `getOAuthClient().restore(did)` returns the
// account's test agent directly (built with a Bearer access JWT). That agent
// already has the `did` + `fetchHandler` shape `Client` accepts, so the
// production code path in `src/server/space.ts` stays unchanged: the service
// still calls `restore`, `new Client(...)`, `listSpaces`, and `SpaceClient`.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestNetworkNoAppView } from '@atproto/dev-env';
import { buildAgent, Client, type DidString, type SpaceRefString } from '@atproto/lex';
import {
  MemberspacePolicyManager,
  SpaceClient,
  SpaceManager,
  buildSpaceCredentialProvider,
  delegationTokenProviderFor,
  memberspace,
} from '@atproto/lex-space';
import { createDidResolver, type AtprotoDidResolver } from '@atproto-labs/did-resolver';
import {
  communitySpace,
  directSpace,
  home,
  media,
  member,
  message,
  post,
  profile,
  story,
  storyComment,
} from '../../src/server/lexicons';
import { RendezvousError, RendezvousStore } from '../../src/server/rendezvous';
import { FriendLocalStateStore } from '../../src/server/friend-local-state';
import { LegacyFriendsStore } from '../../src/server/legacy-friends';
import { NOT_ALLOWLISTED_ERROR } from '../../src/server/members';
import {
  decodeMessagePayload,
  encodeHomePayload,
  encodeMediaPayload,
  encodeMessagePayload,
  encodePostPayload,
  encodeStoryCommentPayload,
  encodeStoryPayload,
} from '../../src/server/payload';
import {
  createSpaceService,
  directMessageUriFor,
  directSpaceUriFor,
  isDirectSpaceNotFoundError,
  pairDirectKey,
} from '../../src/server/space';
import { isStorySubmissionId, newStorySubmissionId, newSubmissionId } from '../../src/server/story-submission';
import { fakeSpaceView, fakeViewerDid } from '../../src/server/fake-space';
import type { PublicProfileService } from '../../src/server/public-profiles';
import type { SpaceView } from '../../src/server/space-view';

const PASSWORD = 'hunter2hunter2';
const PNG_BYTES = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
    'base64',
  ),
);
const PNG_BYTES_2 = new Uint8Array([...PNG_BYTES, 1]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x01]);
const MEMBER_ADDED_AT = '2026-12-14T12:00:00.000Z';

type SpaceAgent = Parameters<typeof SpaceClient.openSpace>[2]['agent'];

interface TestAccount {
  did: DidString;
  handle: string;
  agent: SpaceAgent;
  lexClient: Client;
}

let network: TestNetworkNoAppView;
let didResolver: AtprotoDidResolver;
let pdsTempDirs: string[] = [];
let blobstoreDir: string | undefined;
let handleSeq = 0;
const accounts = new Map<string, TestAccount>();

beforeAll(async () => {
  network = await TestNetworkNoAppView.create();
  // TestPds makes random temp dirs for its sqlite data and blobstore disk but
  // does not remove them on close. Remember them so the suite cleans up.
  const { cfg } = network.pds.ctx;
  const dirs = new Set<string>([dirname(cfg.db.accountDbLoc)]);
  if (cfg.blobstore.provider === 'disk') {
    dirs.add(cfg.blobstore.location);
    blobstoreDir = cfg.blobstore.location;
  }
  pdsTempDirs = [...dirs];
  didResolver = createDidResolver({ plcDirectoryUrl: network.plc.url, allowHttp: true });
});

afterAll(async () => {
  try {
    await network?.close();
  } finally {
    for (const dir of pdsTempDirs) rmSync(dir, { recursive: true, force: true });
  }
});

async function createAccount(label: string): Promise<TestAccount> {
  handleSeq += 1;
  const handle = `${label}${handleSeq}.test`;
  const res = await fetch(`${network.pds.url}/xrpc/com.atproto.server.createAccount`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: `${label}${handleSeq}@chatmo.test`,
      handle,
      password: PASSWORD,
    }),
  });
  if (!res.ok) {
    throw new Error(`createAccount ${handle}: ${res.status} ${await res.text()}`);
  }
  const session = (await res.json()) as { did: string; handle: string; accessJwt: string };
  const did = session.did as DidString;
  const agent = buildAgent({
    did,
    service: network.pds.url,
    headers: { authorization: `Bearer ${session.accessJwt}` },
  });
  const account = { did, handle: session.handle, agent, lexClient: new Client(agent) };
  accounts.set(did, account);
  return account;
}

// The only production seam needed for tests: restore returns a session-like
// value. `Client` treats a test agent exactly like an OAuthSession because
// both expose `did` + `fetchHandler`.
interface FriendEnv {
  rendezvous: RendezvousStore;
  rendezvousDb: DatabaseSync;
  local: FriendLocalStateStore;
  localDb: DatabaseSync;
  legacy: LegacyFriendsStore;
  legacyDb: DatabaseSync;
  clock: { now: number };
}

function createFriendEnv(initialNow: number = Date.now()): FriendEnv {
  const clock = { now: initialNow };
  const clockNow = () => clock.now;
  const rendezvousDb = new DatabaseSync(':memory:');
  const rendezvous = new RendezvousStore({ db: rendezvousDb, now: clockNow });
  const localDb = new DatabaseSync(':memory:');
  const local = new FriendLocalStateStore({ db: localDb });
  const legacyDb = new DatabaseSync(':memory:');
  const legacy = new LegacyFriendsStore({ db: legacyDb });
  return { rendezvous, rendezvousDb, local, localDb, legacy, legacyDb, clock };
}

function createTestService(
  friendEnv: FriendEnv = createFriendEnv(),
  unavailableDids: Set<string> = new Set(),
  openLegacyCommunitySpace?: (lexClient: Client, viewerDid: string) => SpaceRefString | null,
  publicProfiles?: PublicProfileService,
): SpaceView {
  const getOAuthClient = async () => ({
    restore: async (did: string) => {
      if (unavailableDids.has(did)) throw new Error('session unavailable');
      const account = accounts.get(did);
      if (!account) throw new Error(`no test account for ${did}`);
      return account.agent;
    },
  });
  return createSpaceService({
    getOAuthClient: getOAuthClient as never,
    devPlcUrl: network.plc.url,
    rendezvousStore: friendEnv.rendezvous,
    friendLocalState: friendEnv.local,
    legacyFriends: friendEnv.legacy,
    now: () => friendEnv.clock.now,
    ...(openLegacyCommunitySpace ? { openLegacyCommunitySpace } : {}),
    ...(publicProfiles ? { publicProfiles } : {}),
  });
}

async function putMembers(
  authority: TestAccount,
  spaceUri: SpaceRefString,
  members: TestAccount[],
): Promise<void> {
  const manager = await SpaceManager.open(authority.agent, spaceUri, {
    policies: [MemberspacePolicyManager],
  });
  await manager.putMembers(members.map((m) => ({ did: m.did, read: true, write: true })));
}

function openRawSpace(
  account: TestAccount,
  spaceUri: SpaceRefString,
): SpaceClient<typeof communitySpace> {
  return SpaceClient.openSpace(communitySpace, spaceUri, {
    agent: account.agent,
    didResolver,
  });
}

// A fresh credential provider per call forces a new delegation-token and
// credential mint, so membership changes are observed rather than a cached
// credential from an earlier read.
function openDirectSpaceAs(account: TestAccount, spaceUri: SpaceRefString) {
  return SpaceClient.openSpace(directSpace, spaceUri, {
    agent: account.agent,
    didResolver,
    credentialProvider: buildSpaceCredentialProvider({
      didResolver,
      delegationTokenProvider: delegationTokenProviderFor(account.agent),
    }),
  });
}

async function catchError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the request to fail');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rkeyFromUri(uri: string): string {
  const rkey = uri.split('/').pop();
  if (!rkey) throw new Error(`no rkey in URI ${uri}`);
  return rkey;
}

function countBlobFiles(dir: string | undefined = blobstoreDir): number {
  if (!dir || !existsSync(dir)) return 0;
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) count += countBlobFiles(full);
    else if (entry.isFile()) count += 1;
  }
  return count;
}

async function readActorDb<T>(did: string, fn: (db: DatabaseSync) => T): Promise<T> {
  const { dbLocation } = await network.pds.ctx.actorStore.getLocation(did);
  const db = new DatabaseSync(dbLocation, { readOnly: true });
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

interface CommunityFixture {
  service: SpaceView;
  alice: TestAccount;
  bob: TestAccount;
  carol: TestAccount;
  dave?: TestAccount;
  spaceUri: SpaceRefString;
  rawSpace: SpaceClient<typeof communitySpace>;
}

async function setupCommunity({ includeDave = false } = {}): Promise<CommunityFixture> {
  let sharedSpaceUri: SpaceRefString | undefined;
  const service = createTestService(createFriendEnv(), new Set(), () => sharedSpaceUri ?? null);
  const alice = await createAccount('alice');
  const bob = await createAccount('bob');
  const carol = await createAccount('carol');
  const dave = includeDave ? await createAccount('dave') : undefined;

  const spaceUri = (await service.createCommunitySpace(alice.did)) as SpaceRefString;
  sharedSpaceUri = spaceUri;
  await putMembers(alice, spaceUri, [alice, bob, carol, ...(dave ? [dave] : [])]);

  // The roster lives in the authority's repo as space.chatmo.member records.
  const rawSpace = openRawSpace(alice, spaceUri);
  const roster: [string, string, TestAccount][] = [
    ['alice', 'admin', alice],
    ['bob', 'member', bob],
    ['carol', 'member', carol],
  ];
  for (const [rkey, role, account] of roster) {
    await rawSpace.create(
      member.build({
        subject: account.did,
        role,
        addedAt: MEMBER_ADDED_AT as never,
      }),
      { rkey },
    );
  }

  // A PDS lists the spaces an account already holds a repo in. Seed a profile
  // record into the non-authority members' space repos (like scripts/seed.mjs)
  // so `listSpaces` finds the community when the service acts for them. Dave
  // participates in the space repo but is deliberately left off the roster.
  for (const account of [bob, carol, ...(dave ? [dave] : [])]) {
    const memberSpace = openRawSpace(account, spaceUri);
    await memberSpace.put(
      profile.build({
        updatedAt: new Date().toISOString() as never,
        payload: JSON.stringify({
          v: 1,
          displayName: account.handle.replace(/\d+\.test$/, ''),
        }),
      }),
      { rkey: 'self' },
    );
  }

  return { service, alice, bob, carol, ...(dave ? { dave } : {}), spaceUri, rawSpace };
}

describe('real space service against the dev-env PDS', () => {
  it('creates and updates profiles, lists them, and serves avatar blobs', async () => {
    const { service, alice, bob, carol } = await setupCommunity();

    const created = await service.putProfile(alice.did, 'Alice First', 'first bio');
    expect(created.uri).toMatch(/^at:space\//);
    expect(created.uri).toContain(`/${profile.$type}/self`);

    const firstRead = await service.getProfile(alice.did);
    expect(firstRead).toMatchObject({
      did: alice.did,
      rkey: 'self',
      displayName: 'Alice First',
      bio: 'first bio',
    });
    expect(firstRead?.avatar).toBeUndefined();
    expect(firstRead?.updatedAt).toEqual(expect.any(String));

    const updated = await service.putProfile(alice.did, 'Alice Second', 'second bio', {
      data: PNG_BYTES,
      mime: 'image/png',
    });
    expect(updated.uri).toBe(created.uri);
    expect(updated.cid).not.toBe(created.cid);

    await service.putProfile(bob.did, 'Bob', 'bob bio');

    const readBack = await service.getProfile(alice.did);
    expect(readBack).toMatchObject({
      did: alice.did,
      rkey: 'self',
      displayName: 'Alice Second',
      bio: 'second bio',
    });
    expect(readBack?.avatar).toMatchObject({
      mimeType: 'image/png',
      size: PNG_BYTES.byteLength,
    });

    // Another member can read Alice's profile through the space.
    const readAsBob = await service.getProfile(bob.did, alice.did);
    expect(readAsBob?.displayName).toBe('Alice Second');

    const all = await service.listProfiles(alice.did);
    expect(all.map((p) => p.did)).toEqual(
      [alice.did, bob.did, carol.did].sort((a, b) => a.localeCompare(b)),
    );
    expect(all.filter((p) => p.did === alice.did)).toHaveLength(1);
    expect(all.find((p) => p.did === bob.did)?.displayName).toBe('Bob');
    expect(all.find((p) => p.did === carol.did)?.displayName).toBe('carol');
    const aliceProfile = all.find((p) => p.did === alice.did);
    expect(aliceProfile).toMatchObject({
      displayName: 'Alice Second',
      bio: 'second bio',
    });

    const blob = await service.getBlob(alice.did, alice.did, aliceProfile?.avatar?.cid ?? '');
    expect(blob).not.toBeNull();
    expect(blob?.mimeType).toBe('image/png');
    expect(Array.from(blob?.data ?? [])).toEqual(Array.from(PNG_BYTES));
  });

  it('creates top-level and nested replies with the right root/parent and lists them chronologically', async () => {
    const { service, alice, bob, carol } = await setupCommunity();

    const root = await service.createPost(alice.did, 'root post');
    expect(root.uri).toContain(`/${post.$type}/`);
    expect(root.cid).toEqual(expect.any(String));

    // `createReply` takes an `at://repo/collection/rkey` target; the stored
    // record URI (returned by createPost/createReply) is `at:space/...`, which
    // the service resolves from the target's repo/rkey.
    const postTarget = (repo: string, uri: string) =>
      `at://${repo}/${post.$type}/${rkeyFromUri(uri)}`;
    const first = await service.createReply(bob.did, 'first reply', postTarget(alice.did, root.uri));
    const second = await service.createReply(
      carol.did,
      'second reply',
      postTarget(bob.did, first.uri),
    );

    const replies = await service.listReplies(alice.did, root.uri);
    expect(replies.map((r) => r.text)).toEqual(['first reply', 'second reply']);
    expect(replies.map((r) => r.repo)).toEqual([bob.did, carol.did]);
    expect(replies.map((r) => r.rkey)).toEqual([
      rkeyFromUri(first.uri),
      rkeyFromUri(second.uri),
    ]);
    expect(replies.every((r) => r.kind === 'post' && Boolean(r.cid))).toBe(true);

    expect(replies[0]?.reply).toEqual({
      root: { uri: root.uri, cid: root.cid },
      parent: { uri: root.uri, cid: root.cid },
    });
    expect(replies[1]?.reply).toEqual({
      root: { uri: root.uri, cid: root.cid },
      parent: { uri: first.uri, cid: first.cid },
    });

    const thread = await service.listThread(alice.did, root.uri);
    expect(thread.map((r) => r.rkey)).toEqual(replies.map((r) => r.rkey));
  });

  it('validates media before uploading blobs and creates valid media end to end', async () => {
    const { service, alice, bob } = await setupCommunity();
    await service.putProfile(bob.did, 'Bob', 'bob bio');

    const blobsBefore = countBlobFiles();

    await expect(
      service.createMedia(bob.did, [{ data: PNG_BYTES, mime: 'image/gif' }]),
    ).rejects.toThrow(/unsupported type/);
    await expect(
      service.createMedia(
        bob.did,
        Array.from({ length: 5 }, () => ({ data: PNG_BYTES, mime: 'image/png' })),
      ),
    ).rejects.toThrow(/between 1 and 4/);
    await expect(
      service.createMedia(bob.did, [{ data: PNG_BYTES, mime: 'image/png' }], 'x'.repeat(301)),
    ).rejects.toThrow(/exceeds 300 graphemes/);
    await expect(
      service.createMedia(
        bob.did,
        [
          { data: PNG_BYTES, mime: 'image/png' },
          { data: PNG_BYTES, mime: 'image/png' },
        ],
        'two blobs',
        ['only one alt'],
      ),
    ).rejects.toThrow(/one string per blob/);

    const empty = await service.listMedia(alice.did);
    expect(empty.errors).toEqual([]);
    expect(empty.items).toEqual([]);
    expect(countBlobFiles()).toBe(blobsBefore);

    const written = await service.createMedia(
      bob.did,
      [{ data: PNG_BYTES, mime: 'image/png' }],
      'a caption',
      ['an alt'],
    );
    const listed = await service.listMedia(alice.did);
    expect(listed.errors).toEqual([]);
    expect(listed.items).toHaveLength(1);
    const item = listed.items[0];
    expect(item).toMatchObject({
      kind: 'media',
      repo: bob.did,
      rkey: rkeyFromUri(written.uri),
      caption: 'a caption',
      alt: ['an alt'],
      cid: written.cid,
      author: { displayName: 'Bob', bio: 'bob bio' },
    });
    expect(item?.blobs).toHaveLength(1);
    expect(item?.blobs[0]).toMatchObject({ mimeType: 'image/png', size: PNG_BYTES.byteLength });
    expect(countBlobFiles()).toBeGreaterThan(blobsBefore);

    const blob = await service.getBlob(alice.did, bob.did, item?.blobs[0]?.cid ?? '');
    expect(blob?.mimeType).toBe('image/png');
    expect(Array.from(blob?.data ?? [])).toEqual(Array.from(PNG_BYTES));
  });

  it('creates active stories and returns joined profiles, valid blob refs, and blob bytes', async () => {
    const { service, alice, bob, spaceUri } = await setupCommunity();
    await service.putProfile(bob.did, 'Bob', 'bob story bio');

    const created = await service.createStory(bob.did, PNG_BYTES, 'image/png', 'story caption');

    // Write an expired story in Bob's space repo to prove listStories filters
    // to active stories only. Reuse the stored image blob ref.
    const bobSpace = openRawSpace(bob, spaceUri);
    const stored = await bobSpace.get(story.$type, {
      rkey: rkeyFromUri(created.uri),
      repo: bob.did,
    });
    const expiredAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    await bobSpace.create(
      story.build({
        image: stored.value.image as never,
        createdAt: expiredAt as never,
        expiresAt: expiredAt as never,
        payload: encodeStoryPayload({ text: 'expired story' }),
      }),
      { rkey: '3expired22222' },
    );

    const listed = await service.listStories(alice.did);
    expect(listed.errors).toEqual([]);
    expect(listed).not.toHaveProperty('cursor');
    const active = listed.items.filter((s) => s.repo === bob.did);
    expect(active).toHaveLength(1);
    const item = active[0];
    expect(item).toMatchObject({
      repo: bob.did,
      rkey: rkeyFromUri(created.uri),
      text: 'story caption',
      author: { displayName: 'Bob', bio: 'bob story bio' },
    });
    expect(item?.image).toMatchObject({
      mimeType: 'image/png',
      size: PNG_BYTES.byteLength,
    });
    expect(item?.image.cid).toEqual(expect.any(String));
    expect(Date.parse(item?.expiresAt ?? '')).toBeGreaterThan(Date.now());

    const blob = await service.getBlob(alice.did, bob.did, item?.image.cid ?? '');
    expect(blob).not.toBeNull();
    expect(blob?.mimeType).toBe('image/png');
    expect(Array.from(blob?.data ?? [])).toEqual(Array.from(PNG_BYTES));
  });

  it("deletes the author's own expired stories on read without deleting other repos' stories", async () => {
    const { service, alice, bob, spaceUri } = await setupCommunity();
    const active = await service.createStory(bob.did, PNG_BYTES, 'image/png', 'still active');
    const aliceStory = await service.createStory(alice.did, PNG_BYTES, 'image/png', 'alice active');
    const bobSpace = openRawSpace(bob, spaceUri);
    const aliceSpace = openRawSpace(alice, spaceUri);
    const bobStored = await bobSpace.get(story.$type, {
      repo: bob.did,
      rkey: rkeyFromUri(active.uri),
    });
    const aliceStored = await aliceSpace.get(story.$type, {
      repo: alice.did,
      rkey: rkeyFromUri(aliceStory.uri),
    });
    const past = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const expired = (image: unknown) =>
      story.build({
        image: image as never,
        createdAt: past as never,
        expiresAt: past as never,
        payload: encodeStoryPayload({ text: 'expired' }),
      });
    await bobSpace.create(expired(bobStored.value.image), { rkey: '3expired22222' });
    await aliceSpace.create(expired(aliceStored.value.image), { rkey: '3expired33333' });

    const listed = await service.listStories(bob.did);
    expect(listed.errors).toEqual([]);
    expect(listed.items.map((item) => item.rkey)).toContain(rkeyFromUri(active.uri));
    await expect(
      bobSpace.get(story.$type, { repo: bob.did, rkey: '3expired22222' }),
    ).rejects.toThrow();
    // Bob's listing must not delete Alice's expired story: only the author can.
    const aliceExpired = await aliceSpace.get(story.$type, {
      repo: alice.did,
      rkey: '3expired33333',
    });
    expect(aliceExpired.value.expiresAt).toBe(past);
  });

  it('merges posts and media newest-first with authors and CIDs, skips malformed payloads, and pages with cursors', async () => {
    const { service, alice, rawSpace } = await setupCommunity();
    await service.putProfile(alice.did, 'Alice', 'alice bio');

    const upload = await alice.lexClient.uploadBlob(PNG_BYTES, { encoding: 'image/png' });
    const blob = upload.body.blob;

    // Raw writes with fixed timestamps make ordering deterministic even when
    // several service writes share the same millisecond.
    await rawSpace.create(
      post.build({
        payload: encodePostPayload({ text: 'oldest post' }),
        createdAt: '2026-12-18T09:00:00.000Z' as never,
      }),
    );
    await rawSpace.create(
      media.build({
        blobs: [blob],
        createdAt: '2026-12-18T10:00:00.000Z' as never,
        payload: encodeMediaPayload({ caption: 'middle media' }, 1),
      }),
    );
    await rawSpace.create(
      post.build({
        payload: encodePostPayload({ text: 'middle post' }),
        createdAt: '2026-12-18T10:30:00.000Z' as never,
      }),
    );
    await rawSpace.create(
      media.build({
        blobs: [blob],
        createdAt: '2026-12-18T11:00:00.000Z' as never,
        payload: encodeMediaPayload({ caption: 'newest media', alt: ['alt text'] }, 1),
      }),
    );
    await rawSpace.create(
      post.build({
        payload: encodePostPayload({ text: 'newest post' }),
        createdAt: '2026-12-18T11:30:00.000Z' as never,
      }),
    );
    // Malformed payload records decode badly and must be skipped, not error.
    await rawSpace.create(
      post.build({
        payload: 'not-json',
        createdAt: '2026-12-18T12:00:00.000Z' as never,
      }),
    );
    await rawSpace.create(
      media.build({
        blobs: [blob],
        createdAt: '2026-12-18T12:30:00.000Z' as never,
        payload: '{"v":2}',
      }),
    );

    const full = await service.listFeed(alice.did);
    expect(full.errors).toEqual([]);
    expect(full).not.toHaveProperty('cursor');
    expect(full.items).toHaveLength(5);
    expect(
      full.items.map((item) => (item.kind === 'post' ? item.text : item.caption)),
    ).toEqual(['newest post', 'newest media', 'middle post', 'middle media', 'oldest post']);
    for (const item of full.items) {
      expect(item.repo).toBe(alice.did);
      expect(item.cid).toEqual(expect.any(String));
      expect(item.author).toMatchObject({ displayName: 'Alice', bio: 'alice bio' });
      if (item.kind === 'media') {
        expect(item.blobs).toHaveLength(1);
        expect(item.blobs[0]).toMatchObject({
          mimeType: 'image/png',
          size: PNG_BYTES.byteLength,
        });
      }
    }

    const mediaOnly = await service.listMedia(alice.did);
    expect(mediaOnly.errors).toEqual([]);
    expect(mediaOnly.items.map((item) => item.kind)).toEqual(['media', 'media']);
    expect(mediaOnly.items.map((item) => item.caption)).toEqual([
      'newest media',
      'middle media',
    ]);
    expect(
      mediaOnly.items.every(
        (item) =>
          Boolean(item.cid) &&
          item.blobs.length === 1 &&
          item.author?.displayName === 'Alice',
      ),
    ).toBe(true);

    const mediaPage1 = await service.listMedia(alice.did, { limit: 1 });
    expect(mediaPage1.items).toHaveLength(1);
    expect(mediaPage1.cursor).toEqual(expect.any(String));
    expect(mediaPage1.errors).toEqual([]);
    const mediaPage2 = await service.listMedia(alice.did, {
      limit: 1,
      cursor: mediaPage1.cursor,
    });
    expect(mediaPage2.items).toHaveLength(1);
    expect(mediaPage2.cursor).toBeUndefined();
    expect(mediaPage2.errors).toEqual([]);
    expect(
      new Set(
        [...mediaPage1.items, ...mediaPage2.items].map((item) => `${item.repo}:${item.rkey}`),
      ).size,
    ).toBe(2);

    // Walk the merged timeline with limit 2 and confirm no duplicates or skips.
    const walked = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await service.listFeed(alice.did, {
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      pages += 1;
      expect(page.errors).toEqual([]);
      expect(page.items.length).toBeGreaterThan(0);
      expect(page.items.length).toBeLessThanOrEqual(2);
      walked.push(...page.items);
      cursor = page.cursor;
    } while (cursor && pages < 10);

    expect(pages).toBe(3);
    expect(cursor).toBeUndefined();
    expect(walked).toHaveLength(5);
    expect(walked.map((item) => `${item.kind}:${item.rkey}`)).toEqual(
      full.items.map((item) => `${item.kind}:${item.rkey}`),
    );
    expect(new Set(walked.map((item) => `${item.kind}:${item.repo}:${item.rkey}`)).size).toBe(5);

    // Stories share the ListResult envelope.
    const stories = await service.listStories(alice.did);
    expect(stories.items).toEqual([]);
    expect(stories.errors).toEqual([]);
    expect(stories).not.toHaveProperty('cursor');
  });

  it('reads the member roster with roles and enforces the allowlist on writes', async () => {
    const { service, alice, bob, carol, dave } = await setupCommunity({ includeDave: true });
    if (!dave) throw new Error('expected dave');

    const allowed = await service.createPost(bob.did, 'bob is allowlisted');
    expect(allowed.uri).toContain(`/${post.$type}/`);
    expect(allowed.cid).toEqual(expect.any(String));

    const members = await service.listMembers(alice.did);
    expect(members).toHaveLength(3);
    const byDid = new Map(members.map((entry) => [entry.did, entry]));
    expect(byDid.get(dave.did)).toBeUndefined();
    expect(byDid.get(alice.did)).toMatchObject({ role: 'admin', read: true });
    expect(byDid.get(bob.did)).toMatchObject({ role: 'member', read: true });
    expect(byDid.get(carol.did)).toMatchObject({ role: 'member', read: true });
    expect(byDid.get(bob.did)?.write).toBe(true);
    expect(members.map((entry) => entry.did)).toEqual(
      [alice.did, bob.did, carol.did].sort((a, b) => a.localeCompare(b)),
    );

    await expect(service.createPost(dave.did, 'dave is not on the roster')).rejects.toThrow(
      NOT_ALLOWLISTED_ERROR,
    );

    const feed = await service.listFeed(alice.did);
    expect(feed.errors).toEqual([]);
    expect(
      feed.items.filter((item) => item.kind === 'post').map((item) => item.text),
    ).toEqual(['bob is allowlisted']);
  });

  async function setupPersonal(names: string[]) {
    const unavailable = new Set<string>();
    const env = createFriendEnv();
    const service = createTestService(env, unavailable);
    const people: Record<string, TestAccount> = {};
    const spaceUris = new Map<string, SpaceRefString>();
    for (const name of names) {
      const account = await createAccount(name);
      people[name] = account;
      const uri = (await service.createCommunitySpace(account.did)) as SpaceRefString;
      expect(uri).toBe(`at:space/${account.did}/space.chatmo.community/self`);
      spaceUris.set(account.did, uri);
      await service.putProfile(account.did, name[0].toUpperCase() + name.slice(1), `${name} bio`);
    }
    return {
      service,
      env,
      rendezvous: env.rendezvous,
      localState: env.local,
      legacy: env.legacy,
      clock: env.clock,
      unavailable,
      people,
      spaceUris,
    };
  }

  async function makeMutuals(
    service: SpaceView,
    a: TestAccount,
    b: TestAccount,
    by: 'handle' | 'did' = 'did',
  ): Promise<void> {
    const target = by === 'handle' ? b.handle : b.did;
    const result = await service.inviteFriend(a.did, target);
    expect(result.did).toBe(b.did);
    expect(result.status).toBe('pending');
    await service.acceptInvite(b.did, a.did);
    // The inviter's next signed-in visit applies their own half from the
    // accepted outgoing invite; the invitee sync records the verified edge.
    expect((await service.getFriendsState(a.did)).friends.map((f) => f.did)).toContain(b.did);
    await service.getFriendsState(b.did);
  }

  it('D18 invitations are consent-first, resolve handles, and apply both personal spaces on accept', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob, carol } = people;

    // Alice posts a story before inviting anyone.
    const created = await service.createOwnStory(alice.did, PNG_BYTES, 'image/png', 'before invite');
    expect(created.uri).toBe(
      `at:space/${alice.did}/space.chatmo.community/self/${alice.did}/space.chatmo.story/${created.uri.split('/').pop()}`,
    );

    const invite = await service.inviteFriend(alice.did, bob.handle);
    expect(invite).toEqual({ status: 'pending', did: bob.did });
    const aliceState = await service.getFriendsState(alice.did);
    expect(aliceState.friends).toEqual([]);
    expect(aliceState.outgoing.map((i) => i.did)).toEqual([bob.did]);
    const bobState = await service.getFriendsState(bob.did);
    expect(bobState.friends).toEqual([]);
    expect(bobState.incoming.map((i) => i.did)).toEqual([alice.did]);

    // Consent-first: before accept neither personal space has any member write
    // record for the other side, and Bob's feed shows no Alice story. The
    // invite only wrote an app-database row (no space actions).
    const aliceRaw = openRawSpace(alice, spaceUris.get(alice.did)!);
    const rosterBefore: string[] = [];
    for await (const r of aliceRaw.listAll(member.$type, { repo: alice.did })) {
      if (r.valid) rosterBefore.push(r.value.subject);
    }
    expect(rosterBefore).toEqual([]);
    expect((await service.getStoryFeed(bob.did)).mutuals).toEqual([]);

    // Accepting adds each side to the other's space and writes friend roster
    // records; Alice's story now shows up in Bob's aggregated feed.
    await service.acceptInvite(bob.did, alice.did);
    const afterAlice = await service.getFriendsState(alice.did);
    const afterBob = await service.getFriendsState(bob.did);
    expect(afterAlice.friends.map((f) => f.did)).toEqual([bob.did]);
    expect(afterAlice.friends[0]?.displayName).toBe('Bob');
    expect(afterBob.friends.map((f) => f.did)).toEqual([alice.did]);
    expect(afterBob.friends[0]?.displayName).toBe('Alice');

    const aliceMembers = await service.listMembers(alice.did);
    expect(aliceMembers.map((m) => m.did)).toEqual([bob.did]);
    expect(aliceMembers[0]).toMatchObject({ role: 'friend', read: true, write: true });
    const bobMembers = await service.listMembers(bob.did);
    expect(bobMembers.map((m) => m.did)).toEqual([alice.did]);

    // D18 mutual connection also copies each member's current profile/self into
    // their repo inside the other's space (text fields; used for author joins).
    const aliceSpaceForProfiles = openRawSpace(alice, spaceUris.get(alice.did)!);
    let bobProfileInAlice = 0;
    for await (const r of aliceSpaceForProfiles.listAll(profile.$type, { repo: bob.did })) {
      if (r.valid) bobProfileInAlice += 1;
    }
    expect(bobProfileInAlice).toBe(1);
    const bobSpaceForProfiles = openRawSpace(bob, spaceUris.get(bob.did)!);
    let aliceProfileInBob = 0;
    for await (const r of bobSpaceForProfiles.listAll(profile.$type, { repo: alice.did })) {
      if (r.valid) aliceProfileInBob += 1;
    }
    expect(aliceProfileInBob).toBe(1);

    const feed = await service.getStoryFeed(bob.did);
    expect(feed.errors).toEqual([]);
    expect(feed.own).toEqual([]);
    expect(feed.mutuals).toHaveLength(1);
    expect(feed.mutuals[0]).toMatchObject({
      repo: alice.did,
      uri: created.uri,
      cid: created.cid,
      text: 'before invite',
      author: { displayName: 'Alice' },
    });

    // Retrieving Alice's blob as Bob works from Alice's personal space.
    const blob = await service.getBlob(bob.did, alice.did, feed.mutuals[0]!.image.cid);
    expect(blob?.data).toEqual(PNG_BYTES);
    expect(blob?.mimeType).toBe('image/png');

    // A pending invitation may be declined/cancelled; non-mutuals cannot read
    // comments and cannot comment.
    await service.inviteFriend(carol.did, alice.did);
    const pendingFromCarol = await service.getFriendsState(alice.did);
    expect(pendingFromCarol.incoming.map((i) => i.did)).toEqual([carol.did]);
    await service.declineInvite(alice.did, carol.did);
    const carolAfterDecline = await service.getFriendsState(carol.did);
    expect(carolAfterDecline.outgoing).toHaveLength(1);
    expect(carolAfterDecline.outgoing[0]).toMatchObject({
      did: alice.did,
      status: 'declined',
    });
    const ref = { uri: feed.mutuals[0]!.uri!, cid: feed.mutuals[0]!.cid! };
    await expect(service.createStoryComment(carol.did, ref, 'not a mutual')).rejects.toThrow(
      'only mutuals can comment',
    );
    const ownComment = await service.createStoryComment(alice.did, ref, 'own story');
    expect(ownComment.uri).toContain(`/self/${alice.did}/${storyComment.$type}/`);
    expect(ownComment.uri).toContain(`at:space/${alice.did}/`);
    const aliceOwnComments = await service.listStoryComments(alice.did, ref);
    expect(aliceOwnComments.items.find((c) => c.text === 'own story')).toMatchObject({
      repo: alice.did,
      text: 'own story',
      storyUri: ref.uri,
      author: { displayName: 'Alice' },
    });
    const bobSeesOwnComment = await service.listStoryComments(bob.did, ref);
    expect(bobSeesOwnComment.items.map((c) => c.text)).toContain('own story');
    await expect(service.listStoryComments(carol.did, ref)).rejects.toThrow('not a mutual');
    expect((await service.listMembers(alice.did)).map((m) => m.did)).toEqual([bob.did]);
  });

  it('D18 aggregates stories from multiple mutual spaces, syncs profiles, cleans up expired comments, and unfriends', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob, carol } = people;
    await makeMutuals(service, alice, bob);
    await makeMutuals(service, carol, bob);

    // Bob has two mutuals with personal spaces; he writes stories in his own.
    const aliceStory = await service.createOwnStory(alice.did, PNG_BYTES, 'image/png', 'alice story');
    const carolStory = await service.createOwnStory(carol.did, PNG_BYTES, 'image/png', 'carol story');
    const bobStory = await service.createOwnStory(bob.did, PNG_BYTES, 'image/png', 'bob story');
    const bobFeed = await service.getStoryFeed(bob.did);
    expect(bobFeed.errors).toEqual([]);
    expect(bobFeed.own.map((s) => s.uri)).toEqual([bobStory.uri]);
    expect(bobFeed.mutuals.map((s) => s.uri).sort()).toEqual([aliceStory.uri, carolStory.uri].sort());
    expect(bobFeed.mutuals.every((s) => s.author && s.cid && s.uri)).toBe(true);

    const ref = { uri: aliceStory.uri, cid: aliceStory.cid };
    const comment = await service.createStoryComment(bob.did, ref, 'great shot');
    expect(comment.uri).toContain(`/self/${bob.did}/${storyComment.$type}/`);
    expect(comment.uri).toContain(`at:space/${alice.did}/`);
    const bobComments = await service.listStoryComments(bob.did, ref);
    expect(bobComments.items).toHaveLength(1);
    expect(bobComments.items[0]).toMatchObject({
      repo: bob.did,
      text: 'great shot',
      storyUri: ref.uri,
      author: { displayName: 'Bob' },
    });
    const aliceComments = await service.listStoryComments(alice.did, ref);
    expect(aliceComments.items.map((c) => c.repo)).toEqual([bob.did]);

    // Owner-only story rule: a member's record in another repo/space is ignored
    // (only the space authority's story records are listed). Bob is a member of
    // Carol's space, so inject a Bob story record there as raw repo owner; Carol's
    // feed still shows only her own story.
    const bobOnCarol = openRawSpace(bob, spaceUris.get(carol.did)!);
    const upload = await bob.lexClient.uploadBlob(PNG_BYTES, { encoding: 'image/png' });
    await bobOnCarol.create(
      story.build({
        image: upload.body.blob,
        createdAt: new Date().toISOString() as never,
        expiresAt: new Date(Date.now() + 60000).toISOString() as never,
        payload: encodeStoryPayload({ text: 'not owner story' }),
      }),
    );
    const carolFeed = await service.getStoryFeed(carol.did);
    expect(carolFeed.own.some((s) => s.text === 'not owner story')).toBe(false);
    expect(carolFeed.mutuals.some((s) => s.text === 'not owner story')).toBe(false);

    // Commenter's own expired comments are hidden and cleaned up opportunistically.
    const bobOnAlice = openRawSpace(bob, spaceUris.get(alice.did)!);
    const oldComment = await bobOnAlice.create(
      storyComment.build({
        story: { uri: ref.uri, cid: ref.cid } as never,
        createdAt: '2020-01-01T00:00:00.000Z' as never,
        expiresAt: '2020-01-02T00:00:00.000Z' as never,
        payload: encodeStoryCommentPayload({ text: 'stale comment' }),
      }),
    );
    const oldRkey = rkeyFromUri(oldComment.uri);
    const afterCleanup = await service.listStoryComments(bob.did, ref);
    expect(afterCleanup.items.map((c) => c.text)).toEqual(['great shot']);
    const remainingComments: string[] = [];
    for await (const r of bobOnAlice.listAll(storyComment.$type, { repo: bob.did })) {
      remainingComments.push(r.rkey);
    }
    expect(remainingComments).not.toContain(oldRkey);

    // Unfriend removes Bob's own half immediately: both sides hide their
    // stories at once; Alice's own half is cleaned only after the grace rule.
    await service.unfriend(bob.did, alice.did);
    expect((await service.getFriendsState(bob.did)).friends.map((f) => f.did)).toEqual([carol.did]);
    expect((await service.getFriendsState(alice.did)).friends).toEqual([]);
    expect((await service.getStoryFeed(bob.did)).mutuals.map((s) => s.repo)).toEqual([carol.did]);
    expect((await service.getStoryFeed(alice.did)).mutuals).toEqual([]);
    await expect(service.listStoryComments(bob.did, ref)).rejects.toThrow('not a mutual');
    // The comment record is still in Alice's space until the owner's roster is
    // cleaned up; the owner cannot delete another repo's record.
    expect((await service.listStoryComments(alice.did, ref)).items.map((c) => c.text)).toEqual([
      'great shot',
    ]);
    const aliceAfter: string[] = [];
    for await (const r of openRawSpace(alice, spaceUris.get(alice.did)!).listAll(member.$type, { repo: alice.did })) {
      if (r.valid) aliceAfter.push(r.value.subject);
    }
    // Alice's stale own half remains until repeated definitive denial + grace.
    expect(aliceAfter).toEqual([bob.did]);
    const bobAfter: string[] = [];
    for await (const r of openRawSpace(bob, spaceUris.get(bob.did)!).listAll(member.$type, { repo: bob.did })) {
      if (r.valid) bobAfter.push(r.value.subject);
    }
    expect(bobAfter).toEqual([carol.did]);
  });

  it('owner self-comment keeps the own space profile avatar while friend comment copies still land', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    await makeMutuals(service, alice, bob);

    await service.putProfile(alice.did, 'Alice Photo', 'alice bio', {
      data: PNG_BYTES,
      mime: 'image/png',
    });
    const before = await service.getProfile(alice.did, alice.did);
    expect(before?.avatar).toMatchObject({ mimeType: 'image/png', size: PNG_BYTES.byteLength });

    const story = await service.createOwnStory(
      alice.did,
      PNG_BYTES_2,
      'image/png',
      'self comment target',
    );
    const ref = { uri: story.uri, cid: story.cid };
    const comment = await service.createStoryComment(alice.did, ref, 'my own comment');
    expect(comment.repo).toBe(alice.did);

    const after = await service.getProfile(alice.did, alice.did);
    expect(after).toMatchObject({
      displayName: 'Alice Photo',
      bio: 'alice bio',
      avatar: {
        cid: before?.avatar?.cid,
        mimeType: 'image/png',
        size: PNG_BYTES.byteLength,
      },
    });
    expect(Array.from((await service.getBlob(alice.did, alice.did, after?.avatar?.cid ?? ''))?.data ?? [])).toEqual(
      Array.from(PNG_BYTES),
    );
    expect((await service.getAvatar(alice.did, alice.did))?.data).toEqual(PNG_BYTES);

    // The commenter's profile copy into a friend's space still happens for
    // comments on someone else's story (text fields only, no avatar) and does
    // not touch the owner's own profile.
    const bobInAlice = openRawSpace(bob, spaceUris.get(alice.did)!);
    await bobInAlice.delete(profile.$type, { rkey: 'self' });
    const missingBefore: string[] = [];
    for await (const r of openRawSpace(alice, spaceUris.get(alice.did)!).listAll(profile.$type, {
      repo: bob.did,
    })) {
      if (r.valid && r.rkey === 'self') missingBefore.push(r.rkey);
    }
    expect(missingBefore).toEqual([]);

    await service.createStoryComment(bob.did, ref, 'nice shot');
    const copied: { payload: string; avatar?: unknown }[] = [];
    for await (const r of openRawSpace(alice, spaceUris.get(alice.did)!).listAll(profile.$type, {
      repo: bob.did,
    })) {
      if (r.valid && r.rkey === 'self') copied.push(r.value);
    }
    expect(copied).toHaveLength(1);
    expect(JSON.parse(copied[0]!.payload)).toMatchObject({
      v: 1,
      displayName: 'Bob',
      bio: 'bob bio',
    });
    expect(copied[0]?.avatar).toBeUndefined();
    expect((await service.getProfile(alice.did, alice.did))?.avatar?.cid).toBe(before?.avatar?.cid);
  });

  it('D92 author-only story deletion hides the story, comments, and own comment records idempotently', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    await makeMutuals(service, alice, bob);
    const created = await service.createOwnStory(alice.did, PNG_BYTES, 'image/png', 'delete target');
    const rkey = rkeyFromUri(created.uri);
    const ref = { uri: created.uri, cid: created.cid };
    const aliceComment = await service.createStoryComment(alice.did, ref, 'owner comment');
    await service.createStoryComment(bob.did, ref, 'mutual comment');

    expect((await service.getStoryFeed(bob.did)).mutuals.map((item) => item.uri)).toContain(created.uri);
    expect((await service.listStoryComments(bob.did, ref)).items).toHaveLength(2);

    await service.deleteStory(alice.did, rkey);
    await service.deleteStory(alice.did, rkey);

    expect((await service.getStoryFeed(alice.did)).own.some((item) => item.uri === created.uri)).toBe(false);
    expect((await service.getStoryFeed(bob.did)).mutuals.some((item) => item.uri === created.uri)).toBe(false);
    expect(await service.listStoryComments(bob.did, ref)).toEqual({ items: [], errors: [] });
    const aliceComments = openRawSpace(alice, spaceUris.get(alice.did)!);
    await expect(
      aliceComments.get(storyComment.$type, { repo: alice.did, rkey: rkeyFromUri(aliceComment.uri) }),
    ).rejects.toThrow();
    const bobCommentRkeys: string[] = [];
    for await (const record of aliceComments.listAll(storyComment.$type, { repo: bob.did })) {
      if (record.valid) bobCommentRkeys.push(record.rkey);
    }
    expect(bobCommentRkeys).not.toHaveLength(0);

    // Addressing is always the caller's own repo/space, so Bob cannot delete
    // Alice's story merely by submitting Alice's rkey.
    await service.deleteStory(bob.did, rkey);
    expect((await service.getStoryFeed(bob.did)).own.some((item) => item.rkey === rkey)).toBe(false);
    await expect(
      openRawSpace(alice, spaceUris.get(alice.did)!).get(story.$type, { repo: alice.did, rkey }),
    ).rejects.toThrow();
  });
  it('D18 idempotent own-story submissions return one record on replay and concurrent duplicate posts', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice']);
    const { alice } = people;
    const submissionId = newStorySubmissionId();
    expect(isStorySubmissionId(submissionId)).toBe(true);

    const first = await service.createOwnStory(
      alice.did,
      PNG_BYTES,
      'image/png',
      'first caption',
      submissionId,
    );
    expect(rkeyFromUri(first.uri)).toBe(submissionId);
    const replay = await service.createOwnStory(
      alice.did,
      PNG_BYTES,
      'image/png',
      'retry caption',
      submissionId,
    );
    expect(replay.uri).toBe(first.uri);
    expect(replay.cid).toBe(first.cid);

    const concurrentId = newStorySubmissionId();
    const concurrent = await Promise.all([
      service.createOwnStory(alice.did, PNG_BYTES, 'image/png', 'concurrent caption', concurrentId),
      service.createOwnStory(alice.did, PNG_BYTES, 'image/png', 'concurrent retry', concurrentId),
    ]);
    expect(concurrent[0]?.uri).toBe(concurrent[1]?.uri);
    expect(concurrent[0]?.cid).toBe(concurrent[1]?.cid);
    expect(rkeyFromUri(concurrent[0]!.uri)).toBe(concurrentId);

    const feed = await service.getStoryFeed(alice.did);
    expect(feed.errors).toEqual([]);
    expect(feed.own.map((s) => s.uri).sort()).toEqual([first.uri, concurrent[0]!.uri].sort());
    expect(feed.own.find((s) => s.uri === first.uri)?.text).toBe('first caption');
    // The two concurrent requests race on the rkey; either may create the
    // record first, but both must resolve to that single winner.
    expect(['concurrent caption', 'concurrent retry']).toContain(
      feed.own.find((s) => s.uri === concurrent[0]!.uri)?.text,
    );

    const raw = openRawSpace(alice, spaceUris.get(alice.did)!);
    const stored: string[] = [];
    for await (const r of raw.listAll(story.$type, { repo: alice.did })) {
      stored.push(r.rkey);
    }
    expect(stored.sort()).toEqual([submissionId, concurrentId].sort());
  });

  it('D34 applies the accepted inviter half on the inviter next signed-in sync', async () => {
    const { service, rendezvous, unavailable, people, spaceUris } = await setupPersonal([
      'alice',
      'bob',
    ]);
    const { alice, bob } = people;
    await service.createOwnStory(alice.did, PNG_BYTES, 'image/png', 'alice queued story');
    const bobStory = await service.createOwnStory(
      bob.did,
      PNG_BYTES,
      'image/png',
      'bob queued story',
    );

    const invite = await service.inviteFriend(alice.did, bob.did);
    expect(invite.status).toBe('pending');
    unavailable.add(alice.did);
    await service.acceptInvite(bob.did, alice.did);

    // Bob's half applied immediately (Alice added to Bob's space); the invite
    // remains accepted for Alice (the inviter), whose stored session is
    // unavailable, until her next signed-in sync applies her own half.
    expect((await service.listMembers(bob.did)).map((m) => m.did)).toEqual([alice.did]);
    const aliceRosterDuring: string[] = [];
    for await (const r of openRawSpace(alice, spaceUris.get(alice.did)!).listAll(member.$type, {
      repo: alice.did,
    })) {
      if (r.valid) aliceRosterDuring.push(r.value.subject);
    }
    expect(aliceRosterDuring).toEqual([]);
    const outgoingDuring = rendezvous.listInvites({ did: alice.did, direction: 'outgoing' }).invites;
    expect(outgoingDuring.filter((i) => i.status === 'accepted')).toHaveLength(1);
    expect((await service.getFriendsState(bob.did)).friends).toEqual([]);
    expect((await service.getStoryFeed(bob.did)).mutuals).toEqual([]);

    // Alice's next visit applies her own half from the accepted outgoing
    // invite, acknowledges it, and both feeds show the other account's story.
    unavailable.delete(alice.did);
    const aliceState = await service.getFriendsState(alice.did);
    expect(aliceState.friends.map((f) => f.did)).toEqual([bob.did]);
    expect(
      rendezvous
        .listInvites({ did: alice.did, direction: 'outgoing' })
        .invites.filter((i) => i.status === 'accepted'),
    ).toEqual([]);
    expect((await service.listMembers(alice.did)).map((m) => m.did)).toEqual([bob.did]);
    const aliceFeed = await service.getStoryFeed(alice.did);
    expect(aliceFeed.errors).toEqual([]);
    expect(aliceFeed.mutuals.map((s) => s.text)).toEqual(['bob queued story']);
    const bobFeed = await service.getStoryFeed(bob.did);
    expect(bobFeed.errors).toEqual([]);
    expect(bobFeed.mutuals.map((s) => s.text)).toEqual(['alice queued story']);

    const bobRef = { uri: bobStory.uri, cid: bobStory.cid };
    const comment = await service.createStoryComment(alice.did, bobRef, 'queued mutual comment');
    expect(comment.uri).toContain(`at:space/${bob.did}/`);
    const comments = await service.listStoryComments(bob.did, bobRef);
    expect(comments.errors).toEqual([]);
    expect(comments.items).toHaveLength(1);
    expect(comments.items[0]).toMatchObject({
      repo: alice.did,
      text: 'queued mutual comment',
      author: { displayName: 'Alice' },
    });
  });

  it('D34 declined and cancelled invitations use the rendezvous and write nothing to either space', async () => {
    const { service, rendezvous, clock, people, spaceUris } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    const aliceUri = spaceUris.get(alice.did)!;
    const bobUri = spaceUris.get(bob.did)!;

    async function memberRecords(owner: TestAccount, spaceUri: SpaceRefString): Promise<string[]> {
      const records: string[] = [];
      for await (const r of openRawSpace(owner, spaceUri).listAll(member.$type, {
        repo: owner.did,
      })) {
        if (r.valid) records.push(r.value.subject);
      }
      return records;
    }

    async function expectNoSpaceWrites(): Promise<void> {
      expect(await memberRecords(alice, aliceUri)).toEqual([]);
      expect(await memberRecords(bob, bobUri)).toEqual([]);
      expect(await service.listMembers(alice.did)).toEqual([]);
      expect(await service.listMembers(bob.did)).toEqual([]);
      expect((await service.getStoryFeed(alice.did)).mutuals).toEqual([]);
      expect((await service.getStoryFeed(bob.did)).mutuals).toEqual([]);
    }

    const outgoingInvites = (did: string) =>
      rendezvous.listInvites({ did, direction: 'outgoing' }).invites;

    const invite = await service.inviteFriend(alice.did, bob.handle);
    expect(invite).toEqual({ status: 'pending', did: bob.did });
    expect(outgoingInvites(alice.did).map((i) => i.status)).toEqual(['pending']);
    await expectNoSpaceWrites();

    // The invitee declines: no space writes; the inviter sees the declined
    // state until dismissing it, and stale accept/decline are rejected.
    await service.declineInvite(bob.did, alice.did);
    expect(outgoingInvites(alice.did).map((i) => i.status)).toEqual(['declined']);
    expect((await service.getFriendsState(bob.did)).incoming).toEqual([]);
    expect((await service.getFriendsState(alice.did)).outgoing).toMatchObject([
      { did: bob.did, status: 'declined' },
    ]);
    expect((await service.getFriendsState(alice.did)).friends).toEqual([]);
    await expectNoSpaceWrites();
    await expect(service.acceptInvite(bob.did, alice.did)).rejects.toThrow(
      /invitation not found or already answered/,
    );
    await expect(service.declineInvite(bob.did, alice.did)).rejects.toThrow(
      /invitation not found or already answered/,
    );
    await service.cancelInvite(alice.did, bob.did); // dismisses the declined row
    expect(outgoingInvites(alice.did)).toEqual([]);

    // After the decline cooldown the inviter can invite again, then cancel;
    // cancel is an immediate delete and writes nothing to either space.
    clock.now += 24 * 60 * 60 * 1000 + 1;
    const retry = await service.inviteFriend(alice.did, bob.did);
    expect(retry).toEqual({ status: 'pending', did: bob.did });
    expect(outgoingInvites(alice.did).map((i) => i.status)).toEqual(['pending']);
    await service.cancelInvite(alice.did, bob.did);
    expect(outgoingInvites(alice.did)).toEqual([]);
    expect((await service.getFriendsState(alice.did)).outgoing).toEqual([]);
    expect((await service.getFriendsState(bob.did)).incoming).toEqual([]);
    await expectNoSpaceWrites();
    await expect(service.acceptInvite(bob.did, alice.did)).rejects.toThrow(
      /invitation not found or already answered/,
    );
    await expect(service.cancelInvite(alice.did, bob.did)).rejects.toThrow(
      /invitation not found or already answered/,
    );
  });

  it('D34 unfriend removes the own half immediately and cleans the counterpart only after grace', async () => {
    const { service, clock, people, spaceUris } = await setupPersonal([
      'alice',
      'bob',
      'carol',
    ]);
    const { alice, bob, carol } = people;
    const aliceUri = spaceUris.get(alice.did)!;
    const bobUri = spaceUris.get(bob.did)!;
    await makeMutuals(service, alice, bob);

    const aliceStory = await service.createOwnStory(
      alice.did,
      PNG_BYTES,
      'image/png',
      'alice unfriend story',
    );
    const bobStory = await service.createOwnStory(
      bob.did,
      PNG_BYTES,
      'image/png',
      'bob unfriend story',
    );
    const bobSeesAlice = await service.getStoryFeed(bob.did);
    const aliceSeesBob = await service.getStoryFeed(alice.did);
    expect(bobSeesAlice.mutuals.map((s) => s.uri)).toEqual([aliceStory.uri]);
    expect(aliceSeesBob.mutuals.map((s) => s.uri)).toEqual([bobStory.uri]);
    const aliceBlobCid = bobSeesAlice.mutuals[0]!.image.cid;
    const bobBlobCid = aliceSeesBob.mutuals[0]!.image.cid;
    const aliceRef = { uri: aliceStory.uri, cid: aliceStory.cid };

    // The mutual reads the blob through the owner's space; a non-mutual does
    // not and cannot list or create comments.
    expect((await service.getBlob(bob.did, alice.did, aliceBlobCid))?.data).toEqual(PNG_BYTES);
    expect(await service.getBlob(carol.did, alice.did, aliceBlobCid)).toBeNull();
    await expect(service.listStoryComments(carol.did, aliceRef)).rejects.toThrow('not a mutual');
    await expect(
      service.createStoryComment(carol.did, aliceRef, 'not allowed'),
    ).rejects.toThrow('only mutuals can comment');

    // Bob comments in Alice's space.
    const comment = await service.createStoryComment(bob.did, aliceRef, 'stays on the pds');
    expect(comment.uri).toContain(`at:space/${alice.did}/`);
    const aliceComments = await service.listStoryComments(alice.did, aliceRef);
    expect(aliceComments.items).toHaveLength(1);
    expect(aliceComments.items[0]).toMatchObject({
      repo: bob.did,
      text: 'stays on the pds',
      author: { displayName: 'Bob' },
    });

    await service.unfriend(alice.did, bob.did);

    // Alice's own half is removed immediately: her roster/feed/comments hide
    // Bob. Bob still has his own half until the grace cleanup runs.
    expect(await service.listMembers(alice.did)).toEqual([]);
    expect((await service.getFriendsState(alice.did)).friends).toEqual([]);
    expect((await service.getStoryFeed(alice.did)).mutuals).toEqual([]);
    expect((await service.listStoryComments(alice.did, aliceRef)).items).toEqual([]);
    const rawCommentRecords: string[] = [];
    for await (const r of openRawSpace(alice, aliceUri).listAll(storyComment.$type, {
      repo: bob.did,
    })) {
      rawCommentRecords.push(r.rkey);
    }
    expect(rawCommentRecords).toContain(comment.uri.split('/').pop());
    const bobRosterDuring: string[] = [];
    for await (const r of openRawSpace(bob, bobUri).listAll(member.$type, { repo: bob.did })) {
      if (r.valid) bobRosterDuring.push(r.value.subject);
    }
    expect(bobRosterDuring).toEqual([alice.did]);

    // First definitive denial sync: Bob hides Alice immediately but keeps his
    // own half (the grace rule requires a second sync >=24h later).
    const bobFirst = await service.getFriendsState(bob.did);
    expect(bobFirst.friends).toEqual([]);
    expect(await service.listMembers(bob.did)).toHaveLength(1);
    expect((await service.getStoryFeed(bob.did)).mutuals).toEqual([]);
    await expect(service.listStoryComments(bob.did, aliceRef)).rejects.toThrow('not a mutual');
    expect(await service.getBlob(bob.did, alice.did, aliceBlobCid)).toBeNull();
    const bobRosterAfterFirst: string[] = [];
    for await (const r of openRawSpace(bob, bobUri).listAll(member.$type, { repo: bob.did })) {
      if (r.valid) bobRosterAfterFirst.push(r.value.subject);
    }
    expect(bobRosterAfterFirst).toEqual([alice.did]);

    // Second sync after the 24h grace removes Bob's stale own half.
    clock.now += 24 * 60 * 60 * 1000 + 1;
    const bobSecond = await service.getFriendsState(bob.did);
    expect(bobSecond.friends).toEqual([]);
    expect(await service.listMembers(bob.did)).toEqual([]);
    const bobRosterAfterSecond: string[] = [];
    for await (const r of openRawSpace(bob, bobUri).listAll(member.$type, { repo: bob.did })) {
      if (r.valid) bobRosterAfterSecond.push(r.value.subject);
    }
    expect(bobRosterAfterSecond).toEqual([]);
    const bobFeedAfter = await service.getStoryFeed(bob.did);
    expect(bobFeedAfter.errors).toEqual([]);
    expect(bobFeedAfter.own.map((s) => s.uri)).toEqual([bobStory.uri]);
    expect(bobFeedAfter.mutuals).toEqual([]);
    await expect(service.listStoryComments(bob.did, aliceRef)).rejects.toThrow('not a mutual');
    expect(await service.getBlob(bob.did, alice.did, aliceBlobCid)).toBeNull();
    expect(await service.getBlob(alice.did, bob.did, bobBlobCid)).toBeNull();
  });

  it('D34 simultaneous directional cross-invites are two consents and converge to one mutual edge', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    const [first, second] = await Promise.all([
      service.inviteFriend(alice.did, bob.did),
      service.inviteFriend(bob.did, alice.did),
    ]);
    expect([first.status, second.status]).toEqual(['pending', 'pending']);
    await service.acceptInvite(bob.did, alice.did);
    const aliceState = await service.getFriendsState(alice.did);
    const bobState = await service.getFriendsState(bob.did);
    expect(aliceState.friends.map((f) => f.did)).toEqual([bob.did]);
    expect(bobState.friends.map((f) => f.did)).toEqual([alice.did]);
    expect(aliceState.outgoing).toEqual([]);
    expect(aliceState.incoming).toEqual([]);
    expect(bobState.incoming).toEqual([]);
    expect(bobState.outgoing).toEqual([]);
    expect((await service.listMembers(alice.did)).map((m) => m.did)).toEqual([bob.did]);
    expect((await service.listMembers(bob.did)).map((m) => m.did)).toEqual([alice.did]);
    // Member records are keyed by the friend DID in both authority repos.
    for (const [owner, friend] of [
      [alice, bob],
      [bob, alice],
    ] as const) {
      const keys: string[] = [];
      const uri = spaceUris.get(owner.did)!;
      for await (const r of openRawSpace(owner, uri).listAll(member.$type, { repo: owner.did })) {
        if (r.valid) keys.push(r.rkey);
      }
      expect(keys).toEqual([friend.did]);
    }
  });

  it('D34 #99 migrates legacy accepted rows, pending invites and queued membership without loss', async () => {
    const { service, env, people, spaceUris } = await setupPersonal([
      'alice',
      'bob',
      'carol',
      'dave',
    ]);
    const { alice, bob, carol, dave } = people;
    const db = env.legacyDb;
    db.exec(`
      CREATE TABLE friend_invite (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pair_low TEXT NOT NULL,
        pair_high TEXT NOT NULL,
        inviter_did TEXT NOT NULL,
        invitee_did TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(pair_low, pair_high)
      );
      CREATE TABLE pending_membership (
        owner_did TEXT NOT NULL,
        friend_did TEXT NOT NULL,
        action TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY(owner_did, friend_did)
      );
    `);
    const now = env.clock.now;
    const insertInvite = db.prepare(
      `INSERT INTO friend_invite
         (pair_low, pair_high, inviter_did, invitee_did, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertPair = (
      inviter: string,
      invitee: string,
      status: string,
      at: number = now,
    ) => {
      const low = inviter < invitee ? inviter : invitee;
      const high = inviter < invitee ? invitee : inviter;
      insertInvite.run(low, high, inviter, invitee, status, at, at);
    };
    insertPair(alice.did, bob.did, 'accepted');
    insertPair(alice.did, carol.did, 'accepted');
    insertPair(dave.did, bob.did, 'pending');
    insertPair(bob.did, carol.did, 'declined');
    db.prepare(
      `INSERT INTO pending_membership (owner_did, friend_did, action, created_at)
       VALUES (?, ?, 'add', ?)`,
    ).run(alice.did, bob.did, now);

    // Bob's half for Alice exists; Alice's own half will be drained from the
    // legacy pending-membership queue during her visit.
    await putMembers(bob, spaceUris.get(bob.did)!, [alice]);
    await openRawSpace(bob, spaceUris.get(bob.did)!).put(
      member.build({
        subject: alice.did as never,
        role: 'friend',
        addedAt: MEMBER_ADDED_AT as never,
      }),
      { rkey: alice.did as never },
    );

    const aliceState = await service.getFriendsState(alice.did);
    expect(aliceState.friends.map((f) => f.did)).toEqual([bob.did]);
    expect((await service.listMembers(alice.did)).map((m) => m.did).sort()).toEqual(
      [bob.did, carol.did].sort(),
    );
    expect(
      db.prepare('SELECT COUNT(*) AS c FROM pending_membership').get(),
    ).toMatchObject({ c: 0 });
    // Alice-Bob is mutually verified (accepted row drained); Alice-Carol has
    // only Alice's migrated half so its accepted row remains until Carol visits.
    expect(
      db.prepare("SELECT inviter_did, invitee_did FROM friend_invite WHERE status = 'accepted'").all(),
    ).toEqual([{ inviter_did: alice.did, invitee_did: carol.did }]);

    const carolState = await service.getFriendsState(carol.did);
    expect(carolState.friends.map((f) => f.did)).toEqual([alice.did]);
    expect(
      db.prepare("SELECT COUNT(*) AS c FROM friend_invite WHERE status = 'accepted'").get(),
    ).toMatchObject({ c: 0 });

    // Bob's visit imports the legacy pending Dave invite into the rendezvous
    // and deletes the terminal declined row.
    const bobState = await service.getFriendsState(bob.did);
    expect(bobState.incoming.map((i) => i.did)).toEqual([dave.did]);
    expect(bobState.incoming[0]).toMatchObject({ status: 'pending' });
    expect(db.prepare('SELECT COUNT(*) AS c FROM friend_invite').get()).toMatchObject({ c: 0 });
    const rendezvousIncoming = env.rendezvous.listInvites({
      did: bob.did,
      direction: 'incoming',
    }).invites;
    expect(rendezvousIncoming.map((i) => i.inviterDid)).toEqual([dave.did]);
  });

  it('D34 accepts an open capability invite with its secret and converges via accepted outgoing sync', async () => {
    const { service, rendezvous, clock, people } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob, carol } = people;
    const created = rendezvous.createInvite({ inviterDid: alice.did, inviteeDid: null });
    expect(created.secret).toEqual(expect.any(String));
    expect(created.invite.inviteeDid).toBeNull();
    expect((await service.getFriendsState(bob.did)).incoming).toEqual([]);

    await expect(
      service.acceptInvite(bob.did, '', { inviteId: created.invite.id, secret: 'wrong-secret-wrong-secret-wrong-secret' }),
    ).rejects.toThrow(/invitation not found or already answered/);
    expect((await service.listMembers(bob.did)).map((m) => m.did)).toEqual([]);
    await expect(
      service.acceptInvite(carol.did, '', { inviteId: created.invite.id }),
    ).rejects.toThrow(/invitation not found or already answered/);

    await service.acceptInvite(bob.did, '', {
      inviteId: created.invite.id,
      secret: created.secret ?? undefined,
    });
    expect((await service.listMembers(bob.did)).map((m) => m.did)).toEqual([alice.did]);
    const acceptedView = rendezvous.listInvites({ did: alice.did, direction: 'outgoing' }).invites[0];
    expect(acceptedView).toMatchObject({
      id: created.invite.id,
      inviterDid: alice.did,
      inviteeDid: bob.did,
      status: 'accepted',
    });
    expect((await service.getFriendsState(alice.did)).friends.map((f) => f.did)).toEqual([bob.did]);
    expect((await service.getFriendsState(bob.did)).friends.map((f) => f.did)).toEqual([alice.did]);
    expect((await service.listMembers(alice.did)).map((m) => m.did)).toEqual([bob.did]);

    // Accepted-but-never-mutual: Carol accepts Alice's invite while Alice never
    // applies her half; Carol hides Alice and rolls back her own half once the
    // invite TTL has passed.
    const pending = await service.inviteFriend(alice.did, carol.did);
    expect(pending).toEqual({ status: 'pending', did: carol.did });
    await service.acceptInvite(carol.did, alice.did);
    expect((await service.listMembers(carol.did)).map((m) => m.did)).toEqual([alice.did]);
    expect((await service.getFriendsState(carol.did)).friends).toEqual([]);
    clock.now += rendezvous.ttlMs + 1;
    expect((await service.getFriendsState(carol.did)).friends).toEqual([]);
    expect((await service.listMembers(carol.did)).map((m) => m.did)).toEqual([]);
  });

  it('D34 requires both roster halves, keys member records by DID, and ignores non-authority member records', async () => {
    const { service, env, unavailable, people, spaceUris } = await setupPersonal([
      'alice',
      'bob',
      'carol',
    ]);
    const { alice, bob, carol } = people;
    const aliceStory = await service.createOwnStory(
      alice.did,
      PNG_BYTES,
      'image/png',
      'alice half only',
    );
    const aliceUri = spaceUris.get(alice.did)!;
    const bobUri = spaceUris.get(bob.did)!;

    // Only Alice's half: Alice added Bob to her space/roster, Bob has not
    // added Alice. Every reader enforces both halves, so nothing is mutual.
    await putMembers(alice, aliceUri, [bob]);
    await openRawSpace(alice, aliceUri).put(
      member.build({
        subject: bob.did as never,
        role: 'friend',
        addedAt: MEMBER_ADDED_AT as never,
      }),
      { rkey: bob.did as never },
    );
    const aliceRef = { uri: aliceStory.uri, cid: aliceStory.cid };
    const bobStory = await service.createOwnStory(
      bob.did,
      PNG_BYTES,
      'image/png',
      'bob half only',
    );
    const bobRef = { uri: bobStory.uri, cid: bobStory.cid };
    expect((await service.getStoryFeed(alice.did)).mutuals).toEqual([]);
    expect((await service.getStoryFeed(bob.did)).mutuals).toEqual([]);
    expect((await service.getFriendsState(alice.did)).friends).toEqual([]);
    expect((await service.getFriendsState(bob.did)).friends).toEqual([]);
    await expect(service.createStoryComment(bob.did, aliceRef, 'one-sided')).rejects.toThrow(
      'only mutuals can comment',
    );
    await expect(service.createStoryComment(alice.did, bobRef, 'one-sided')).rejects.toThrow(
      'only mutuals can comment',
    );
    await expect(service.listStoryComments(bob.did, aliceRef)).rejects.toThrow('not a mutual');

    // Apply Bob's half. A fresh service avoids the short negative cache (an
    // external PDS write does not invalidate another process's cache).
    await putMembers(bob, bobUri, [alice]);
    await openRawSpace(bob, bobUri).put(
      member.build({
        subject: alice.did as never,
        role: 'friend',
        addedAt: MEMBER_ADDED_AT as never,
      }),
      { rkey: alice.did as never },
    );
    const fresh = createTestService(env, unavailable);
    const aliceFeed = await fresh.getStoryFeed(alice.did);
    expect(aliceFeed.errors).toEqual([]);
    expect(aliceFeed.mutuals.map((s) => s.text)).toEqual(['bob half only']);
    const bobFeed = await fresh.getStoryFeed(bob.did);
    expect(bobFeed.errors).toEqual([]);
    expect(bobFeed.mutuals.map((s) => s.text)).toEqual(['alice half only']);
    expect((await fresh.getFriendsState(alice.did)).friends.map((f) => f.did)).toEqual([bob.did]);
    expect((await fresh.getFriendsState(bob.did)).friends.map((f) => f.did)).toEqual([alice.did]);

    // New writes use the friend DID as the member record rkey (D34).
    const aliceRosterRkeys: string[] = [];
    for await (const r of openRawSpace(alice, aliceUri).listAll(member.$type, {
      repo: alice.did,
    })) {
      aliceRosterRkeys.push(r.rkey);
    }
    expect(aliceRosterRkeys).toEqual([bob.did]);

    // A write member can create records in their own repo inside the owner's
    // space, but only the authority repo's member records form the roster.
    await openRawSpace(bob, aliceUri).put(
      member.build({
        subject: carol.did as never,
        role: 'friend',
        addedAt: MEMBER_ADDED_AT as never,
      }),
      { rkey: 'forged-carol' as never },
    );
    expect((await fresh.listMembers(alice.did)).map((m) => m.did)).toEqual([bob.did]);
    expect((await fresh.getFriendsState(alice.did)).friends.map((f) => f.did)).toEqual([bob.did]);
    expect((await fresh.getStoryFeed(carol.did)).mutuals).toEqual([]);
    await expect(fresh.listStoryComments(carol.did, aliceRef)).rejects.toThrow('not a mutual');
  });

  it('D34 repair pass completes interrupted own halves, removes stale records and dedupes', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob, carol } = people;
    const aliceUri = spaceUris.get(alice.did)!;
    const bobUri = spaceUris.get(bob.did)!;

    // Bob's half for Alice is complete.
    await putMembers(bob, bobUri, [alice]);
    await openRawSpace(bob, bobUri).put(
      member.build({
        subject: alice.did as never,
        role: 'friend',
        addedAt: MEMBER_ADDED_AT as never,
      }),
      { rkey: alice.did as never },
    );

    // Alice's add was interrupted after putMembers: the member record is
    // missing. The next sync completes her half and the edge verifies.
    await putMembers(alice, aliceUri, [bob]);
    const aliceState = await service.getFriendsState(alice.did);
    expect(aliceState.friends.map((f) => f.did)).toEqual([bob.did]);
    const aliceRecords: { rkey: string; subject: string }[] = [];
    for await (const r of openRawSpace(alice, aliceUri).listAll(member.$type, {
      repo: alice.did,
    })) {
      if (r.valid) aliceRecords.push({ rkey: r.rkey, subject: r.value.subject });
    }
    expect(aliceRecords).toEqual([{ rkey: bob.did, subject: bob.did }]);

    // Carol's remove was interrupted after removeMembers: the stale roster
    // record is deleted on the next sync and Carol is not a friend.
    await openRawSpace(alice, aliceUri).put(
      member.build({
        subject: carol.did as never,
        role: 'friend',
        addedAt: MEMBER_ADDED_AT as never,
      }),
      { rkey: carol.did as never },
    );
    await service.getFriendsState(alice.did);
    const afterStale: string[] = [];
    for await (const r of openRawSpace(alice, aliceUri).listAll(member.$type, {
      repo: alice.did,
    })) {
      if (r.valid) afterStale.push(r.value.subject);
    }
    expect(afterStale).toEqual([bob.did]);

    // A duplicate legacy TID-keyed record collapses to the DID-keyed record.
    await openRawSpace(alice, aliceUri).put(
      member.build({
        subject: bob.did as never,
        role: 'friend',
        addedAt: MEMBER_ADDED_AT as never,
      }),
      { rkey: 'legacyTidKey' as never },
    );
    await service.getFriendsState(alice.did);
    const keys: string[] = [];
    for await (const r of openRawSpace(alice, aliceUri).listAll(member.$type, {
      repo: alice.did,
    })) {
      keys.push(r.rkey);
    }
    expect(keys).toEqual([bob.did]);
  });

  it('D34 accept crash recovery rolls back unconfirmed halves after the lease and keeps accepted halves', async () => {
    const { service, rendezvous, localState, clock, people, spaceUris } = await setupPersonal([
      'alice',
      'bob',
      'carol',
    ]);
    const { alice, bob, carol } = people;
    const bobUri = spaceUris.get(bob.did)!;
    const carolUri = spaceUris.get(carol.did)!;

    async function writeOwnHalf(account: TestAccount, uri: SpaceRefString, friend: TestAccount) {
      await putMembers(account, uri, [friend]);
      await openRawSpace(account, uri).put(
        member.build({
          subject: friend.did as never,
          role: 'friend',
          addedAt: MEMBER_ADDED_AT as never,
        }),
        { rkey: friend.did as never },
      );
    }

    // Simulated crash before confirm: Bob claimed, wrote his own half and the
    // lease-expiring pending marker, then vanished. While the lease is live the
    // sync keeps the half; after lease expiry it rolls the half back.
    await service.inviteFriend(alice.did, bob.did);
    const bobInvite = rendezvous.listInvites({ did: bob.did, direction: 'incoming' }).invites[0]!;
    rendezvous.claimInvite({ id: bobInvite.id, did: bob.did });
    await writeOwnHalf(bob, bobUri, alice);
    localState.markAcceptedPending(bob.did, alice.did, clock.now + rendezvous.claimLeaseMs);
    expect((await service.getFriendsState(bob.did)).incoming.map((i) => i.did)).toEqual([alice.did]);
    expect((await service.listMembers(bob.did)).map((m) => m.did)).toEqual([alice.did]);
    clock.now += rendezvous.claimLeaseMs + 1;
    expect((await service.getFriendsState(bob.did)).friends).toEqual([]);
    expect(await service.listMembers(bob.did)).toEqual([]);
    expect((await service.listMembers(bob.did)).map((m) => m.did)).toEqual([]);
    expect((await service.getFriendsState(bob.did)).incoming.map((i) => i.did)).toEqual([alice.did]);
    // The pending invite remains usable: Bob accepts again normally.
    await service.acceptInvite(bob.did, alice.did);
    expect((await service.getFriendsState(alice.did)).friends.map((f) => f.did)).toContain(bob.did);

    // Simulated crash after confirm (only the pre-confirm lease marker left):
    // the accepted invite keeps Carol's half past the lease and the edge
    // verifies when Alice applies her own half.
    await service.inviteFriend(alice.did, carol.did);
    const carolInvite = rendezvous.listInvites({ did: carol.did, direction: 'incoming' }).invites[0]!;
    rendezvous.claimInvite({ id: carolInvite.id, did: carol.did });
    await writeOwnHalf(carol, carolUri, alice);
    localState.markAcceptedPending(carol.did, alice.did, clock.now + rendezvous.claimLeaseMs);
    rendezvous.confirmInvite({ id: carolInvite.id, did: carol.did });
    clock.now += rendezvous.claimLeaseMs + 1;
    expect((await service.getFriendsState(carol.did)).friends).toEqual([]);
    expect((await service.listMembers(carol.did)).map((m) => m.did)).toEqual([alice.did]);
    expect((await service.getFriendsState(alice.did)).friends.map((f) => f.did)).toContain(
      carol.did,
    );
    expect((await service.getFriendsState(carol.did)).friends.map((f) => f.did)).toEqual([
      alice.did,
    ]);
  });

  it('D34 accept rollback clears its marker on failure and skips rollback once accepted', async () => {
    const { service, env, localState, people, spaceUris } = await setupPersonal([
      'alice',
      'bob',
      'carol',
    ]);
    const { alice, bob, carol } = people;
    const originalConfirm = env.rendezvous.confirmInvite.bind(env.rendezvous);
    let failMode: 'conflict' | 'after-accept' | 'none' = 'conflict';
    env.rendezvous.confirmInvite = ((input: { id: string; did: string }) => {
      if (failMode === 'conflict') {
        failMode = 'none';
        throw new RendezvousError('Conflict');
      }
      const view = originalConfirm(input);
      if (failMode === 'after-accept') {
        failMode = 'none';
        throw new Error('simulated confirm failure after accept');
      }
      return view;
    }) as typeof env.rendezvous.confirmInvite;

    // Confirmation rejected before acceptance: own half is rolled back, the
    // marker cleared, and the invite returns to pending so accept can retry.
    await service.inviteFriend(alice.did, bob.did);
    await expect(service.acceptInvite(bob.did, alice.did)).rejects.toThrow(
      /invitation not found or already answered/,
    );
    expect(await service.listMembers(bob.did)).toEqual([]);
    expect(localState.get(bob.did, alice.did)).toBeNull();
    expect((await service.getFriendsState(bob.did)).incoming.map((i) => i.did)).toEqual([alice.did]);
    await service.acceptInvite(bob.did, alice.did);
    expect((await service.getFriendsState(alice.did)).friends.map((f) => f.did)).toContain(bob.did);

    // Confirmation accepted the invite but the caller saw an error: the own
    // half must not be rolled back because the invite is already accepted.
    failMode = 'after-accept';
    await service.inviteFriend(alice.did, carol.did);
    await expect(service.acceptInvite(carol.did, alice.did)).rejects.toThrow(
      /simulated confirm failure after accept/,
    );
    expect((await service.listMembers(carol.did)).map((m) => m.did)).toEqual([alice.did]);
    const carolUri = spaceUris.get(carol.did)!;
    const carolRoster: string[] = [];
    for await (const r of openRawSpace(carol, carolUri).listAll(member.$type, {
      repo: carol.did,
    })) {
      if (r.valid) carolRoster.push(r.value.subject);
    }
    expect(carolRoster).toEqual([alice.did]);
    expect((await service.getFriendsState(alice.did)).friends.map((f) => f.did)).toContain(
      carol.did,
    );
    expect((await service.getFriendsState(carol.did)).friends.map((f) => f.did)).toEqual([
      alice.did,
    ]);
  });

  it('D34 records verified mutuals and runs grace cleanup from the story feed', async () => {
    const { service, clock, localState, people } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    await service.inviteFriend(alice.did, bob.did);
    await service.acceptInvite(bob.did, alice.did);

    // Alice only opens the story feed (never the Friends page): her accepted
    // outgoing invite is applied there and the verified edge is recorded.
    const feed = await service.getStoryFeed(alice.did);
    expect(feed.errors).toEqual([]);
    expect((await service.listMembers(alice.did)).map((m) => m.did)).toEqual([bob.did]);
    expect(localState.get(alice.did, bob.did)?.previouslyVerifiedAt).not.toBeNull();

    // Bob unfriends on his side. Alice hides Bob immediately on her next feed
    // load but keeps her own half through the grace period.
    await service.unfriend(bob.did, alice.did);
    await service.getStoryFeed(alice.did);
    expect((await service.listMembers(alice.did)).map((m) => m.did)).toEqual([bob.did]);

    // A second sync at least 24 hours later removes Alice's stale own half.
    clock.now += 24 * 60 * 60 * 1000 + 1;
    await service.getStoryFeed(alice.did);
    expect(await service.listMembers(alice.did)).toEqual([]);
    expect((await service.getFriendsState(alice.did)).friends).toEqual([]);
  });

  it('D39 creates a direct outbox with a read-only peer: peer lists, cannot manage, and is kept out of the writer set', async () => {
    const alice = await createAccount('alice');
    const bob = await createAccount('bob');
    const skey = pairDirectKey(alice.did, bob.did);
    expect(skey).toMatch(/^dm-[0-9a-f]{32}$/);
    const uri = directSpaceUriFor(alice.did, bob.did) as SpaceRefString;
    expect(directSpaceUriFor(bob.did, alice.did)).toBe(
      `at:space/${bob.did}/space.chatmo.direct/${skey}`,
    );

    const outbox = await SpaceClient.createSpace(
      alice.agent,
      directSpace,
      { policy: memberspace.policy.$build({}), skey: skey as never },
      { didResolver },
    );
    expect(outbox.uri).toBe(uri);
    const manager = await SpaceManager.open(alice.agent, uri, {
      policies: [MemberspacePolicyManager],
    });
    if (!(manager instanceof MemberspacePolicyManager)) {
      throw new Error('expected memberspace policy');
    }
    await manager.putMembers([{ did: bob.did as never, read: true, write: false }]);
    const members = await manager.listMembers();
    expect(members.members).toContainEqual({ did: bob.did, read: true, write: false });

    const firstMessage = await outbox.create(
      message.build({
        createdAt: new Date().toISOString() as never,
        payload: encodeMessagePayload({ text: 'hello bob' }),
      }),
    );
    expect(firstMessage.uri).toBe(
      directMessageUriFor(alice.did, bob.did, rkeyFromUri(firstMessage.uri)),
    );

    // The computed-URI read works for the read-only peer.
    const bobSpace = openDirectSpaceAs(bob, uri);
    const listed = await bobSpace.list(message.$type, { repo: alice.did });
    expect(listed.records).toHaveLength(1);
    const record = listed.records[0];
    expect(record?.valid).toBe(true);
    if (!record?.valid) throw new Error('expected a valid direct message');
    expect(decodeMessagePayload(message.$parse(record.value).payload)).toEqual({
      v: 1,
      text: 'hello bob',
    });

    // A member cannot manage the space's policy or member list.
    await expect(
      SpaceManager.open(bob.agent, uri, { policies: [MemberspacePolicyManager] }),
    ).rejects.toThrow(/Only the space authority/);

    // Read-only membership: the PDS may accept a member's local write into
    // their own repo, but the space host refuses the writer notification, so
    // the peer is never admitted to the space writer set.
    await bobSpace
      .create(
        message.build({
          createdAt: new Date().toISOString() as never,
          payload: encodeMessagePayload({ text: 'peer write attempt' }),
        }),
      )
      .catch(() => undefined);
    const writers: string[] = [];
    for await (const writer of outbox.writers()) {
      if (writer.$type === 'com.atproto.space.defs#repoWrite') writers.push(writer.repo);
    }
    expect(writers).toContain(alice.did);
    expect(writers).not.toContain(bob.did);
  });

  it('D39 sends into per-author outboxes, merges the thread in order, lists the inbox and deletes own messages', async () => {
    const { service, people } = await setupPersonal(['alice', 'bob', 'carol', 'dave']);
    const { alice, bob, carol, dave } = people;
    await makeMutuals(service, alice, bob);
    await makeMutuals(service, carol, bob);

    const first = await service.sendDirectMessage(alice.did, bob.did, 'first from alice');
    await sleep(5);
    const reply = await service.sendDirectMessage(bob.did, alice.did, 'reply from bob');
    await sleep(5);
    const second = await service.sendDirectMessage(alice.did, bob.did, 'second from alice');
    expect(first.uri).toBe(directMessageUriFor(alice.did, bob.did, rkeyFromUri(first.uri)));
    expect(first.uri).toContain(
      `at:space/${alice.did}/space.chatmo.direct/${pairDirectKey(alice.did, bob.did)}/${alice.did}/space.chatmo.message/`,
    );

    const aliceThread = await service.listDirectThread(alice.did, bob.did);
    expect(aliceThread.errors).toEqual([]);
    expect(aliceThread.items.map((item) => item.text)).toEqual([
      'first from alice',
      'reply from bob',
      'second from alice',
    ]);
    expect(aliceThread.items.map((item) => item.repo)).toEqual([alice.did, bob.did, alice.did]);
    expect(aliceThread.items.map((item) => item.uri)).toEqual([first.uri, reply.uri, second.uri]);
    expect(aliceThread.items.every((item) => typeof item.cid === 'string')).toBe(true);
    const bobThread = await service.listDirectThread(bob.did, alice.did);
    expect(bobThread.errors).toEqual([]);
    expect(bobThread.items.map((item) => item.uri)).toEqual(
      aliceThread.items.map((item) => item.uri),
    );

    // Inbox: one mutual thread with the merged messages and last-message row.
    const inboxBefore = await service.listDirectThreads(bob.did);
    expect(inboxBefore.errors).toEqual([]);
    expect(inboxBefore.items.map((thread) => thread.peerDid)).toEqual([alice.did]);
    expect(inboxBefore.items[0]?.messages.map((item) => item.text)).toEqual([
      'first from alice',
      'reply from bob',
      'second from alice',
    ]);
    expect(inboxBefore.items[0]?.lastMessage.text).toBe('second from alice');
    expect(inboxBefore.items[0]?.lastMessageAt).toBe(
      aliceThread.items[aliceThread.items.length - 1]?.createdAt,
    );

    // A newer message to another mutual orders that thread first in the inbox.
    await sleep(5);
    const toCarol = await service.sendDirectMessage(bob.did, carol.did, 'hi carol');
    const inbox = await service.listDirectThreads(bob.did);
    expect(inbox.errors).toEqual([]);
    expect(inbox.items.map((thread) => thread.peerDid)).toEqual([carol.did, alice.did]);
    expect(inbox.items[0]?.lastMessage).toMatchObject({
      text: 'hi carol',
      uri: toCarol.uri,
    });

    // Non-mutual gating on reads, sends and inbox candidates.
    await expect(service.listDirectThread(alice.did, carol.did)).rejects.toThrow('not a mutual');
    await expect(service.sendDirectMessage(carol.did, alice.did, 'nope')).rejects.toThrow(
      'not a mutual',
    );
    await expect(service.listDirectThread(dave.did, alice.did)).rejects.toThrow('not a mutual');
    expect(await service.listDirectThreads(dave.did)).toEqual({ items: [], errors: [] });

    // The author deletes their own message; a peer's rkey is a no-op in the
    // caller's own outbox and leaves the peer's record intact.
    const aliceFirstRkey = rkeyFromUri(first.uri);
    const bobReplyRkey = rkeyFromUri(reply.uri);
    await service.deleteDirectMessage(bob.did, alice.did, aliceFirstRkey);
    expect(
      (await service.listDirectThread(alice.did, bob.did)).items.map((item) => item.text),
    ).toEqual(['first from alice', 'reply from bob', 'second from alice']);
    await service.deleteDirectMessage(bob.did, alice.did, bobReplyRkey);
    expect(
      (await service.listDirectThread(alice.did, bob.did)).items.map((item) => item.text),
    ).toEqual(['first from alice', 'second from alice']);
    expect(
      (await service.listDirectThread(bob.did, alice.did)).items.map((item) => item.text),
    ).toEqual(['first from alice', 'second from alice']);
  });

  it('D44 DM submission ids replay the canonical original sequentially and across a concurrent race', async () => {
    const { service, people } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    await makeMutuals(service, alice, bob);

    const sequentialId = newSubmissionId();
    const first = await service.sendDirectMessage(alice.did, bob.did, 'canonical sequential', sequentialId);
    const replay = await service.sendDirectMessage(alice.did, bob.did, 'retry sequential', sequentialId);
    expect(first.replayed).toBe(false);
    expect(replay).toMatchObject({
      uri: first.uri,
      cid: first.cid,
      rkey: sequentialId,
      text: 'canonical sequential',
      createdAt: first.createdAt,
      replayed: true,
    });

    const concurrentId = newSubmissionId();
    const concurrent = await Promise.all([
      service.sendDirectMessage(alice.did, bob.did, 'race A', concurrentId),
      service.sendDirectMessage(alice.did, bob.did, 'race B', concurrentId),
    ]);
    expect(concurrent[0]?.uri).toBe(concurrent[1]?.uri);
    expect(concurrent[0]?.cid).toBe(concurrent[1]?.cid);
    expect(concurrent[0]?.createdAt).toBe(concurrent[1]?.createdAt);
    expect(concurrent[0]?.text).toBe(concurrent[1]?.text);
    expect(['race A', 'race B']).toContain(concurrent[0]?.text);
    expect(concurrent.map((item) => item.replayed)).toContain(true);

    const raw = openDirectSpaceAs(alice, directSpaceUriFor(alice.did, bob.did) as SpaceRefString);
    const stored = await raw.list(message.$type, { repo: alice.did });
    expect(stored.records.filter((record) => record.rkey === sequentialId)).toHaveLength(1);
    expect(stored.records.filter((record) => record.rkey === concurrentId)).toHaveLength(1);
    expect((await service.listDirectThread(bob.did, alice.did)).items.filter((item) => [sequentialId, concurrentId].includes(item.rkey))).toHaveLength(2);

    const fakePeer = (await fakeSpaceView.listDirectThreads(fakeViewerDid)).items[0]?.peerDid;
    if (!fakePeer) throw new Error('fake DM fixture missing mutual thread');
    const fakeId = newSubmissionId();
    const fakeFirst = await fakeSpaceView.sendDirectMessage(fakeViewerDid, fakePeer, 'fake canonical', fakeId);
    const fakeReplay = await fakeSpaceView.sendDirectMessage(fakeViewerDid, fakePeer, 'fake retry', fakeId);
    expect(fakeReplay).toMatchObject({ uri: fakeFirst.uri, cid: fakeFirst.cid, text: 'fake canonical', replayed: true });
  });

  it('D44 story-comment submission ids replay and conflict across sequential/concurrent stories with fake parity', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    await makeMutuals(service, alice, bob);
    const firstStory = await service.createOwnStory(alice.did, PNG_BYTES, 'image/png', 'first target');
    const secondStory = await service.createOwnStory(alice.did, PNG_BYTES_2, 'image/png', 'second target');
    const firstRef = { uri: firstStory.uri, cid: firstStory.cid };
    const secondRef = { uri: secondStory.uri, cid: secondStory.cid };

    const sequentialId = newSubmissionId();
    const first = await service.createStoryComment(bob.did, firstRef, 'canonical comment', sequentialId);
    const replay = await service.createStoryComment(bob.did, firstRef, 'retry comment', sequentialId);
    expect(replay).toMatchObject({
      uri: first.uri,
      cid: first.cid,
      storyUri: firstRef.uri,
      text: 'canonical comment',
      createdAt: first.createdAt,
      replayed: true,
    });
    await expect(service.createStoryComment(bob.did, secondRef, 'wrong target', sequentialId)).rejects.toThrow(
      'submission id already belongs to another target',
    );

    const concurrentId = newSubmissionId();
    const concurrent = await Promise.all([
      service.createStoryComment(bob.did, firstRef, 'comment race A', concurrentId),
      service.createStoryComment(bob.did, firstRef, 'comment race B', concurrentId),
    ]);
    expect(concurrent[0]?.uri).toBe(concurrent[1]?.uri);
    expect(concurrent[0]?.cid).toBe(concurrent[1]?.cid);
    expect(concurrent[0]?.createdAt).toBe(concurrent[1]?.createdAt);
    expect(concurrent[0]?.text).toBe(concurrent[1]?.text);
    expect(['comment race A', 'comment race B']).toContain(concurrent[0]?.text);
    expect(concurrent.map((item) => item.replayed)).toContain(true);

    const rawRecords: Array<{ rkey: string; value: unknown }> = [];
    for await (const record of openRawSpace(alice, spaceUris.get(alice.did)!).listAll(storyComment.$type, { repo: bob.did })) {
      if (record.valid) rawRecords.push(record as never);
    }
    expect(rawRecords.filter((record) => record.rkey === sequentialId)).toHaveLength(1);
    expect(rawRecords.filter((record) => record.rkey === concurrentId)).toHaveLength(1);

    const feed = await fakeSpaceView.getStoryFeed(fakeViewerDid);
    const fakeStory = feed.own[0] ?? feed.mutuals[0];
    if (!fakeStory?.uri || !fakeStory.cid) throw new Error('fake story fixture missing strong ref');
    const fakeId = newSubmissionId();
    const fakeFirst = await fakeSpaceView.createStoryComment(fakeViewerDid, { uri: fakeStory.uri, cid: fakeStory.cid }, 'fake canonical comment', fakeId);
    const fakeReplay = await fakeSpaceView.createStoryComment(fakeViewerDid, { uri: fakeStory.uri, cid: fakeStory.cid }, 'fake retry comment', fakeId);
    expect(fakeReplay).toMatchObject({ uri: fakeFirst.uri, cid: fakeFirst.cid, text: 'fake canonical comment', replayed: true });
    const differentFake = [...feed.own, ...feed.mutuals].find((story) => story.uri !== fakeStory.uri);
    if (!differentFake?.uri || !differentFake.cid) throw new Error('fake second story fixture missing');
    await expect(fakeSpaceView.createStoryComment(fakeViewerDid, { uri: differentFake.uri, cid: differentFake.cid }, 'wrong fake target', fakeId)).rejects.toThrow(
      'submission id already belongs to another target',
    );
  });

  it('D39 reads a peer outbox by computed URI and maps absent or denied outboxes to SpaceNotFound', async () => {
    const { service, people } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob, carol } = people;
    await makeMutuals(service, alice, bob);

    // Alice creates her outbox and adds Bob read-only on send; Bob has never
    // written, so Bob's own outbox is absent.
    const sent = await service.sendDirectMessage(alice.did, bob.did, 'hello bob');
    const bobReadingAlice = openDirectSpaceAs(
      bob,
      directSpaceUriFor(alice.did, bob.did) as SpaceRefString,
    );
    const page = await bobReadingAlice.list(message.$type, { repo: alice.did });
    expect(page.records).toHaveLength(1);
    expect(page.records[0]?.rkey).toBe(rkeyFromUri(sent.uri));
    expect(page.records[0]?.valid).toBe(true);

    const thread = await service.listDirectThread(bob.did, alice.did);
    expect(thread.errors).toEqual([]);
    expect(thread.items.map((item) => item.text)).toEqual(['hello bob']);
    expect(thread.items[0]?.uri).toBe(sent.uri);

    // Absent peer outbox: no space exists for the alice-carol pair.
    const absentOutbox = openDirectSpaceAs(
      carol,
      directSpaceUriFor(alice.did, carol.did) as SpaceRefString,
    );
    const absentError = await catchError(
      absentOutbox.list(message.$type, { repo: alice.did }),
    );
    expect(absentError).toMatchObject({ status: 400, error: 'SpaceNotFound' });
    expect(isDirectSpaceNotFoundError(absentError)).toBe(true);

    // Denied peer outbox: Carol is not a member of Alice's outbox for Bob.
    const deniedOutbox = openDirectSpaceAs(
      carol,
      directSpaceUriFor(alice.did, bob.did) as SpaceRefString,
    );
    const deniedError = await catchError(deniedOutbox.list(message.$type, { repo: alice.did }));
    expect(deniedError).toMatchObject({ status: 400, error: 'SpaceNotFound' });
    expect(isDirectSpaceNotFoundError(deniedError)).toBe(true);

    // The service gate refuses a non-mutual before any outbox read.
    await expect(service.listDirectThread(carol.did, alice.did)).rejects.toThrow('not a mutual');
    expect((await service.listDirectThreads(carol.did)).items).toEqual([]);
  });

  it('D39 unfriend removes the actor-side direct membership (new mint refused) and re-friend restores it', async () => {
    const { service, clock, people } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    await makeMutuals(service, alice, bob);

    const before = await service.sendDirectMessage(alice.did, bob.did, 'before unfriend');
    await sleep(5);
    await service.sendDirectMessage(bob.did, alice.did, 'reply before unfriend');

    // Alice can read Bob's outbox (Bob added her read-only on send) with a
    // fresh credential mint before unfriend.
    const aliceReadingBob = () =>
      openDirectSpaceAs(alice, directSpaceUriFor(bob.did, alice.did) as SpaceRefString);
    const beforePage = await aliceReadingBob().list(message.$type, { repo: bob.did });
    expect(beforePage.records).toHaveLength(1);

    // Bob unfriends Alice: Bob removes Alice from Bob's own direct outbox.
    await service.unfriend(bob.did, alice.did);
    await expect(service.listDirectThread(alice.did, bob.did)).rejects.toThrow('not a mutual');
    await expect(service.listDirectThread(bob.did, alice.did)).rejects.toThrow('not a mutual');
    expect((await service.listDirectThreads(bob.did)).items).toEqual([]);
    expect((await service.listDirectThreads(alice.did)).items).toEqual([]);

    const deniedError = await catchError(aliceReadingBob().list(message.$type, { repo: bob.did }));
    expect(deniedError).toMatchObject({ status: 400, error: 'SpaceNotFound' });
    expect(isDirectSpaceNotFoundError(deniedError)).toBe(true);

    // Re-friend after the invite cooldown: accept restores the invitee's own
    // outbox membership and the inviter's sync restores the other side.
    clock.now += 24 * 60 * 60 * 1000 + 60_000;
    const invite = await service.inviteFriend(bob.did, alice.did);
    expect(invite).toEqual({ status: 'pending', did: alice.did });
    await service.acceptInvite(alice.did, bob.did);
    expect((await service.getFriendsState(bob.did)).friends.map((f) => f.did)).toEqual([
      alice.did,
    ]);

    const restoredPage = await aliceReadingBob().list(message.$type, { repo: bob.did });
    expect(restoredPage.records).toHaveLength(1);
    const resumed = await service.listDirectThread(alice.did, bob.did);
    expect(resumed.errors).toEqual([]);
    expect(resumed.items.map((item) => item.text)).toEqual([
      'before unfriend',
      'reply before unfriend',
    ]);
    expect(resumed.items[0]?.uri).toBe(before.uri);
    const after = await service.sendDirectMessage(alice.did, bob.did, 'after re-friend');
    expect(
      (await service.listDirectThread(bob.did, alice.did)).items.map((item) => item.uri),
    ).toContain(after.uri);
  });

  it('D44 DM deletes are idempotent when the record or own outbox is missing', async () => {
    const { service, people } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;
    await makeMutuals(service, alice, bob);

    const missingRkey = '3jzfcijpj2z2a';
    await expect(service.deleteDirectMessage(alice.did, bob.did, missingRkey)).resolves.toBeUndefined();
    await expect(service.deleteDirectMessage(alice.did, bob.did, missingRkey)).resolves.toBeUndefined();

    const sent = await service.sendDirectMessage(alice.did, bob.did, 'delete once');
    await service.deleteDirectMessage(alice.did, bob.did, sent.rkey);
    await expect(service.deleteDirectMessage(alice.did, bob.did, sent.rkey)).resolves.toBeUndefined();
    expect((await service.listDirectThread(alice.did, bob.did)).items).toEqual([]);

    const fakePeer = (await fakeSpaceView.listDirectThreads(fakeViewerDid)).items[0]?.peerDid;
    if (!fakePeer) throw new Error('fake DM fixture missing mutual thread');
    await expect(fakeSpaceView.deleteDirectMessage(fakeViewerDid, fakePeer, 'missing-fake-record')).resolves.toBeUndefined();
  });

  it('D42 home reads are owner-or-mutual only, owner-repo-only, and null for missing or undecodable payloads', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob, carol } = people;
    const aliceUri = spaceUris.get(alice.did)!;

    expect(await service.getHome(alice.did, alice.did)).toBeNull();
    expect(await service.getHome(bob.did, alice.did)).toBeNull();

    // An undecodable payload reads as absent.
    await openRawSpace(alice, aliceUri).put(
      home.build({
        updatedAt: new Date().toISOString() as never,
        payload: 'not-json',
      }),
      { rkey: 'self' },
    );
    expect(await service.getHome(alice.did, alice.did)).toBeNull();

    const written = await service.putHome(alice.did, { headline: 'Alice home' });
    expect(written.uri).toContain(`/${home.$type}/self`);
    expect((await service.getHome(alice.did, alice.did))?.payload).toEqual({
      v: 1,
      headline: 'Alice home',
    });

    // Non-mutual Carol gets null (no existence leak); mutual Bob reads it.
    expect(await service.getHome(carol.did, alice.did)).toBeNull();
    await makeMutuals(service, alice, bob);
    expect((await service.getHome(bob.did, alice.did))?.payload.headline).toBe('Alice home');

    // A home record in Bob's repo inside Alice's space is ignored: reads only
    // look at the owner's repo in the owner's own personal space.
    await openRawSpace(bob, aliceUri).put(
      home.build({
        updatedAt: new Date().toISOString() as never,
        payload: encodeHomePayload({ headline: 'Bob in Alice space' }),
      }),
      { rkey: 'self' },
    );
    expect((await service.getHome(alice.did, alice.did))?.payload.headline).toBe('Alice home');
    expect(await service.getHome(bob.did, bob.did)).toBeNull();
  });

  it('D42 putHome creates and updates with blob keep/replace/remove and deleteHome is idempotent', async () => {
    const { service, people } = await setupPersonal(['alice']);
    const { alice } = people;

    const created = await service.putHome(alice.did, {
      theme: 'chatmo',
      headline: 'Balcony garden',
      status: 'Watering at dusk',
      description: 'Tomatoes and herbs.',
      links: [{ title: 'Garden', url: 'https://example.org/garden' }],
      photosAlt: ['first photo', 'second photo'],
      banner: { data: PNG_BYTES, mime: 'image/png' },
      photos: [
        { data: PNG_BYTES, mime: 'image/png' },
        { data: JPEG_BYTES, mime: 'image/jpeg' },
      ],
    });
    expect(created.uri).toContain(`/${home.$type}/self`);

    const home1 = await service.getHome(alice.did, alice.did);
    expect(home1).toMatchObject({
      did: alice.did,
      rkey: 'self',
      payload: {
        v: 1,
        theme: 'chatmo',
        headline: 'Balcony garden',
        status: 'Watering at dusk',
        description: 'Tomatoes and herbs.',
        links: [{ title: 'Garden', url: 'https://example.org/garden' }],
        photosAlt: ['first photo', 'second photo'],
      },
    });
    expect(home1?.updatedAt).toEqual(expect.any(String));
    expect(home1?.banner).toMatchObject({ mimeType: 'image/png', size: PNG_BYTES.byteLength });
    expect(home1?.photos).toHaveLength(2);
    expect(home1?.photos?.[0]).toMatchObject({ mimeType: 'image/png' });
    expect(home1?.photos?.[1]).toMatchObject({ mimeType: 'image/jpeg' });
    expect((await service.getBlob(alice.did, alice.did, home1?.banner?.cid ?? ''))?.data).toEqual(
      PNG_BYTES,
    );

    // Text-only update with undefined blobs keeps the existing banner/photos.
    await service.putHome(alice.did, { headline: 'Balcony garden v2' });
    const kept = await service.getHome(alice.did, alice.did);
    expect(kept?.payload).toEqual({ v: 1, headline: 'Balcony garden v2' });
    expect(kept?.banner?.cid).toBe(home1?.banner?.cid);
    expect(kept?.photos?.map((photo) => photo.cid)).toEqual(
      home1?.photos?.map((photo) => photo.cid),
    );

    // Replace the banner, keep the first photo by index and add a new one.
    await service.putHome(alice.did, {
      headline: 'Balcony garden v3',
      photosAlt: ['kept', 'added'],
      banner: { data: JPEG_BYTES, mime: 'image/jpeg' },
      photos: [{ keep: 0 }, { data: PNG_BYTES_2, mime: 'image/png' }],
    });
    const changed = await service.getHome(alice.did, alice.did);
    expect(changed?.banner).toMatchObject({ mimeType: 'image/jpeg', size: JPEG_BYTES.byteLength });
    expect(changed?.banner?.cid).not.toBe(home1?.banner?.cid);
    expect(changed?.photos).toHaveLength(2);
    expect(changed?.photos?.[0]?.cid).toBe(home1?.photos?.[0]?.cid);
    expect(changed?.photos?.[1]?.cid).not.toBe(home1?.photos?.[1]?.cid);
    expect(changed?.photos?.[1]).toMatchObject({
      mimeType: 'image/png',
      size: PNG_BYTES_2.byteLength,
    });

    // Remove one photo via its keep index.
    await service.putHome(alice.did, { photos: [{ keep: 1 }], photosAlt: ['added'] });
    const onePhoto = await service.getHome(alice.did, alice.did);
    expect(onePhoto?.photos).toHaveLength(1);
    expect(onePhoto?.photos?.[0]?.cid).toBe(changed?.photos?.[1]?.cid);
    expect(onePhoto?.banner?.cid).toBe(changed?.banner?.cid);

    // Remove the banner and all photos.
    await service.putHome(alice.did, { headline: 'Bare', banner: null, photos: [] });
    const bare = await service.getHome(alice.did, alice.did);
    expect(bare?.payload).toEqual({ v: 1, headline: 'Bare' });
    expect(bare?.banner).toBeUndefined();
    expect(bare?.photos).toBeUndefined();

    await service.deleteHome(alice.did);
    expect(await service.getHome(alice.did, alice.did)).toBeNull();
    await expect(service.deleteHome(alice.did)).resolves.toBeUndefined();

    // Deleting a home for an account with no personal space is also a no-op.
    const loner = await createAccount('loner');
    await expect(service.deleteHome(loner.did)).resolves.toBeUndefined();
  });

  it('D42 putHome validates payload, blobs, keep indexes and alt alignment before uploading', async () => {
    const { service, people } = await setupPersonal(['alice']);
    const { alice } = people;
    const blobsBefore = countBlobFiles();

    await expect(
      service.putHome(alice.did, { headline: 'x'.repeat(65) }),
    ).rejects.toThrow(/exceeds 64 graphemes/);
    await expect(
      service.putHome(alice.did, {
        headline: 'Bad link',
        links: [{ title: 'Insecure', url: 'http://example.org' }],
      }),
    ).rejects.toThrow(/https scheme/);
    await expect(
      service.putHome(alice.did, {
        headline: 'Bad banner type',
        banner: { data: PNG_BYTES, mime: 'application/octet-stream' },
      }),
    ).rejects.toThrow(/unsupported type/);
    await expect(
      service.putHome(alice.did, {
        headline: 'Not an image',
        banner: { data: new TextEncoder().encode('not an image'), mime: 'image/png' },
      }),
    ).rejects.toThrow(/not a JPEG, PNG or WebP/);
    await expect(
      service.putHome(alice.did, {
        headline: 'Mismatched type',
        banner: { data: PNG_BYTES, mime: 'image/jpeg' },
      }),
    ).rejects.toThrow(/does not match/);
    await expect(
      service.putHome(alice.did, {
        headline: 'Oversized',
        photos: [{ data: new Uint8Array(10 * 1024 * 1024 + 1), mime: 'image/png' }],
      }),
    ).rejects.toThrow(/exceeds/);
    await expect(
      service.putHome(alice.did, {
        headline: 'Too many',
        photos: [
          { data: PNG_BYTES, mime: 'image/png' },
          { data: PNG_BYTES, mime: 'image/png' },
          { data: PNG_BYTES, mime: 'image/png' },
          { data: PNG_BYTES, mime: 'image/png' },
          { data: PNG_BYTES, mime: 'image/png' },
        ],
      }),
    ).rejects.toThrow(/at most 4 photos/);
    await expect(
      service.putHome(alice.did, { headline: 'Bad keep', photos: [{ keep: 0 }] }),
    ).rejects.toThrow(/out of range/);
    await expect(
      service.putHome(alice.did, { headline: 'Bad alt', photosAlt: ['one'] }),
    ).rejects.toThrow(/one alt string per photo/);

    expect(countBlobFiles()).toBe(blobsBefore);
    expect(await service.getHome(alice.did, alice.did)).toBeNull();
  });

  it('D42 resolveActor resolves handles through resolveHandle and passes DIDs through', async () => {
    const { service, people } = await setupPersonal(['alice', 'bob']);
    const { alice, bob } = people;

    expect(await service.resolveActor(bob.did, alice.handle)).toBe(alice.did);
    expect(await service.resolveActor(bob.did, `@${alice.handle.toUpperCase()}`)).toBe(alice.did);
    expect(await service.resolveActor(bob.did, alice.did)).toBe(alice.did);
    expect(await service.resolveActor(bob.did, 'not a handle')).toBeNull();
    expect(await service.resolveActor(bob.did, 'missing-handle.test')).toBeNull();
  });

  it('D42 profile save fans the profile copy out to verified friends best-effort', async () => {
    const { service, people, spaceUris } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob, carol } = people;
    await makeMutuals(service, alice, bob);
    await makeMutuals(service, alice, carol);

    expect((await service.getProfile(bob.did, alice.did))?.displayName).toBe('Alice');
    expect((await service.getProfile(carol.did, alice.did))?.displayName).toBe('Alice');

    await service.putProfile(alice.did, 'Alice Edited', 'edited bio');
    expect(await service.getProfile(bob.did, alice.did)).toMatchObject({
      displayName: 'Alice Edited',
      bio: 'edited bio',
    });
    expect(await service.getProfile(carol.did, alice.did)).toMatchObject({
      displayName: 'Alice Edited',
      bio: 'edited bio',
    });

    // Delete Carol's space while the mutual cache still considers the pair
    // verified: Carol's copy refresh fails, Bob's succeeds, and the profile
    // save itself still resolves.
    const carolSpaceUri = spaceUris.get(carol.did)!;
    const manager = new SpaceManager(carol.agent as never, carolSpaceUri);
    await manager.deleteSpace();

    await expect(
      service.putProfile(alice.did, 'Alice Solo', 'solo bio'),
    ).resolves.toMatchObject({ uri: expect.stringContaining(`/${profile.$type}/self`) });
    expect(await service.getProfile(bob.did, alice.did)).toMatchObject({
      displayName: 'Alice Solo',
      bio: 'solo bio',
    });
    expect(
      (await service.getProfile(carol.did, alice.did))?.displayName,
    ).not.toBe('Alice Solo');
  });

  it('D42 profile saves keep, replace and remove the space avatar and still fan out copies', async () => {
    const { service, people } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob } = people;
    await makeMutuals(service, alice, bob);

    const created = await service.putProfile(alice.did, 'Alice', 'alice bio', {
      data: PNG_BYTES,
      mime: 'image/png',
    });
    expect(created.uri).toContain(`/${profile.$type}/self`);
    const firstAvatar = (await service.getProfile(alice.did, alice.did))?.avatar;
    expect(firstAvatar).toMatchObject({ mimeType: 'image/png', size: PNG_BYTES.byteLength });
    const firstLookup = await service.getAvatar(alice.did, alice.did);
    expect(firstLookup).toMatchObject({ mimeType: 'image/png', version: firstAvatar?.cid });
    expect(firstLookup?.data).toEqual(PNG_BYTES);

    // Text-only save (avatar undefined) keeps the avatar blob ref, refreshes
    // the friend copy best-effort and invalidates cached avatar lookups.
    await service.putProfile(alice.did, 'Alice Edited', 'edited bio');
    const kept = await service.getProfile(alice.did, alice.did);
    expect(kept).toMatchObject({ displayName: 'Alice Edited', bio: 'edited bio' });
    expect(kept?.avatar).toMatchObject({ cid: firstAvatar?.cid, size: PNG_BYTES.byteLength });
    const bobCopy = await service.getProfile(bob.did, alice.did);
    expect(bobCopy).toMatchObject({ displayName: 'Alice Edited', bio: 'edited bio' });
    const keptLookup = await service.getAvatar(alice.did, alice.did);
    expect(keptLookup).toMatchObject({ version: firstAvatar?.cid });
    expect(keptLookup?.data).toEqual(PNG_BYTES);

    // An uploaded avatar replaces the blob ref; the mutual sees the new bytes.
    await service.putProfile(alice.did, 'Alice Edited', 'edited bio', {
      data: PNG_BYTES_2,
      mime: 'image/png',
    });
    const replaced = (await service.getProfile(alice.did, alice.did))?.avatar;
    expect(replaced?.cid).not.toBe(firstAvatar?.cid);
    expect(replaced).toMatchObject({ mimeType: 'image/png', size: PNG_BYTES_2.byteLength });
    const replacedLookup = await service.getAvatar(bob.did, alice.did);
    expect(replacedLookup).toMatchObject({ mimeType: 'image/png', version: replaced?.cid });
    expect(replacedLookup?.data).toEqual(PNG_BYTES_2);
    expect((await service.getProfile(bob.did, alice.did))?.displayName).toBe('Alice Edited');

    // null removes the avatar from the record with the copy still refreshed.
    await service.putProfile(alice.did, 'Alice Solo', 'solo bio', null);
    expect((await service.getProfile(alice.did, alice.did))?.avatar).toBeUndefined();
    expect(await service.getProfile(bob.did, alice.did)).toMatchObject({
      displayName: 'Alice Solo',
      bio: 'solo bio',
    });
    expect((await service.getProfile(bob.did, alice.did))?.avatar).toBeUndefined();
    // A mutual's resolved member identity carries the edited fields and, while
    // set, the avatar from the subject's own space profile.
    expect(await service.getMemberProfile(bob.did, alice.did)).toMatchObject({
      displayName: 'Alice Solo',
      bio: 'solo bio',
    });
    expect((await service.getMemberProfile(bob.did, alice.did))?.avatar).toBeUndefined();
    await service.putProfile(alice.did, 'Alice Solo', 'solo bio', {
      data: PNG_BYTES_2,
      mime: 'image/png',
    });
    const member = await service.getMemberProfile(bob.did, alice.did);
    expect(member).toMatchObject({ displayName: 'Alice Solo', bio: 'solo bio' });
    expect(member?.avatar).toMatchObject({ mimeType: 'image/png', size: PNG_BYTES_2.byteLength });
  });

  it('D42 profile avatar and home banner/photos are pinned permanent space blobs', async () => {
    const { service, people } = await setupPersonal(['alice']);
    const { alice } = people;

    await service.putProfile(alice.did, 'Alice Photo', 'bio', {
      data: PNG_BYTES,
      mime: 'image/png',
    });
    const avatarCid = (await service.getProfile(alice.did, alice.did))?.avatar?.cid;
    expect(avatarCid).toBeTruthy();

    await service.putHome(alice.did, {
      headline: 'Photos',
      banner: { data: PNG_BYTES, mime: 'image/png' },
      photos: [{ data: JPEG_BYTES, mime: 'image/jpeg' }],
      photosAlt: ['one'],
    });
    const written = await service.getHome(alice.did, alice.did);
    const bannerCid = written?.banner?.cid;
    const photoCid = written?.photos?.[0]?.cid;
    expect(bannerCid).toBeTruthy();
    expect(photoCid).toBeTruthy();

    const expected: [label: string, cid: string, collection: string][] = [
      ['avatar', avatarCid!, profile.$type],
      ['banner', bannerCid!, home.$type],
      ['photo', photoCid!, home.$type],
    ];
    await readActorDb(alice.did, (db) => {
      const blobRow = db.prepare('SELECT cid, tempKey FROM blob WHERE cid = ?');
      const pinRows = db.prepare('SELECT blobCid, recordUri FROM space_record_blob WHERE blobCid = ?');
      for (const [label, cid, collection] of expected) {
        expect(blobRow.get(cid), `${label} blob row`).toMatchObject({ cid, tempKey: null });
        const pins = pinRows.all(cid) as { blobCid: string; recordUri: string }[];
        expect(
          pins.some((row) => row.recordUri.includes(`/${collection}/self`)),
          `${label} pinned to ${collection}/self`,
        ).toBe(true);
      }
    });
  });

  it('D42 avatar resolution prefers a set space profile avatar and falls back to the public Bluesky avatar', async () => {
    const { service, env, unavailable, people } = await setupPersonal(['alice', 'bob', 'carol']);
    const { alice, bob, carol } = people;
    const spaceAvatar = await service.putProfile(alice.did, 'Alice', 'alice bio', {
      data: PNG_BYTES,
      mime: 'image/png',
    });
    expect(spaceAvatar.uri).toContain(`/${profile.$type}/self`);
    await makeMutuals(service, alice, bob);

    const publicAvatar = {
      data: JPEG_BYTES,
      mimeType: 'image/jpeg' as const,
      version: 'public-avatar',
    };
    const stubPublic: PublicProfileService = {
      lookup: async () => ({ handle: 'alice.test', displayName: 'Public Alice' }),
      lookupMany: async (dids) =>
        new Map(dids.map((did) => [did, { handle: 'alice.test' as string }])),
      getAvatar: async () => publicAvatar,
    };
    const avatarService = createTestService(env, unavailable, undefined, stubPublic);

    // Own and mutual viewers see the set space profile avatar.
    const own = await avatarService.getAvatar(alice.did, alice.did);
    expect(own).toMatchObject({ mimeType: 'image/png' });
    expect(own?.data).toEqual(PNG_BYTES);
    const mutual = await avatarService.getAvatar(bob.did, alice.did);
    expect(mutual).toMatchObject({ mimeType: 'image/png' });
    expect(mutual?.data).toEqual(PNG_BYTES);

    // A non-mutual viewer cannot read the space profile and falls back to the
    // public Bluesky avatar.
    const publicOnly = await avatarService.getAvatar(carol.did, alice.did);
    expect(publicOnly).toMatchObject({ mimeType: 'image/jpeg', version: 'public-avatar' });
    expect(publicOnly?.data).toEqual(JPEG_BYTES);

    // No space profile avatar also falls back to the public avatar.
    const noSpaceAvatar = await avatarService.getAvatar(carol.did, carol.did);
    expect(noSpaceAvatar).toMatchObject({ mimeType: 'image/jpeg', version: 'public-avatar' });
  });
});
