import { describe, expect, it } from 'vitest';
import {
  MEMBER_COLLECTION,
  PROFILE_COLLECTION,
  STORY_COLLECTION,
  STORY_COMMENT_COLLECTION,
} from '../src/data/records';
import { ownSpaceUri } from '../src/data/spaces';
import { storyRecordUri } from '../src/data/stories';
import {
  createStoryComment,
  listStoryComments,
  type CommentDeps,
} from '../src/data/comments';
import {
  decodeProfilePayload,
  decodeStoryCommentPayload,
  encodeProfilePayload,
  encodeStoryCommentPayload,
  encodeStoryPayload,
} from '../../shared/payload';
import {
  FakeStoriesWorld,
  fakeIdentity,
  fakeMutuals,
  makeViewer,
  type FakeIdentity,
  type FakeMutuals,
} from './fake-stories-world';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';
const DAVE = 'did:plc:dave';
const ALICE_SPACE = ownSpaceUri(ALICE);

const PNG_BLOB = {
  $type: 'blob',
  ref: { $link: 'bafystoryimage' },
  mimeType: 'image/png',
  size: 10,
};
const STORY_RKEY = 'story1';
const STORY_CID = 'cid-story1';
const STORY_URI = storyRecordUri(ALICE, STORY_RKEY);
const STORY_EXPIRES = '2026-12-25T13:00:00.000Z';
const NOW = '2026-12-25T12:00:00.000Z';

function seedStory(
  world: FakeStoriesWorld,
  input: {
    spaceUri?: string;
    repo?: string;
    rkey?: string;
    cid?: string;
    createdAt?: string;
    expiresAt?: string;
    text?: string;
  } = {},
): void {
  const spaceUri = input.spaceUri ?? ALICE_SPACE;
  const repo = input.repo ?? ALICE;
  const rkey = input.rkey ?? STORY_RKEY;
  world.storeFor(spaceUri, repo).putStored({
    collection: STORY_COLLECTION,
    rkey,
    cid: input.cid ?? STORY_CID,
    value: {
      $type: STORY_COLLECTION,
      image: PNG_BLOB,
      createdAt: input.createdAt ?? '2026-12-25T10:00:00.000Z',
      expiresAt: input.expiresAt ?? STORY_EXPIRES,
      payload: encodeStoryPayload(input.text !== undefined ? { text: input.text } : {}),
    },
  });
}

function seedComment(
  world: FakeStoriesWorld,
  input: {
    repo: string;
    rkey: string;
    storyUri?: string;
    storyCid?: string;
    createdAt?: string;
    expiresAt?: string;
    text?: string;
    payload?: string;
    spaceUri?: string;
    cid?: string;
  },
): void {
  const spaceUri = input.spaceUri ?? ALICE_SPACE;
  world.storeFor(spaceUri, input.repo).putStored({
    collection: STORY_COMMENT_COLLECTION,
    rkey: input.rkey,
    cid: input.cid ?? `cid-${input.rkey}`,
    value: {
      $type: STORY_COMMENT_COLLECTION,
      story: {
        $type: 'com.atproto.repo.strongRef',
        uri: input.storyUri ?? STORY_URI,
        cid: input.storyCid ?? STORY_CID,
      },
      createdAt: input.createdAt ?? '2026-12-25T10:05:00.000Z',
      expiresAt: input.expiresAt ?? STORY_EXPIRES,
      payload:
        input.payload ??
        encodeStoryCommentPayload({ text: input.text ?? 'comment text' }),
    },
  });
}

function seedMember(
  world: FakeStoriesWorld,
  input: {
    spaceUri?: string;
    repo?: string;
    rkey?: string;
    subject?: string;
    role?: string;
    addedAt?: string;
  } = {},
): void {
  const spaceUri = input.spaceUri ?? ALICE_SPACE;
  const repo = input.repo ?? ALICE;
  const subject = input.subject ?? BOB;
  world.storeFor(spaceUri, repo).putStored({
    collection: MEMBER_COLLECTION,
    rkey: input.rkey ?? subject,
    cid: `cid-member-${subject}`,
    value: {
      $type: MEMBER_COLLECTION,
      subject,
      role: input.role ?? 'friend',
      addedAt: input.addedAt ?? '2026-12-25T09:00:00.000Z',
    },
  });
}

function seedProfile(
  world: FakeStoriesWorld,
  input: {
    spaceUri?: string;
    repo: string;
    displayName: string;
    bio?: string;
    avatar?: unknown;
  },
): void {
  const spaceUri = input.spaceUri ?? ALICE_SPACE;
  world.storeFor(spaceUri, input.repo).putStored({
    collection: PROFILE_COLLECTION,
    rkey: 'self',
    cid: `cid-profile-${input.repo}`,
    value: {
      $type: PROFILE_COLLECTION,
      updatedAt: '2026-12-25T09:30:00.000Z',
      payload: encodeProfilePayload({
        displayName: input.displayName,
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
      }),
      ...(input.avatar !== undefined ? { avatar: input.avatar as never } : {}),
    },
  });
}

function depsFor(
  world: FakeStoriesWorld,
  viewerDid: string,
  options: { identity?: FakeIdentity; mutuals?: FakeMutuals } = {},
): { deps: CommentDeps; mutuals: FakeMutuals } {
  const viewer = makeViewer(world, viewerDid);
  const mutuals = options.mutuals ?? fakeMutuals();
  return {
    deps: {
      spaces: viewer.spaces,
      identity: options.identity ?? fakeIdentity(),
      mutuals,
    },
    mutuals,
  };
}

describe('listStoryComments (D38 slice B)', () => {
  it('allows the owner and verified mutuals and denies non-mutuals', async () => {
    const world = new FakeStoriesWorld();
    world.ensurePersonalSpace(ALICE);
    seedStory(world);
    seedMember(world);
    const ref = { uri: STORY_URI, cid: STORY_CID };

    const owner = depsFor(world, ALICE);
    await expect(listStoryComments(ALICE, ref, owner.deps, { now: NOW })).resolves.toEqual({
      items: [],
      errors: [],
    });
    expect(owner.mutuals.verifyCalls).toEqual([]);

    const mutual = depsFor(world, BOB, { mutuals: fakeMutuals({ mutual: [ALICE] }) });
    await expect(listStoryComments(BOB, ref, mutual.deps, { now: NOW })).resolves.toEqual({
      items: [],
      errors: [],
    });
    expect(mutual.mutuals.verifyCalls).toEqual([{ viewerDid: BOB, otherDid: ALICE }]);

    const denied = depsFor(world, CAROL, { mutuals: fakeMutuals() });
    await expect(listStoryComments(CAROL, ref, denied.deps, { now: NOW })).rejects.toThrow(
      'not a mutual',
    );
    expect(denied.mutuals.verifyCalls).toEqual([{ viewerDid: CAROL, otherDid: ALICE }]);
  });

  it('collects owner and roster comments, filters invalid ones, cleans own expired comments, sorts and joins authors', async () => {
    const world = new FakeStoriesWorld();
    world.ensurePersonalSpace(ALICE);
    seedStory(world);
    seedMember(world, { subject: BOB });
    seedMember(world, { subject: CAROL, role: 'member' });
    seedMember(world, { rkey: 'malformed', subject: '' });
    seedProfile(world, { repo: ALICE, displayName: 'Alice Space', bio: 'alice bio' });
    seedProfile(world, { repo: BOB, displayName: 'Bob Space', bio: 'bob bio' });

    // Owner active comment + one expired owner comment (kept because the
    // viewer is not the owner viewing as Bob).
    seedComment(world, {
      repo: ALICE,
      rkey: 'c-owner',
      createdAt: '2026-12-25T10:01:00.000Z',
      text: 'owner hi',
    });
    seedComment(world, {
      repo: ALICE,
      rkey: 'c-owner-expired',
      createdAt: '2026-12-25T09:00:00.000Z',
      expiresAt: '2026-12-25T11:00:00.000Z',
      text: 'owner stale',
    });
    // Mutual Bob: two active comments (tie on createdAt sorted by rkey) and an
    // expired own comment that is hidden and cleaned up.
    seedComment(world, {
      repo: BOB,
      rkey: 'c-bob-1',
      createdAt: '2026-12-25T10:05:00.000Z',
      text: 'bob one',
    });
    seedComment(world, {
      repo: BOB,
      rkey: 'c-bob-2',
      createdAt: '2026-12-25T10:05:00.000Z',
      text: 'bob two',
    });
    seedComment(world, {
      repo: BOB,
      rkey: 'c-bob-expired',
      createdAt: '2026-12-25T09:05:00.000Z',
      expiresAt: '2026-12-25T11:00:00.000Z',
      text: 'bob stale',
    });
    // Hidden invalid variants.
    seedComment(world, {
      repo: BOB,
      rkey: 'c-after-story',
      createdAt: '2026-12-25T10:06:00.000Z',
      expiresAt: '2026-12-25T13:00:01.000Z',
      text: 'expires after story',
    });
    seedComment(world, {
      repo: BOB,
      rkey: 'c-bad-payload',
      createdAt: '2026-12-25T10:07:00.000Z',
      payload: 'not-json',
    });
    seedComment(world, {
      repo: BOB,
      rkey: 'c-wrong-uri',
      createdAt: '2026-12-25T10:08:00.000Z',
      storyUri: storyRecordUri(ALICE, 'other-story'),
      text: 'wrong uri',
    });
    seedComment(world, {
      repo: BOB,
      rkey: 'c-wrong-cid',
      createdAt: '2026-12-25T10:09:00.000Z',
      storyCid: 'cid-other',
      text: 'wrong cid',
    });
    // Comments from repos not on the owner's friend roster are not read.
    seedComment(world, {
      repo: CAROL,
      rkey: 'c-carol',
      createdAt: '2026-12-25T10:10:00.000Z',
      text: 'carol not friend',
    });
    seedComment(world, {
      repo: DAVE,
      rkey: 'c-dave',
      createdAt: '2026-12-25T10:11:00.000Z',
      text: 'dave not on roster',
    });

    const identity = fakeIdentity({
      [ALICE]: { handle: 'alice.test' },
      [BOB]: {
        handle: 'bob.test',
        displayName: 'Bob Public',
        avatarCid: 'bafybobavatar',
        avatarMimeType: 'image/png',
        avatarSize: 64,
      },
    });
    const { deps } = depsFor(world, BOB, {
      identity,
      mutuals: fakeMutuals({ mutual: [ALICE] }),
    });

    const result = await listStoryComments(BOB, { uri: STORY_URI, cid: STORY_CID }, deps, {
      now: NOW,
    });

    expect(result.errors).toEqual([]);
    expect(result.items.map((item) => [item.rkey, item.text])).toEqual([
      ['c-owner', 'owner hi'],
      ['c-bob-1', 'bob one'],
      ['c-bob-2', 'bob two'],
    ]);
    expect(result.items[0]).toMatchObject({
      repo: ALICE,
      rkey: 'c-owner',
      storyUri: STORY_URI,
      createdAt: '2026-12-25T10:01:00.000Z',
      expiresAt: STORY_EXPIRES,
      cid: 'cid-c-owner',
      author: { displayName: 'Alice Space', bio: 'alice bio', handle: 'alice.test' },
    });
    expect(result.items[1]).toMatchObject({
      repo: BOB,
      rkey: 'c-bob-1',
      storyUri: STORY_URI,
      cid: 'cid-c-bob-1',
      author: {
        displayName: 'Bob Public',
        bio: 'bob bio',
        avatar: { cid: 'bafybobavatar', mimeType: 'image/png', size: 64 },
        handle: 'bob.test',
      },
    });

    // Bob's own expired comment was deleted; the owner's expired comment was
    // only hidden and remains stored in Alice's repo.
    expect(
      world.storedRecord(ALICE_SPACE, BOB, STORY_COMMENT_COLLECTION, 'c-bob-expired'),
    ).toBeUndefined();
    expect(
      world.storedRecord(ALICE_SPACE, ALICE, STORY_COMMENT_COLLECTION, 'c-owner-expired'),
    ).toBeDefined();
  });

  it('returns no items for story URI/CID mismatches and expired stories', async () => {
    const world = new FakeStoriesWorld();
    world.ensurePersonalSpace(ALICE);
    seedStory(world);
    seedMember(world);
    seedComment(world, { repo: BOB, rkey: 'c1', text: 'hello' });
    const ref = { uri: STORY_URI, cid: STORY_CID };

    const owner = depsFor(world, ALICE);

    // CID mismatch.
    await expect(
      listStoryComments(ALICE, { uri: STORY_URI, cid: 'cid-wrong' }, owner.deps, { now: NOW }),
    ).resolves.toEqual({ items: [], errors: [] });

    // Story expired at now.
    await expect(
      listStoryComments(ALICE, ref, owner.deps, { now: '2026-12-25T13:00:00.000Z' }),
    ).resolves.toEqual({ items: [], errors: [] });

    // URI mismatch: the fetched target claims a different canonical URI.
    world.hooks.afterGet = (ctx, result) => {
      if (ctx.collection === STORY_COLLECTION && ctx.rkey === STORY_RKEY && ctx.repo === ALICE) {
        return { ...result, uri: storyRecordUri(ALICE, 'other-story') };
      }
      return result;
    };
    const owner2 = depsFor(world, ALICE);
    await expect(listStoryComments(ALICE, ref, owner2.deps, { now: NOW })).resolves.toEqual({
      items: [],
      errors: [],
    });
  });
});

describe('createStoryComment (D38 slice B)', () => {
  it('allows the owner and a verified mutual, copies story expiry, writes the strongRef and payload', async () => {
    const world = new FakeStoriesWorld();
    world.ensurePersonalSpace(ALICE);
    seedStory(world);
    seedMember(world);

    // Owner comment.
    const owner = depsFor(world, ALICE);
    const ownResult = await createStoryComment(
      ALICE,
      { uri: STORY_URI, cid: STORY_CID },
      'own note',
      owner.deps,
      { now: NOW },
    );
    expect(owner.mutuals.verifyCalls).toEqual([]);
    const ownRkey = ownResult.uri.split('/').pop();
    expect(ownResult.uri).toBe(
      `at:space/${ALICE}/space.chatmo.community/self/${ALICE}/${STORY_COMMENT_COLLECTION}/${ownRkey}`,
    );
    const ownStored = world.storedRecord(
      ALICE_SPACE,
      ALICE,
      STORY_COMMENT_COLLECTION,
      ownRkey ?? '',
    );
    expect(ownStored?.cid).toBe(ownResult.cid);
    expect(decodeStoryCommentPayload((ownStored?.value as { payload: string }).payload).text).toBe(
      'own note',
    );

    // Mutual comment copies the target expiry and strongRef.
    const mutual = depsFor(world, BOB, { mutuals: fakeMutuals({ mutual: [ALICE] }) });
    const result = await createStoryComment(
      BOB,
      { uri: STORY_URI, cid: STORY_CID },
      'great shot',
      mutual.deps,
      { now: NOW },
    );
    expect(mutual.mutuals.verifyCalls).toEqual([{ viewerDid: BOB, otherDid: ALICE }]);
    const rkey = result.uri.split('/').pop();
    expect(result.uri).toBe(
      `at:space/${ALICE}/space.chatmo.community/self/${BOB}/${STORY_COMMENT_COLLECTION}/${rkey}`,
    );
    const stored = world.storedRecord(
      ALICE_SPACE,
      BOB,
      STORY_COMMENT_COLLECTION,
      rkey ?? '',
    );
    expect(stored?.cid).toBe(result.cid);
    expect(stored?.value).toMatchObject({
      $type: STORY_COMMENT_COLLECTION,
      story: {
        $type: 'com.atproto.repo.strongRef',
        uri: STORY_URI,
        cid: STORY_CID,
      },
      createdAt: NOW,
      expiresAt: STORY_EXPIRES,
    });
    expect(decodeStoryCommentPayload((stored?.value as { payload: string }).payload).text).toBe(
      'great shot',
    );
  });

  it('copies the viewer profile into the owner space best-effort without avatars', async () => {
    const world = new FakeStoriesWorld();
    world.ensurePersonalSpace(ALICE);
    world.ensurePersonalSpace(BOB);
    seedStory(world);
    seedMember(world);
    world.hooks.beforePut = (ctx) => {
      if (ctx.collection === STORY_COMMENT_COLLECTION) {
        throw new Error('comment writes should use create, not put');
      }
    };
    seedProfile(world, {
      spaceUri: ownSpaceUri(BOB),
      repo: BOB,
      displayName: 'Bob Own',
      bio: 'own bio',
      avatar: PNG_BLOB,
    });
    const mutual = depsFor(world, BOB, { mutuals: fakeMutuals({ mutual: [ALICE] }) });

    await createStoryComment(BOB, { uri: STORY_URI, cid: STORY_CID }, 'hello', mutual.deps, {
      now: NOW,
    });

    const copied = world.storedRecord(ALICE_SPACE, BOB, PROFILE_COLLECTION, 'self');
    expect(copied).toBeDefined();
    const value = copied?.value as { payload: string; updatedAt: string; avatar?: unknown };
    expect(value.updatedAt).toBe(NOW);
    expect(value.avatar).toBeUndefined();
    expect(decodeProfilePayload(value.payload)).toEqual({
      v: 1,
      displayName: 'Bob Own',
      bio: 'own bio',
    });
  });

  it('still creates the comment when the profile copy fails', async () => {
    const world = new FakeStoriesWorld();
    world.ensurePersonalSpace(ALICE);
    world.ensurePersonalSpace(BOB);
    seedStory(world);
    seedMember(world);
    seedProfile(world, {
      spaceUri: ownSpaceUri(BOB),
      repo: BOB,
      displayName: 'Bob Own',
    });
    world.hooks.beforePut = (ctx) => {
      if (ctx.collection === PROFILE_COLLECTION) {
        throw new Error('profile write failed');
      }
    };
    const mutual = depsFor(world, BOB, { mutuals: fakeMutuals({ mutual: [ALICE] }) });

    const result = await createStoryComment(
      BOB,
      { uri: STORY_URI, cid: STORY_CID },
      'still posts',
      mutual.deps,
      { now: NOW },
    );

    const rkey = result.uri.split('/').pop() ?? '';
    const stored = world.storedRecord(ALICE_SPACE, BOB, STORY_COMMENT_COLLECTION, rkey);
    expect(stored).toBeDefined();
    expect(
      world.storedRecord(ALICE_SPACE, BOB, PROFILE_COLLECTION, 'self'),
    ).toBeUndefined();
  });

  it('denies non-mutuals and rejects missing, mismatched or expired stories', async () => {
    const world = new FakeStoriesWorld();
    world.ensurePersonalSpace(ALICE);
    seedStory(world);
    seedMember(world);

    const denied = depsFor(world, CAROL, { mutuals: fakeMutuals() });
    await expect(
      createStoryComment(
        CAROL,
        { uri: STORY_URI, cid: STORY_CID },
        'nope',
        denied.deps,
        { now: NOW },
      ),
    ).rejects.toThrow('only mutuals can comment on this story');

    const owner = depsFor(world, ALICE);
    await expect(
      createStoryComment(ALICE, { uri: storyRecordUri(ALICE, 'missing'), cid: STORY_CID }, 'x', owner.deps, {
        now: NOW,
      }),
    ).rejects.toThrow('story not found');
    await expect(
      createStoryComment(ALICE, { uri: STORY_URI, cid: 'cid-wrong' }, 'x', owner.deps, {
        now: NOW,
      }),
    ).rejects.toThrow('story reference mismatch');
    await expect(
      createStoryComment(ALICE, { uri: STORY_URI }, 'x', owner.deps, { now: NOW }),
    ).rejects.toThrow('story reference mismatch');
    await expect(
      createStoryComment(ALICE, { uri: STORY_URI, cid: STORY_CID }, 'x', owner.deps, {
        now: '2026-12-25T13:00:00.000Z',
      }),
    ).rejects.toThrow('story has expired');

    world.hooks.afterGet = (ctx, result) => {
      if (ctx.collection === STORY_COLLECTION && ctx.rkey === STORY_RKEY && ctx.repo === ALICE) {
        return { ...result, uri: storyRecordUri(ALICE, 'other-story') };
      }
      return result;
    };
    const owner2 = depsFor(world, ALICE);
    await expect(
      createStoryComment(ALICE, { uri: STORY_URI, cid: STORY_CID }, 'x', owner2.deps, {
        now: NOW,
      }),
    ).rejects.toThrow('story reference mismatch');
  });
});
