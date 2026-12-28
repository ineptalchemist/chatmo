import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemberspacePolicyManager, SpaceClient, SpaceManager } from '@atproto/lex-space';
import { fakeSpaceView } from './fake-space';
import { FriendLocalStateStore } from './friend-local-state';
import { LegacyFriendsStore } from './legacy-friends';
import { NOT_ALLOWLISTED_ERROR } from './members';
import { RendezvousStore } from './rendezvous';
import { createSpaceService, directSpaceUriFor, MAX_STORY_COMMENT_REPOS, MAX_STORY_COMMENTS_PER_REPO, MAX_STORY_COMMENTS } from './space';
import { encodeStoryCommentPayload } from './payload';
import { buildReplyRef, storyRecordUri, type StrongRef } from './space-view';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const carol = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';
const dave = 'did:plc:y8z2a4b6c8d2e4f6g8h2j4k6';
const outsider = 'did:plc:notamember1234567890abcdef';

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('condition was not reached');
}

function fakeAgentSession(did: string) {
  return {
    did,
    fetchHandler: async () => new Response(JSON.stringify({ spaces: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  };
}

const policyTestDbs: DatabaseSync[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  while (policyTestDbs.length > 0) policyTestDbs.pop()?.close();
});

const target: StrongRef = {
  uri: 'at://did:plc:replyrootexample123456789/space.chatmo.post/root',
  cid: 'bafybeifakerootcid',
};

describe('reply ref helper', () => {
  it('sets root = parent = target for a top-level reply', () => {
    expect(buildReplyRef(target)).toEqual({ root: target, parent: target });
  });

  it('copies root from the target record for a nested reply', () => {
    const targetReply = { root: { ...target }, parent: { ...target } };
    const nestedTarget: StrongRef = {
      uri: 'at://did:plc:replyparentexample12345678/space.chatmo.post/parent',
      cid: 'bafybeifakeparentcid',
    };

    expect(buildReplyRef(nestedTarget, targetReply)).toEqual({
      root: target,
      parent: nestedTarget,
    });
  });
});

describe('fake SpaceView replies', () => {
  it('creates top-level and nested replies with the right root and parent', async () => {
    const did = bob;
    const root = await fakeSpaceView.createPost(did, 'root post');
    const first = await fakeSpaceView.createReply(did, 'first reply', root.uri);
    await fakeSpaceView.createReply(did, 'second reply', first.uri);

    const replies = await fakeSpaceView.listReplies(did, root.uri);
    expect(replies.map((r) => r.text)).toEqual(['first reply', 'second reply']);

    const [firstReply, secondReply] = replies;
    expect(firstReply?.reply).toEqual({
      root: { uri: root.uri, cid: root.cid },
      parent: { uri: root.uri, cid: root.cid },
    });
    expect(secondReply?.reply).toEqual({
      root: { uri: root.uri, cid: root.cid },
      parent: { uri: first.uri, cid: first.cid },
    });
    expect((await fakeSpaceView.listThread(did, root.uri)).map((r) => r.rkey)).toEqual(
      replies.map((r) => r.rkey),
    );
  });

  it('accepts a strongRef target and rejects missing targets or invalid text', async () => {
    const did = carol;
    const root = await fakeSpaceView.createPost(did, 'target root');
    const ref: StrongRef = { uri: root.uri, cid: root.cid };
    await fakeSpaceView.createReply(did, 'strong ref reply', ref);

    const replies = await fakeSpaceView.listReplies(did, root.uri);
    expect(replies.map((r) => r.text)).toEqual(['strong ref reply']);
    expect(replies[0]?.reply.parent).toEqual(ref);

    await expect(
      fakeSpaceView.createReply(did, 'orphan', 'at://did:plc:missing/space.chatmo.post/nope'),
    ).rejects.toThrow(/reply target not found/);
    await expect(fakeSpaceView.createReply(did, '', ref)).rejects.toThrow(/at least 1 grapheme/);
  });

  it('returns fixture replies by root URI', async () => {
    const rootUri = 'at://did:plc:k72mqx4v5tz2b3n7w6r4yf2a/space.chatmo.post/3lbc7a2k4q2x';
    const replies = await fakeSpaceView.listReplies('did:plc:p4n7w3x2q6z5v4b3m2k7r6yf', rootUri);
    expect(replies.some((r) => r.rkey === '3lbc7e6r2t8m')).toBe(true);
  });
});

describe('fake SpaceView media', () => {
  const png = new Uint8Array([1, 2, 3, 4]);
  const webp = new Uint8Array([5, 6, 7]);

  it('creates media with 1..4 blobs, caption and alt text', async () => {
    const did = bob;
    const written = await fakeSpaceView.createMedia(
      did,
      [
        { data: png, mime: 'image/png' },
        { data: webp, mime: 'image/webp' },
      ],
      'Two photos',
      ['first alt', 'second alt'],
    );
    const rkey = written.uri.split('/').pop();
    const item = (await fakeSpaceView.listMedia(did)).items.find((m) => m.rkey === rkey);

    expect(item).toBeDefined();
    expect(item?.caption).toBe('Two photos');
    expect(item?.alt).toEqual(['first alt', 'second alt']);
    expect(item?.blobs).toHaveLength(2);
    expect(item?.blobs[0]).toMatchObject({ mimeType: 'image/png', size: png.byteLength });
    expect(item?.blobs[1]).toMatchObject({ mimeType: 'image/webp', size: webp.byteLength });
  });

  it('rejects invalid blob counts, types, sizes and alt arrays', async () => {
    const did = carol;
    const upload = { data: png, mime: 'image/png' };
    await expect(fakeSpaceView.createMedia(did, [])).rejects.toThrow(/between 1 and 4/);
    await expect(
      fakeSpaceView.createMedia(did, [upload, upload, upload, upload, upload]),
    ).rejects.toThrow(/between 1 and 4/);
    await expect(
      fakeSpaceView.createMedia(did, [{ data: png, mime: 'image/gif' }]),
    ).rejects.toThrow(/unsupported type/);
    await expect(
      fakeSpaceView.createMedia(did, [
        { data: new Uint8Array(10 * 1024 * 1024 + 1), mime: 'image/jpeg' },
      ]),
    ).rejects.toThrow(/exceeds/);
    await expect(
      fakeSpaceView.createMedia(did, [upload, upload], 'caption', ['only one']),
    ).rejects.toThrow(/one string per blob/);
  });
});

describe('fake SpaceView profiles', () => {
  it('round-trips display name, bio and avatar through put/get/list', async () => {
    const did = carol;
    const avatar = new Uint8Array([9, 8, 7, 6]);
    const written = await fakeSpaceView.putProfile(did, 'Nina', 'Neighbour', {
      data: avatar,
      mime: 'image/png',
    });
    expect(written.uri).toBe(`at://${did}/space.chatmo.profile/self`);

    const profile = await fakeSpaceView.getProfile(did);
    expect(profile).toMatchObject({
      did,
      rkey: 'self',
      displayName: 'Nina',
      bio: 'Neighbour',
    });
    expect(profile?.avatar).toMatchObject({ mimeType: 'image/png', size: avatar.byteLength });
    expect(profile?.updatedAt).toEqual(expect.any(String));

    const all = await fakeSpaceView.listProfiles(did);
    expect(all.filter((p) => p.did === did)).toHaveLength(1);
    expect(all.some((p) => p.displayName === 'Alice')).toBe(true);
  });

  it('updates the same literal:self profile in place', async () => {
    const did = dave;
    await fakeSpaceView.putProfile(did, 'First Name', 'First bio');
    await fakeSpaceView.putProfile(did, 'Second Name');

    const profile = await fakeSpaceView.getProfile(did, did);
    expect(profile?.displayName).toBe('Second Name');
    expect(profile?.bio).toBeUndefined();
    expect(profile?.avatar).toBeUndefined();
    expect((await fakeSpaceView.listProfiles(did)).filter((p) => p.did === did)).toHaveLength(1);
  });

  it('D42 keeps, removes and replaces the avatar across profile saves', async () => {
    const did = carol;
    const firstPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const secondPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);

    await fakeSpaceView.putProfile(did, 'Carol', 'bio', { data: firstPng, mime: 'image/png' });
    const uploaded = (await fakeSpaceView.getProfile(did, did))?.avatar;
    expect(uploaded).toMatchObject({ mimeType: 'image/png', size: firstPng.byteLength });

    // Text-only save (avatar undefined) carries the existing avatar ref.
    await fakeSpaceView.putProfile(did, 'Carol Edited', 'new bio');
    const kept = await fakeSpaceView.getProfile(did, did);
    expect(kept?.displayName).toBe('Carol Edited');
    expect(kept?.avatar).toEqual(uploaded);
    expect((await fakeSpaceView.getAvatar(did, did))?.data).toEqual(firstPng);

    // Object replaces the avatar blob.
    await fakeSpaceView.putProfile(did, 'Carol Edited', 'new bio', {
      data: secondPng,
      mime: 'image/png',
    });
    const replaced = (await fakeSpaceView.getProfile(did, did))?.avatar;
    expect(replaced).not.toEqual(uploaded);
    expect(replaced).toMatchObject({ mimeType: 'image/png', size: secondPng.byteLength });
    expect((await fakeSpaceView.getAvatar(did, did))?.data).toEqual(secondPng);

    // null removes the avatar.
    await fakeSpaceView.putProfile(did, 'Carol Edited', 'new bio', null);
    const removed = await fakeSpaceView.getProfile(did, did);
    expect(removed?.avatar).toBeUndefined();
    expect(await fakeSpaceView.getAvatar(did, did)).toBeNull();
  });

  it('rejects malformed profile input and oversized avatars', async () => {
    const did = alice;
    await expect(fakeSpaceView.putProfile(did, '')).rejects.toThrow(/at least 1 grapheme/);
    await expect(
      fakeSpaceView.putProfile(did, 'Name', undefined, {
        data: new Uint8Array(2 * 1024 * 1024 + 1),
        mime: 'image/png',
      }),
    ).rejects.toThrow(/exceeds/);
    await expect(
      fakeSpaceView.putProfile(did, 'Name', undefined, {
        data: new Uint8Array([1]),
        mime: 'image/gif',
      }),
    ).rejects.toThrow(/unsupported type/);
  });
});

describe('fake SpaceView members and allowlist', () => {
  it('lists the fixture roster with roles', async () => {
    const members = await fakeSpaceView.listMembers(alice);
    expect(members).toEqual([
      { did: alice, read: true, write: true, role: 'admin' },
      { did: bob, read: true, write: true, role: 'member' },
      { did: carol, read: true, write: true, role: 'member' },
      { did: dave, read: true, write: true, role: 'member' },
    ]);
  });

  it('refuses every write from a DID that is not on the allowlist', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const target = 'at://did:plc:k72mqx4v5tz2b3n7w6r4yf2a/space.chatmo.post/3lbc7a2k4q2x';

    await expect(fakeSpaceView.createPost(outsider, 'hello')).rejects.toThrow(
      NOT_ALLOWLISTED_ERROR,
    );
    await expect(fakeSpaceView.createReply(outsider, 'reply', target)).rejects.toThrow(
      NOT_ALLOWLISTED_ERROR,
    );
    await expect(
      fakeSpaceView.createStory(outsider, png, 'image/png', 'story'),
    ).rejects.toThrow(NOT_ALLOWLISTED_ERROR);
    await expect(
      fakeSpaceView.createMedia(outsider, [{ data: png, mime: 'image/png' }]),
    ).rejects.toThrow(NOT_ALLOWLISTED_ERROR);
    await expect(fakeSpaceView.putProfile(outsider, 'Outsider')).rejects.toThrow(
      NOT_ALLOWLISTED_ERROR,
    );
  });

  it('still allows writes from fixture members', async () => {
    const written = await fakeSpaceView.createPost(dave, 'hello from dave');
    expect(written.uri).toContain(dave);
    const feed = await fakeSpaceView.listFeed(dave);
    expect(
      feed.items.some(
        (item) => item.repo === dave && item.kind === 'post' && item.text === 'hello from dave',
      ),
    ).toBe(true);
  });
});


describe('scheduled expiry cleanup', () => {
  it('deletes expired own stories and comments and reports separate counts', async () => {
    const now = Date.UTC(2026, 11, 28, 5);
    const deleted: string[] = [];
    vi.spyOn(SpaceClient, 'openSpace').mockImplementation(() => ({
      async authorize() {},
      async *listAll(collection: string) {
        if (collection === 'space.chatmo.story') {
          yield {
            valid: true,
            rkey: 'old-story',
            value: { expiresAt: new Date(now - 1).toISOString() },
          };
          yield {
            valid: true,
            rkey: 'live-story',
            value: { expiresAt: new Date(now + 1).toISOString() },
          };
        } else if (collection === 'space.chatmo.storyComment') {
          yield { valid: true, rkey: 'old-comment', value: { expiresAt: new Date(now).toISOString() } };
          yield { valid: false, rkey: 'invalid-comment', value: {} };
        }
      },
      async delete(collection: string, options: { rkey: string }) {
        deleted.push(`${collection}/${options.rkey}`);
      },
    }) as never);
    const agent = fakeAgentSession(alice);
    agent.fetchHandler = async () => new Response(JSON.stringify({
      spaces: [{ space: `at:space/${alice}/space.chatmo.community/self` }],
    }), { headers: { 'content-type': 'application/json' } });
    const service = createSpaceService({
      now: () => now,
      getOAuthClient: async () => ({ restore: async () => agent }) as never,
    });

    const result = await service.cleanupExpiredFor(alice);
    expect(result).toEqual({
      stories: { deleted: 1, failed: 0, errors: [] },
      comments: { deleted: 1, failed: 0, errors: [] },
    });
    expect(deleted).toEqual([
      'space.chatmo.story/old-story',
      'space.chatmo.storyComment/old-comment',
    ]);
  });

  it('returns zero counts when no session or own space is available', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const noSession = createSpaceService({
      getOAuthClient: async () => ({
      restore: async () => { throw { error: 'RevokedToken' }; },
    }) as never,
    });
    await expect(noSession.cleanupExpiredFor(alice)).resolves.toEqual({
      stories: { deleted: 0, failed: 0, errors: [] },
      comments: { deleted: 0, failed: 0, errors: [] },
    });

    const noSpace = createSpaceService({
      getOAuthClient: async () => ({ restore: async () => fakeAgentSession(alice) }) as never,
    });
    await expect(noSpace.cleanupExpiredFor(alice)).resolves.toEqual({
      stories: { deleted: 0, failed: 0, errors: [] },
      comments: { deleted: 0, failed: 0, errors: [] },
    });
  });

  it('isolates PDS failures and sanitizes cleanup logs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const service = createSpaceService({
      getOAuthClient: async () => ({
        restore: async () => ({
          ...fakeAgentSession(alice),
          fetchHandler: async () => { throw new Error(`token=secret ${alice}`); },
        }),
      }) as never,
    });
    await expect(service.cleanupExpiredFor(alice)).resolves.toEqual({
      stories: { deleted: 0, failed: 0, errors: [] },
      comments: { deleted: 0, failed: 0, errors: [] },
    });
    const logs = JSON.stringify(warn.mock.calls);
    expect(logs).not.toContain('token=secret');
    expect(logs).not.toContain(alice);
  });
});

describe('bounded personal-space reads', () => {
  it('bounds commenters, per-repo comments, and total story comments', async () => {
    const owner = 'did:plc:boundowner111111111111111111';
    const viewers = Array.from({ length: MAX_STORY_COMMENT_REPOS + 5 }, (_, index) => `did:plc:bound${String(index).padStart(2, '0')}1111111111111`);
    const storyUri = storyRecordUri(owner, 'bounded-story');
    const storyCid = 'bafyreistorycommentbound';
    const expiresAt = '2099-01-01T00:00:00.000Z';
    const readRepos: string[] = [];
    const yieldedByRepo = new Map<string, number>();
    vi.spyOn(SpaceClient, 'openSpace').mockImplementation(() => ({
      ref: { spaceDid: owner },
      async get() { return { uri: storyUri, cid: storyCid, value: { expiresAt } }; },
      async *listAll(collection: string, params: { repo?: string } = {}) {
        if (collection === 'space.chatmo.member') {
          for (const subject of viewers) yield { valid: true, rkey: subject, value: { $type: 'space.chatmo.member', subject, role: 'friend', addedAt: '2026-12-01T00:00:00.000Z' } };
          return;
        }
        if (collection === 'space.chatmo.profile') return;
        const repo = params.repo!;
        readRepos.push(repo);
        for (let index = 0; index <= MAX_STORY_COMMENTS_PER_REPO; index += 1) {
          yieldedByRepo.set(repo, (yieldedByRepo.get(repo) ?? 0) + 1);
          yield { valid: true, rkey: `comment-${index.toString().padStart(3, '0')}`, cid: `${repo}-${index}`, value: { story: { uri: storyUri, cid: storyCid }, createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(), expiresAt, payload: encodeStoryCommentPayload({ text: `${repo}-${index}` }) } };
        }
      },
    }) as never);
    const service = createSpaceService({ getOAuthClient: async () => ({ restore: async () => fakeAgentSession(owner) }) as never, publicProfiles: { lookupMany: async () => new Map() } as never });
    const result = await service.listStoryComments(owner, { uri: storyUri, cid: storyCid });
    expect(new Set(readRepos)).toHaveLength(MAX_STORY_COMMENT_REPOS);
    expect(readRepos[0]).toBe(owner);
    expect(readRepos).not.toContain(viewers[MAX_STORY_COMMENT_REPOS - 1]);
    expect(result.items).toHaveLength(MAX_STORY_COMMENTS);
    const countsByRepo = new Map<string, number>();
    for (const item of result.items) countsByRepo.set(item.repo, (countsByRepo.get(item.repo) ?? 0) + 1);
    expect([...countsByRepo.values()].every((count) => count <= MAX_STORY_COMMENTS_PER_REPO)).toBe(true);
    expect([...yieldedByRepo.values()].every((count) => count === MAX_STORY_COMMENTS_PER_REPO)).toBe(true);
    expect(result.items.every((item) => !item.rkey.endsWith('050'))).toBe(true);
  });


  it('listStoryComments bounds commenter reads, keeps deterministic order, and isolates repo failures', async () => {
    const owner = 'did:plc:commentowner111111111111111';
    const viewers = Array.from({ length: 7 }, (_, index) =>
      `did:plc:commenter${index}111111111111111`,
    );
    const commenters = [owner, ...viewers];
    const gates = commenters.map(() => deferred<void>());
    const started: string[] = [];
    const completed: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const storyUri = storyRecordUri(owner, 'story-one');
    const storyCid = 'bafyreistorycommenttarget';
    const expiresAt = '2099-01-01T00:00:00.000Z';

    vi.spyOn(SpaceClient, 'openSpace').mockImplementation((_schema, ref) => {
      expect(String(ref)).toBe(`at:space/${owner}/space.chatmo.community/self`);
      return {
        ref: { toString: () => String(ref) },
        async get(collection: string, params: { repo: string; rkey: string }) {
          expect(collection).toBe('space.chatmo.story');
          expect(params).toEqual({ repo: owner, rkey: 'story-one' });
          return {
            uri: storyUri,
            cid: storyCid,
            value: { expiresAt },
          };
        },
        async *listAll(collection: string, params: { repo?: string } = {}) {
          if (collection === 'space.chatmo.member') {
            expect(params.repo).toBe(owner);
            for (const subject of viewers) {
              yield {
                valid: true,
                rkey: subject,
                value: {
                  $type: 'space.chatmo.member',
                  subject,
                  role: 'friend',
                  addedAt: '2026-12-01T00:00:00.000Z',
                },
              };
            }
            return;
          }
          if (collection === 'space.chatmo.profile') return;
          expect(collection).toBe('space.chatmo.storyComment');
          const repo = params.repo as string;
          const index = commenters.indexOf(repo);
          expect(index).toBeGreaterThanOrEqual(0);
          started.push(repo);
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          try {
            await gates[index]!.promise;
            if (repo === viewers[1]) throw new Error('comment repo unavailable');
            completed.push(repo);
            yield {
              valid: true,
              rkey: `comment-${String(index).padStart(2, '0')}`,
              cid: `cid-${index}`,
              value: {
                story: { uri: storyUri, cid: storyCid },
                createdAt: new Date(Date.UTC(2026, 0, 1, 0, commenters.length - index)).toISOString(),
                expiresAt,
                payload: encodeStoryCommentPayload({ text: `comment from ${repo}` }),
              },
            };
          } finally {
            inFlight -= 1;
          }
        },
      } as never;
    });

    const service = createSpaceService({
      getOAuthClient: async () => ({
        restore: async () => fakeAgentSession(owner),
      }) as never,
      publicProfiles: { lookupMany: async () => new Map() } as never,
    });

    const resultPromise = service.listStoryComments(owner, { uri: storyUri, cid: storyCid });
    await waitUntil(() => started.length === 4);
    expect(started).toEqual(commenters.slice(0, 4));
    for (const repo of started.slice().reverse()) gates[commenters.indexOf(repo)]!.resolve();
    await waitUntil(() => started.length === commenters.length);
    for (const repo of started.slice(4).reverse()) gates[commenters.indexOf(repo)]!.resolve();
    const result = await resultPromise;

    expect(maxInFlight).toBe(4);
    expect(inFlight).toBe(0);
    expect(completed.indexOf(viewers[2]!)).toBeLessThan(completed.indexOf(owner));
    expect(result.items.map((item) => item.repo)).toEqual([
      ...commenters.filter((repo) => repo !== viewers[1]).reverse(),
    ]);
    expect(result.errors).toEqual([{ repo: viewers[1], message: 'comment repo unavailable' }]);
  });

  it('listStoryComments fails closed when D34 mutual verification rejects the viewer', async () => {
    const viewer = 'did:plc:commentviewer1111111111111';
    const owner = 'did:plc:otherowner1111111111111111';
    const open = vi.spyOn(SpaceClient, 'openSpace');
    const mutualVerifier = vi.fn(async () => ({
      self: false,
      mutual: false,
      hidden: true,
      ownHalf: true,
      otherHalf: false,
      reason: 'other-roster-lacks-viewer' as const,
    }));
    const service = createSpaceService({
      getOAuthClient: async () => ({ restore: async () => fakeAgentSession(viewer) }) as never,
      mutualVerifier,
      publicProfiles: { lookupMany: async () => new Map() } as never,
    });

    await expect(service.listStoryComments(viewer, {
      uri: storyRecordUri(owner, 'private-story'),
      cid: 'bafyreiprivate',
    })).rejects.toThrow('not a mutual');

    expect(mutualVerifier).toHaveBeenCalledWith(viewer, owner, expect.any(Object));
    expect(open).not.toHaveBeenCalled();
  });
});


interface PolicySpaceState {
  rosters: Map<string, Set<string>>;
  members: Map<string, Set<string>>;
  profiles: Map<string, { displayName: string; bio?: string }>;
}

function createPolicyService(options: {
  owner?: string;
  now?: { value: number };
  friends?: readonly string[];
  mutualVerifier?: NonNullable<Parameters<typeof createSpaceService>[0]>['mutualVerifier'];
  onProfileCopy?: (targetDid: string, record: unknown) => Promise<void>;
  onRosterRead?: (ownerDid: string) => void;
  onMemberRead?: (ref: string) => void;
  onMemberRemove?: (ref: string, did: string) => void;
  onManagerOpen?: (ref: string) => void;
  onRecordDelete?: (collection: string, rkey: string) => void;
} = {}) {
  const owner = options.owner ?? alice;
  const now = options.now ?? { value: Date.UTC(2026, 11, 27) };
  const state: PolicySpaceState = {
    rosters: new Map([[owner, new Set(options.friends ?? [])]]),
    members: new Map([[owner, new Set(options.friends ?? [])]]),
    profiles: new Map([[`${owner}\0${owner}`, { displayName: 'Alice' }]]),
  };
  const counts = {
    memberScans: new Map<string, number>(),
    rosterScans: new Map<string, number>(),
    directGets: new Map<string, number>(),
    directPuts: new Map<string, number>(),
  };
  const allDids = [owner, ...(options.friends ?? [])];
  for (const did of allDids) {
    state.rosters.set(did, state.rosters.get(did) ?? new Set());
    state.members.set(did, state.members.get(did) ?? new Set());
  }
  const ownerOf = (ref: unknown) => /^at:space\/([^/]+)\//.exec(String(ref))?.[1] ?? '';
  const increment = (map: Map<string, number>, key: string) =>
    map.set(key, (map.get(key) ?? 0) + 1);

  vi.spyOn(SpaceClient, 'openSpace').mockImplementation((_schema, ref, clientOptions) => {
    const spaceOwner = ownerOf(ref);
    const actorDid = (clientOptions.agent as { did: string }).did;
    const direct = String(ref).includes('/space.chatmo.direct/');
    return {
      ref: {
        toString: () => String(ref),
        spaceDid: spaceOwner,
      },
      async authorize() {},
      async list(collection: string) {
        expect(direct).toBe(true);
        expect(collection).toBe('space.chatmo.message');
        return { records: [] };
      },
      async *listAll(collection: string, params: { repo?: string } = {}) {
        const repo = params.repo ?? actorDid;
        if (collection === 'space.chatmo.member') {
          options.onRosterRead?.(spaceOwner);
          increment(counts.rosterScans, `${spaceOwner}\0${repo}`);
          for (const subject of state.rosters.get(spaceOwner) ?? []) {
            yield {
              valid: true,
              rkey: subject,
              value: {
                $type: 'space.chatmo.member',
                subject,
                role: 'friend',
                addedAt: '2026-12-01T00:00:00.000Z',
              },
            };
          }
          return;
        }
        if (collection === 'space.chatmo.profile') {
          const profile = state.profiles.get(`${spaceOwner}\0${repo}`);
          if (!profile) return;
          yield {
            valid: true,
            rkey: 'self',
            value: {
              $type: 'space.chatmo.profile',
              updatedAt: '2026-12-01T00:00:00.000Z',
              payload: JSON.stringify({ v: 1, ...profile }),
            },
          };
        }
      },
      async put(record: unknown, params: { rkey: string }) {
        const value = record as { $type?: string; subject?: string; payload?: string };
        if (value.$type === 'space.chatmo.member' && value.subject) {
          state.rosters.get(spaceOwner)?.add(value.subject);
        } else if (value.$type === 'space.chatmo.profile') {
          if (spaceOwner !== actorDid) await options.onProfileCopy?.(spaceOwner, record);
          const decoded = JSON.parse(value.payload ?? '{}') as {
            displayName: string;
            bio?: string;
          };
          state.profiles.set(`${spaceOwner}\0${actorDid}`, decoded);
        }
        return { uri: `${String(ref)}/${actorDid}/${value.$type ?? 'record'}/${params.rkey}` };
      },
      async delete(collection: string, params: { rkey: string }) {
        options.onRecordDelete?.(collection, params.rkey);
        if (collection === 'space.chatmo.member') {
          state.rosters.get(spaceOwner)?.delete(params.rkey);
        }
      },
    } as never;
  });

  vi.spyOn(SpaceManager, 'open').mockImplementation(async (_agent, ref) => {
    const key = String(ref);
    options.onManagerOpen?.(key);
    const spaceOwner = ownerOf(ref);
    const direct = key.includes('/space.chatmo.direct/');
    const manager = Object.create(MemberspacePolicyManager.prototype);
    manager.members = async function* () {
      options.onMemberRead?.(key);
      increment(counts.memberScans, key);
      for (const did of state.members.get(direct ? key : spaceOwner) ?? []) {
        yield { did, read: true, write: !direct };
      }
    };
    if (direct) {
      manager.getMembers = async () => {
        increment(counts.directGets, key);
        return [...(state.members.get(key) ?? [])].map((did) => ({ did }));
      };
    }
    manager.putMembers = async (members: { did: string }[]) => {
      if (direct) increment(counts.directPuts, key);
      const target = state.members.get(direct ? key : spaceOwner) ?? new Set<string>();
      for (const entry of members) target.add(entry.did);
      state.members.set(direct ? key : spaceOwner, target);
    };
    manager.removeMembers = async (dids: string[]) => {
      for (const did of dids) options.onMemberRemove?.(key, did);
      const target = state.members.get(direct ? key : spaceOwner);
      for (const did of dids) target?.delete(did);
    };
    return manager;
  });

  const rendezvousDb = new DatabaseSync(':memory:');
  const localDb = new DatabaseSync(':memory:');
  const legacyDb = new DatabaseSync(':memory:');
  policyTestDbs.push(rendezvousDb, localDb, legacyDb);
  const local = new FriendLocalStateStore({ db: localDb });
  const service = createSpaceService({
    getOAuthClient: async () => ({
      restore: async (did: string) => ({
        did,
        fetchHandler: async () =>
          new Response(
            JSON.stringify({
              spaces: [
                { space: `at:space/${did}/space.chatmo.community/self` },
              ],
            }),
            { headers: { 'content-type': 'application/json' } },
          ),
      }),
    }) as never,
    rendezvousStore: new RendezvousStore({ db: rendezvousDb, now: () => now.value }),
    friendLocalState: local,
    legacyFriends: new LegacyFriendsStore({ db: legacyDb }),
    now: () => now.value,
    readCacheTtlMs: 0,
    publicProfiles: { lookupMany: async () => new Map() } as never,
    ...(options.mutualVerifier ? { mutualVerifier: options.mutualVerifier } : {}),
  });
  return { service, state, local, now, counts };
}

function countValues(map: Map<string, number>, predicate: (key: string) => boolean = () => true) {
  return [...map].filter(([key]) => predicate(key)).reduce((sum, [, count]) => sum + count, 0);
}

describe('GET-side-effect policy (Slice 3)', () => {
  it('cools down repairOwnHalf on reads, force-repairs friends, and invalidates on friend writes', async () => {
    const { service, state, counts } = createPolicyService({ owner: alice });
    const scans = () => countValues(counts.memberScans, (key) =>
      key.endsWith('/space.chatmo.community/self'),
    );

    await service.getStoryFeed(alice);
    expect(scans()).toBe(2); // repair + feed own-half read
    await service.getStoryFeed(alice);
    expect(scans()).toBe(3); // no redundant repair
    await service.listDirectThreads(alice);
    expect(scans()).toBe(4);
    await service.getFriendsState(alice);
    expect(scans()).toBe(6); // forceRepair bypasses the cooldown

    await service.inviteFriend(alice, bob);
    const afterInvite = scans();
    await service.getStoryFeed(alice);
    expect(scans() - afterInvite).toBe(2);

    await service.getStoryFeed(bob);
    await service.acceptInvite(bob, alice);
    const afterAccept = scans();
    await service.getStoryFeed(bob);
    expect(scans() - afterAccept).toBe(2);

    state.rosters.set(bob, new Set([alice]));
    state.members.set(bob, new Set([alice]));
    await service.unfriend(bob, alice);
    const afterUnfriend = scans();
    await service.getStoryFeed(bob);
    expect(scans() - afterUnfriend).toBe(2);
  });

  it('does not roll back an existing accept half after a transient own-half read failure', async () => {
    let failRosterRead = false;
    const { service, state } = createPolicyService({
      owner: bob,
      friends: [alice],
      onRosterRead: (ownerDid) => {
        if (failRosterRead && ownerDid === bob) {
          failRosterRead = false;
          throw new Error('transient roster read');
        }
      },
    });
    await service.inviteFriend(alice, bob);
    failRosterRead = true;

    await expect(service.acceptInvite(bob, alice)).rejects.toThrow('transient roster read');
    expect(state.rosters.get(bob)).toEqual(new Set([alice]));
    expect(state.members.get(bob)).toEqual(new Set([alice]));
  });

  it('propagates transient own-half read failures from unfriend', async () => {
    const { service } = createPolicyService({
      owner: alice,
      onRosterRead: (ownerDid) => {
        if (ownerDid === alice) throw new Error('transient roster read');
      },
    });
    await expect(service.unfriend(alice, bob)).rejects.toThrow('transient roster read');
  });

  it('retries unfriend idempotently when roster and direct membership deletes are already absent', async () => {
    const directUri = directSpaceUriFor(alice, bob);
    const { service, state, local } = createPolicyService({
      owner: alice,
      friends: [bob],
      onRecordDelete: (collection, rkey) => {
        if (collection === 'space.chatmo.member') {
          state.rosters.get(alice)?.delete(rkey);
          throw { error: 'RecordNotFound' };
        }
      },
      onManagerOpen: (ref) => {
        if (ref === directUri) throw { error: 'SpaceNotFound' };
      },
    });
    local.markAcceptedPending(alice, bob, Date.now() + 60_000);

    await service.unfriend(alice, bob);

    expect(state.members.get(alice)).toEqual(new Set());
    expect(state.rosters.get(alice)).toEqual(new Set());
    expect(local.get(alice, bob)).toBeNull();
  });

  it('rate-limits cleanup grace probes for 60 seconds and still performs the 24h second-sync cleanup', async () => {
    const now = { value: Date.UTC(2026, 11, 27) };
    const { service, state, local, counts } = createPolicyService({
      owner: alice,
      friends: [bob],
      now,
    });
    state.rosters.set(bob, new Set());
    state.members.set(bob, new Set([alice]));
    local.recordVerified(alice, bob, now.value);
    const peerProbes = () => counts.rosterScans.get(`${bob}\0${bob}`) ?? 0;

    await service.getStoryFeed(alice);
    expect(peerProbes()).toBe(2); // verification + grace probe
    expect(state.members.get(alice)).toEqual(new Set([bob]));

    now.value += 59_000;
    await service.getStoryFeed(alice);
    expect(peerProbes()).toBe(3); // verification only; cleanup probe is cooled down
    expect(state.members.get(alice)).toEqual(new Set([bob]));

    now.value += 24 * 60 * 60 * 1000 + 2_000;
    await service.getStoryFeed(alice);
    expect(peerProbes()).toBe(5); // verification + the decisive second sync
    expect(state.members.get(alice)).toEqual(new Set());
    expect(state.rosters.get(alice)).toEqual(new Set());
    expect(local.get(alice, bob)).toBeNull();
  });

  it('caches verified direct membership, checks misses, and invalidates on unfriend', async () => {
    const { service, state, counts } = createPolicyService({
      owner: alice,
      friends: [bob],
      mutualVerifier: async () => ({
        self: false,
        mutual: true,
        hidden: false,
        ownHalf: true,
        otherHalf: true,
        reason: 'verified',
      }),
    });
    const directUri = directSpaceUriFor(alice, bob);
    state.members.set(directUri, new Set([bob]));

    // Prime the peer membership before the first read. The first list checks it;
    // the second list is a zero-cost cache hit.
    await service.listDirectThread(alice, bob);
    const populatedUri = directUri;
    expect(counts.directGets.get(populatedUri)).toBe(1);
    expect(counts.directPuts.get(populatedUri) ?? 0).toBe(0);
    await service.listDirectThread(alice, bob);
    expect(counts.directGets.get(populatedUri)).toBe(1);
    expect(counts.directPuts.get(populatedUri) ?? 0).toBe(0);

    // unfriend removes and invalidates the cache. The injected mutual verifier
    // deliberately keeps this test focused on membership-cache invalidation;
    // the next read must probe the miss and restore membership without a retry.
    await service.unfriend(alice, bob);
    expect(state.members.get(directUri)).toEqual(new Set());
    await service.listDirectThread(alice, bob);
    expect(counts.directGets.get(populatedUri)).toBe(2);
    expect(counts.directPuts.get(populatedUri)).toBe(1);
    await service.listDirectThread(alice, bob);
    expect(counts.directGets.get(populatedUri)).toBe(2);
  });

  it('bounds profile fan-out concurrency at four and isolates copy failures', async () => {
    const friends = Array.from({ length: 7 }, (_, index) =>
      `did:plc:fanoutfriend${index}111111111111`,
    );
    const gates = friends.map(() => deferred<void>());
    const started: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const failed = friends[2]!;
    const { service } = createPolicyService({
      owner: alice,
      friends,
      mutualVerifier: async () => ({
        self: false,
        mutual: true,
        hidden: false,
        ownHalf: true,
        otherHalf: true,
        reason: 'verified',
      }),
      onProfileCopy: async (targetDid) => {
        const index = friends.indexOf(targetDid);
        expect(index).toBeGreaterThanOrEqual(0);
        started.push(targetDid);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          await gates[index]!.promise;
          if (targetDid === failed) throw new Error('copy unavailable');
        } finally {
          inFlight -= 1;
        }
      },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const saved = service.putProfile(alice, 'Alice Edited', 'edited bio');
    await waitUntil(() => started.length === 4);
    expect(maxInFlight).toBe(4);
    for (const target of started.slice()) gates[friends.indexOf(target)]!.resolve();
    await waitUntil(() => started.length === friends.length);
    for (const target of started.slice(4)) gates[friends.indexOf(target)]!.resolve();

    await expect(saved).resolves.toMatchObject({ uri: expect.stringContaining('space.chatmo.profile') });
    expect(maxInFlight).toBe(4);
    expect(inFlight).toBe(0);
    expect(new Set(started)).toEqual(new Set(friends));
  });
});
