import { describe, expect, it, vi } from 'vitest';
import {
  PROFILE_COLLECTION,
  STORY_COLLECTION,
} from '../src/data/records';
import { ownSpaceUri } from '../src/data/spaces';
import {
  STORY_TTL_MS,
  StoryUploadError,
  createOwnStory,
  getStoryFeed,
  parseStoryRecordUri,
  storyRecordUri,
  validateStoryUpload,
} from '../src/data/stories';
import {
  deleteExpiredStories,
  isExpiredStory,
  type ExpirableStoryEntry,
} from '../src/data/story-cleanup';
import { encodeProfilePayload, encodeStoryPayload, PayloadError } from '../../shared/payload';
import { MAX_MEDIA_BLOB_BYTES } from '../../shared/media-limits';
import { newStorySubmissionId } from '../../shared/story-submission';
import {
  FakeStoriesWorld,
  fakeIdentity,
  fakeMutuals,
  makeViewer,
} from './fake-stories-world';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';
const DAVE = 'did:plc:dave';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
const PNG_BLOB = {
  $type: 'blob',
  ref: { $link: 'bafyimage' },
  mimeType: 'image/png',
  size: PNG.byteLength,
};
const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);

function seedStory(
  world: FakeStoriesWorld,
  spaceUri: string,
  repo: string,
  input: {
    rkey: string;
    createdAt: string;
    expiresAt: string;
    text?: string;
    payload?: string;
    image?: unknown;
    cid?: string;
    valid?: boolean;
  },
): void {
  world.storeFor(spaceUri, repo).putStored({
    collection: STORY_COLLECTION,
    rkey: input.rkey,
    cid: input.cid ?? `cid-${input.rkey}`,
    value: {
      $type: STORY_COLLECTION,
      image: input.image ?? PNG_BLOB,
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
      payload:
        input.payload ??
        encodeStoryPayload(input.text !== undefined ? { text: input.text } : {}),
    },
    ...(input.valid !== undefined ? { valid: input.valid } : {}),
  });
}

async function seedProfile(
  world: FakeStoriesWorld,
  spaceUri: string,
  repo: string,
  input: { displayName: string; bio?: string; avatar?: unknown },
): Promise<void> {
  world.storeFor(spaceUri, repo).putStored({
    collection: PROFILE_COLLECTION,
    rkey: 'self',
    cid: `cid-profile-${repo}`,
    value: {
      $type: PROFILE_COLLECTION,
      updatedAt: '2026-12-25T10:00:00.000Z',
      payload: encodeProfilePayload({
        displayName: input.displayName,
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
      }),
      ...(input.avatar !== undefined ? { avatar: input.avatar as never } : {}),
    },
  });
}

describe('getStoryFeed (D38 slice B)', () => {
  it('returns only active own stories, cleans expired own records, ignores non-owner and malformed records, and orders newest first', async () => {
    const world = new FakeStoriesWorld();
    const aliceSpace = world.ensurePersonalSpace(ALICE);
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'a-old',
      createdAt: '2026-12-25T10:00:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'old active',
    });
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'a-new',
      createdAt: '2026-12-25T11:00:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'new active',
    });
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'a-expired',
      createdAt: '2026-12-25T09:00:00.000Z',
      expiresAt: '2026-12-25T11:59:59.000Z',
      text: 'expired',
    });
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'a-malformed-payload',
      createdAt: '2026-12-25T11:30:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      payload: 'not-json',
    });
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'a-invalid-record',
      createdAt: '2026-12-25T11:30:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'invalid',
      valid: false,
    });
    // A story authored in another repo inside Alice's space is not an owner
    // story and must never be listed in Alice's own feed.
    seedStory(world, aliceSpace, BOB, {
      rkey: 'b-non-owner',
      createdAt: '2026-12-25T11:45:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'not owner story',
    });

    const identity = fakeIdentity({ [ALICE]: { handle: 'alice.test', displayName: 'Alice' } });
    const mutuals = fakeMutuals();
    const feed = await getStoryFeed(
      ALICE,
      { spaces: makeViewer(world, ALICE).spaces, identity, mutuals },
      { now: NOW },
    );

    expect(feed.errors).toEqual([]);
    expect(feed.mutuals).toEqual([]);
    expect(feed.own.map((story) => story.rkey)).toEqual(['a-new', 'a-old']);
    expect(feed.own.map((story) => story.text)).toEqual(['new active', 'old active']);
    expect(feed.own[0]).toMatchObject({
      repo: ALICE,
      rkey: 'a-new',
      cid: 'cid-a-new',
      uri: storyRecordUri(ALICE, 'a-new'),
      image: { cid: 'bafyimage', mimeType: 'image/png', size: PNG.byteLength },
      author: { handle: 'alice.test', displayName: 'Alice' },
    });
    expect(world.storedRecord(aliceSpace, ALICE, STORY_COLLECTION, 'a-expired')).toBeUndefined();
    expect(world.storedRecord(aliceSpace, ALICE, STORY_COLLECTION, 'a-new')).toBeDefined();
    expect(world.storedRecord(aliceSpace, BOB, STORY_COLLECTION, 'b-non-owner')).toBeDefined();
    expect(mutuals.candidateCalls).toEqual([ALICE]);
  });

  it('treats opportunistic expired-story cleanup failure as non-fatal', async () => {
    const world = new FakeStoriesWorld();
    const aliceSpace = world.ensurePersonalSpace(ALICE);
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'dead',
      createdAt: '2026-12-25T09:00:00.000Z',
      expiresAt: '2026-12-25T10:00:00.000Z',
      text: 'dead',
    });
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'live',
      createdAt: '2026-12-25T11:00:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'live',
    });
    world.hooks.beforeDelete = (ctx) => {
      if (ctx.collection === STORY_COLLECTION && ctx.rkey === 'dead') {
        throw new Error('delete denied');
      }
    };

    const feed = await getStoryFeed(
      ALICE,
      { spaces: makeViewer(world, ALICE).spaces, identity: fakeIdentity(), mutuals: fakeMutuals() },
      { now: NOW },
    );

    expect(feed.own.map((story) => story.rkey)).toEqual(['live']);
    expect(feed.errors).toEqual([]);
    // The failed delete leaves the expired record stored, but it is still hidden.
    expect(world.storedRecord(aliceSpace, ALICE, STORY_COLLECTION, 'dead')).toBeDefined();
  });

  it('filters mutual candidates by the injected verifier, merges author identity, and orders mutual stories', async () => {
    const world = new FakeStoriesWorld();
    const aliceSpace = world.ensurePersonalSpace(ALICE);
    const carolSpace = world.ensurePersonalSpace(CAROL);
    const daveSpace = world.ensurePersonalSpace(DAVE);
    await seedProfile(world, aliceSpace, ALICE, {
      displayName: 'Alice Space',
      bio: 'space bio',
    });
    await seedProfile(world, carolSpace, CAROL, { displayName: 'Carol Space' });
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'alice-story',
      createdAt: '2026-12-25T10:00:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'alice',
    });
    seedStory(world, carolSpace, CAROL, {
      rkey: 'carol-story',
      createdAt: '2026-12-25T11:00:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'carol',
    });
    seedStory(world, daveSpace, DAVE, {
      rkey: 'dave-story',
      createdAt: '2026-12-25T11:30:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'dave',
    });
    seedStory(world, aliceSpace, BOB, {
      rkey: 'bob-in-alice-space',
      createdAt: '2026-12-25T11:45:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'non-owner in mutual space',
    });
    world.hooks.beforeList = (ctx) => {
      if (ctx.repo === DAVE) throw new Error('non-mutual space must not be listed');
    };
    const identity = fakeIdentity({
      [ALICE]: {
        handle: 'alice.test',
        pdsUrl: 'https://alice.example',
        displayName: 'Alice Public',
        avatarCid: 'bafyavatar',
        avatarMimeType: 'image/png',
        avatarSize: 42,
      },
    });
    const mutuals = fakeMutuals({
      candidates: [CAROL, ALICE, DAVE, BOB, CAROL],
      mutual: [ALICE, CAROL],
    });

    const feed = await getStoryFeed(
      BOB,
      { spaces: makeViewer(world, BOB).spaces, identity, mutuals },
      { now: NOW },
    );

    expect(feed.errors).toEqual([]);
    expect(feed.mutuals.map((story) => story.text)).toEqual(['carol', 'alice']);
    expect(feed.mutuals.map((story) => story.uri)).toEqual([
      storyRecordUri(CAROL, 'carol-story'),
      storyRecordUri(ALICE, 'alice-story'),
    ]);
    expect(feed.mutuals.find((story) => story.repo === ALICE)?.author).toEqual({
      displayName: 'Alice Public',
      bio: 'space bio',
      avatar: { cid: 'bafyavatar', mimeType: 'image/png', size: 42 },
      handle: 'alice.test',
    });
    expect(feed.mutuals.find((story) => story.repo === CAROL)?.author).toEqual({
      displayName: 'Carol Space',
    });
    expect(identity.profileCalls.find((call) => call.did === ALICE)?.pdsUrl).toBe(
      'https://alice.example',
    );
    expect(mutuals.candidateCalls).toEqual([BOB]);
    expect(mutuals.verifyCalls.map((call) => call.otherDid)).toEqual([ALICE, CAROL, DAVE]);
  });

  it('collects per-repo errors for a mutual space read failure and continues', async () => {
    const world = new FakeStoriesWorld();
    const aliceSpace = world.ensurePersonalSpace(ALICE);
    const carolSpace = world.ensurePersonalSpace(CAROL);
    seedStory(world, aliceSpace, ALICE, {
      rkey: 'a1',
      createdAt: '2026-12-25T10:00:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'alice',
    });
    seedStory(world, carolSpace, CAROL, {
      rkey: 'c1',
      createdAt: '2026-12-25T11:00:00.000Z',
      expiresAt: '2026-12-25T13:00:00.000Z',
      text: 'carol',
    });
    world.hooks.beforeList = (ctx) => {
      if (ctx.repo === ALICE && ctx.collection === STORY_COLLECTION) {
        throw new Error('space read failed');
      }
    };
    const mutuals = fakeMutuals({ candidates: [ALICE, CAROL], mutual: [ALICE, CAROL] });

    const feed = await getStoryFeed(
      BOB,
      { spaces: makeViewer(world, BOB).spaces, identity: fakeIdentity(), mutuals },
      { now: NOW },
    );

    expect(feed.errors).toEqual([{ repo: ALICE, message: 'space read failed' }]);
    expect(feed.mutuals.map((story) => story.text)).toEqual(['carol']);
  });
});

describe('createOwnStory (D38 slice B)', () => {
  function depsFor(world: FakeStoriesWorld, viewerDid: string) {
    const viewer = makeViewer(world, viewerDid);
    return { spaces: viewer.spaces, viewer };
  }

  it('rejects invalid uploads before touching the space or uploading', async () => {
    const world = new FakeStoriesWorld();
    const { spaces, viewer } = depsFor(world, ALICE);

    await expect(
      createOwnStory(ALICE, { image: new Uint8Array(0), mime: 'image/png' }, { spaces }),
    ).rejects.toMatchObject({ code: 'required' });
    await expect(
      createOwnStory(ALICE, { image: PNG, mime: 'image/gif' }, { spaces }),
    ).rejects.toMatchObject({ code: 'unsupported' });
    await expect(
      createOwnStory(ALICE, { image: PNG, mime: 'image/jpeg' }, { spaces }),
    ).rejects.toMatchObject({ code: 'unsupported' });

    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    await expect(
      createOwnStory(ALICE, { image: gif, mime: 'image/gif' }, { spaces }),
    ).rejects.toMatchObject({ code: 'unsupported' });

    const oversized = new Uint8Array(MAX_MEDIA_BLOB_BYTES + 1);
    oversized.set(PNG);
    const tooLarge = createOwnStory(ALICE, { image: oversized, mime: 'image/png' }, { spaces });
    await expect(tooLarge).rejects.toBeInstanceOf(StoryUploadError);
    await expect(
      createOwnStory(ALICE, { image: oversized, mime: 'image/png' }, { spaces }),
    ).rejects.toMatchObject({ code: 'too-large' });
    await expect(
      createOwnStory(ALICE, { image: PNG, mime: 'image/png', caption: 'a'.repeat(201) }, { spaces }),
    ).rejects.toBeInstanceOf(PayloadError);

    expect(() =>
      validateStoryUpload(new Uint8Array(0), 'image/png'),
    ).toThrow(StoryUploadError);
    expect(viewer.uploads).toHaveLength(0);
    expect(world.listCalls).toHaveLength(0);
    expect(world.createCalls).toHaveLength(0);
  });

  it('uses a valid submissionId as the record rkey, sets now/expiresAt, and uploads the image', async () => {
    const world = new FakeStoriesWorld();
    const { spaces, viewer } = depsFor(world, ALICE);
    const submissionId = newStorySubmissionId(NOW_MS);

    const result = await createOwnStory(
      ALICE,
      { image: PNG, mime: 'image/png', caption: 'hello world' },
      { spaces },
      { submissionId, now: NOW },
    );

    expect(result.uri).toBe(storyRecordUri(ALICE, submissionId));
    expect(result.cid).toMatch(/^bafy/);
    expect(viewer.uploads).toHaveLength(1);
    expect(viewer.uploads[0]?.body).toBe(PNG);
    expect(viewer.uploads[0]?.options?.encoding).toBe('image/png');

    const stored = world.storedRecord(ownSpaceUri(ALICE), ALICE, STORY_COLLECTION, submissionId);
    expect(stored).toBeDefined();
    expect(stored?.cid).toBe(result.cid);
    expect(stored?.value).toMatchObject({
      $type: STORY_COLLECTION,
      createdAt: NOW,
      expiresAt: new Date(NOW_MS + STORY_TTL_MS).toISOString(),
      payload: JSON.stringify({ v: 1, text: 'hello world' }),
      image: {
        $type: 'blob',
        ref: { $link: 'bafyuploaded1' },
        mimeType: 'image/png',
        size: PNG.byteLength,
      },
    });
    expect(new Date(NOW_MS + STORY_TTL_MS).toISOString()).toBe('2026-12-26T12:00:00.000Z');
  });

  it('falls back to a generated TID rkey for a missing or malformed submissionId', async () => {
    const world = new FakeStoriesWorld();
    const { spaces, viewer } = depsFor(world, ALICE);
    const result = await createOwnStory(
      ALICE,
      { image: PNG, mime: 'image/png' },
      { spaces },
      { submissionId: 'not-a-tid', now: NOW },
    );
    const parsed = parseStoryRecordUri(result.uri);
    expect(parsed.owner).toBe(ALICE);
    expect(parsed.rkey).not.toBe('not-a-tid');
    expect(parsed.rkey).toMatch(/^tid\d+$/);
    expect(viewer.uploads).toHaveLength(1);
    expect(world.storedRecord(ownSpaceUri(ALICE), ALICE, STORY_COLLECTION, parsed.rkey)).toBeDefined();
  });

  it('replays an existing submission-id story without uploading or creating again', async () => {
    const world = new FakeStoriesWorld();
    const aliceSpace = world.ensurePersonalSpace(ALICE);
    const { spaces, viewer } = depsFor(world, ALICE);
    const submissionId = newStorySubmissionId(NOW_MS);
    seedStory(world, aliceSpace, ALICE, {
      rkey: submissionId,
      cid: 'cid-existing',
      createdAt: '2026-12-25T08:00:00.000Z',
      expiresAt: '2026-12-25T20:00:00.000Z',
      text: 'original',
    });

    const result = await createOwnStory(
      ALICE,
      { image: PNG, mime: 'image/png', caption: 'retry' },
      { spaces },
      { submissionId, now: NOW },
    );

    expect(result).toEqual({ uri: storyRecordUri(ALICE, submissionId), cid: 'cid-existing' });
    expect(viewer.uploads).toHaveLength(0);
    const stored = world.storedRecord(aliceSpace, ALICE, STORY_COLLECTION, submissionId);
    expect(stored?.cid).toBe('cid-existing');
    expect((stored?.value as { payload: string }).payload).toContain('original');
  });

  it('replays the existing record when concurrent creation raises RecordAlreadyExists', async () => {
    const world = new FakeStoriesWorld();
    const aliceSpace = world.ensurePersonalSpace(ALICE);
    const { spaces, viewer } = depsFor(world, ALICE);
    const submissionId = newStorySubmissionId(NOW_MS);
    let seeded = false;
    world.hooks.beforeCreate = (ctx) => {
      if (
        !seeded &&
        ctx.repo === ALICE &&
        ctx.collection === STORY_COLLECTION &&
        ctx.rkey === submissionId
      ) {
        seeded = true;
        ctx.store.putStored({
          collection: STORY_COLLECTION,
          rkey: submissionId,
          cid: 'cid-raced',
          value: {
            $type: STORY_COLLECTION,
            image: PNG_BLOB,
            createdAt: NOW,
            expiresAt: new Date(NOW_MS + STORY_TTL_MS).toISOString(),
            payload: encodeStoryPayload({ text: 'raced' }),
          },
        });
        throw Object.assign(new Error('record already exists'), {
          error: 'RecordAlreadyExists',
          status: 400,
        });
      }
    };

    const result = await createOwnStory(
      ALICE,
      { image: PNG, mime: 'image/png', caption: 'race' },
      { spaces },
      { submissionId, now: NOW },
    );

    expect(result).toEqual({ uri: storyRecordUri(ALICE, submissionId), cid: 'cid-raced' });
    expect(viewer.uploads).toHaveLength(1);
    const stored = world.storedRecord(aliceSpace, ALICE, STORY_COLLECTION, submissionId);
    expect(stored?.cid).toBe('cid-raced');
    expect((stored?.value as { payload: string }).payload).toContain('raced');
  });
});

describe('deleteExpiredStories (D38 cleanup)', () => {
  it('recognizes expired timestamps and ignores unparseable values', () => {
    expect(isExpiredStory('2026-12-25T11:59:59.999Z', NOW)).toBe(true);
    expect(isExpiredStory('2026-12-25T12:00:00.000Z', NOW)).toBe(true);
    expect(isExpiredStory('2026-12-25T12:00:00.001Z', NOW)).toBe(false);
    expect(isExpiredStory('2026-12-25T14:00:00+02:00', NOW)).toBe(true);
    expect(isExpiredStory('not-a-date', NOW)).toBe(false);
    expect(isExpiredStory(undefined, NOW)).toBe(false);
    expect(isExpiredStory('2026-12-25T11:00:00.000Z', 'not-a-date')).toBe(false);
  });

  it('deletes only expired entries in the viewer repo and never mutates the input', async () => {
    const deleteRecord = vi.fn();
    const entries: ExpirableStoryEntry[] = [
      { repo: ALICE, rkey: 'own-expired', expiresAt: '2026-12-25T11:00:00.000Z' },
      { repo: ALICE, rkey: 'own-boundary', expiresAt: '2026-12-25T12:00:00.000Z' },
      { repo: ALICE, rkey: 'own-active', expiresAt: '2026-12-25T13:00:00.000Z' },
      { repo: ALICE, rkey: 'own-unparseable', expiresAt: 'not-a-date' },
      { repo: ALICE, rkey: 'own-missing', expiresAt: undefined },
      { repo: BOB, rkey: 'other-expired', expiresAt: '2026-12-24T12:00:00.000Z' },
    ];

    const result = await deleteExpiredStories({
      entries,
      viewerDid: ALICE,
      now: NOW,
      deleteRecord,
    });

    expect(result).toEqual({ deleted: 2, failed: 0, errors: [] });
    expect(deleteRecord.mock.calls.map(([entry]) => entry)).toEqual([
      { repo: ALICE, rkey: 'own-expired', expiresAt: '2026-12-25T11:00:00.000Z' },
      { repo: ALICE, rkey: 'own-boundary', expiresAt: '2026-12-25T12:00:00.000Z' },
    ]);
    expect(entries.map((entry) => entry.rkey)).toEqual([
      'own-expired',
      'own-boundary',
      'own-active',
      'own-unparseable',
      'own-missing',
      'other-expired',
    ]);
  });

  it('bounds concurrent deletes', async () => {
    const entries: ExpirableStoryEntry[] = Array.from({ length: 6 }, (_, index) => ({
      repo: ALICE,
      rkey: `r${index}`,
      expiresAt: '2026-12-25T11:00:00.000Z',
    }));
    const pending: Array<() => void> = [];
    let active = 0;
    let maxActive = 0;
    const deleteRecord = vi.fn(() => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      return new Promise<void>((resolve) => {
        pending.push(() => {
          active -= 1;
          resolve();
        });
      });
    });

    const resultPromise = deleteExpiredStories({
      entries,
      viewerDid: ALICE,
      now: NOW,
      deleteRecord,
      concurrency: 2,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(deleteRecord).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(2);

    let guard = 0;
    while (deleteRecord.mock.calls.length < entries.length || pending.length > 0) {
      guard += 1;
      if (guard > 100) throw new Error('cleanup concurrency test stalled');
      if (pending.length > 0) pending.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    }
    const result = await resultPromise;
    expect(result).toEqual({ deleted: 6, failed: 0, errors: [] });
    expect(maxActive).toBe(2);
  });

  it('collects delete failures and continues with the other deletes', async () => {
    const deleteRecord = vi.fn(async ({ rkey }: { rkey: string }) => {
      if (rkey === 'fails') throw new Error('permission denied');
    });
    const warn = vi.fn();
    const result = await deleteExpiredStories({
      entries: [
        { repo: ALICE, rkey: 'first', expiresAt: '2026-12-25T10:00:00.000Z' },
        { repo: ALICE, rkey: 'fails', expiresAt: '2026-12-25T10:30:00.000Z' },
        { repo: ALICE, rkey: 'last', expiresAt: '2026-12-25T11:00:00.000Z' },
      ],
      viewerDid: ALICE,
      now: NOW,
      deleteRecord,
      warn,
      concurrency: 2,
    });

    expect(deleteRecord).toHaveBeenCalledTimes(3);
    expect(result).toEqual({
      deleted: 2,
      failed: 1,
      errors: [{ repo: ALICE, rkey: 'fails', message: 'permission denied' }],
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('fails');
    expect(warn.mock.calls[0]?.[0]).toContain('permission denied');
  });
});
