import { describe, expect, it } from 'vitest';
import { fakeSpaceView } from './fake-space';
import { NOT_ALLOWLISTED_ERROR } from './members';
import { buildReplyRef, type StrongRef } from './space-view';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const carol = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';
const dave = 'did:plc:y8z2a4b6c8d2e4f6g8h2j4k6';
const outsider = 'did:plc:notamember1234567890abcdef';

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
