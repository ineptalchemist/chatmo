import { describe, expect, it } from 'vitest';
import { cidForRawBytes } from '@atproto/lex';
import { fakeSpaceView, fakeViewerDid } from './fake-space';
import { fakeBlobStore, fixturePngs } from './fake-blobs';
import { avatarUrl, blobUrl } from './space-view';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const carol = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';

describe('blob URL helper', () => {
  it('builds a media route path with a DID and CID', () => {
    expect(blobUrl(bob, fixturePngs.coral.cid)).toBe(
      `/media/${bob}/${fixturePngs.coral.cid}`,
    );
  });

  it('builds the DID-scoped avatar proxy path', () => {
    expect(avatarUrl(bob)).toBe(`/avatar/${bob}`);
  });
});

describe('fake SpaceView blobs', () => {
  it('computes fixture CIDs from the deterministic PNG bytes', async () => {
    const entry = fakeBlobStore.get(fixturePngs.coral.cid);
    expect(entry).toBeDefined();
    expect(entry?.mimeType).toBe('image/png');
    expect(entry?.bytes.byteLength).toBe(fixturePngs.coral.size);
    expect(Array.from(entry?.bytes.slice(1, 4) ?? [])).toEqual([0x50, 0x4e, 0x47]);
    expect((await cidForRawBytes(entry?.bytes ?? new Uint8Array())).toString()).toBe(
      fixturePngs.coral.cid,
    );
  });

  it('serves fixture story, media and profile blobs and rejects unknown ones', async () => {
    const stories = (await fakeSpaceView.listStories(fakeViewerDid)).items;
    const story = stories.find((s) => s.rkey === '3lbc8a1s2d3f');
    expect(story?.image).toEqual(fixturePngs.coral);

    const storyBlob = await fakeSpaceView.getBlob(fakeViewerDid, bob, story!.image.cid);
    expect(storyBlob?.mimeType).toBe('image/png');
    expect(Array.from(storyBlob?.data ?? [])).toEqual(
      Array.from(fakeBlobStore.get(fixturePngs.coral.cid)!.bytes),
    );

    const media = (await fakeSpaceView.listMedia(fakeViewerDid)).items;
    const fixtureMedia = media.find((m) => m.rkey === '3lbc8m1a2b3c');
    expect(fixtureMedia?.blobs[0]).toEqual(fixturePngs.sky);
    const mediaBlob = await fakeSpaceView.getBlob(bob, fixtureMedia!.repo, fixturePngs.sky.cid);
    expect(mediaBlob?.data.byteLength).toBe(74);

    const profile = await fakeSpaceView.getProfile(fakeViewerDid, bob);
    expect(profile?.avatar).toEqual(fixturePngs.plum);
    const avatarBlob = await fakeSpaceView.getBlob(bob, bob, fixturePngs.plum.cid);
    expect(avatarBlob?.mimeType).toBe('image/png');

    // Fake avatar proxy source returns the fixture profile avatar bytes.
    const fakeAvatar = await fakeSpaceView.getAvatar(alice, bob);
    expect(fakeAvatar?.mimeType).toBe('image/png');
    expect(fakeAvatar?.version).toBe(fixturePngs.plum.cid);
    expect(Array.from(fakeAvatar?.data ?? [])).toEqual(Array.from(fixturePngs.plum ? fakeBlobStore.get(fixturePngs.plum.cid)!.bytes : []));
    // Dave has a profile but no avatar (initials fallback path).
    expect(await fakeSpaceView.getAvatar(alice, 'did:plc:y8z2a4b6c8d2e4f6g8h2j4k6')).toBeNull();

    const unknownCid = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';
    expect(await fakeSpaceView.getBlob(fakeViewerDid, bob, unknownCid)).toBeNull();
    expect(await fakeSpaceView.getBlob(carol, carol, fixturePngs.coral.cid)).toBeNull();
  });

  it('createStory validates, stores and returns a resolvable blob ref', async () => {
    const did = carol;
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const written = await fakeSpaceView.createStory(did, bytes, 'image/png', 'A blob story');
    const rkey = written.uri.split('/').pop();
    const story = (await fakeSpaceView.listStories(did)).items.find((s) => s.rkey === rkey);

    const expectedCid = (await cidForRawBytes(bytes)).toString();
    expect(story?.image).toEqual({ cid: expectedCid, mimeType: 'image/png', size: bytes.byteLength });
    const blob = await fakeSpaceView.getBlob(did, did, story!.image.cid);
    expect(blob?.mimeType).toBe('image/png');
    expect(Array.from(blob?.data ?? [])).toEqual(Array.from(bytes));
    expect(await fakeSpaceView.getBlob(did, bob, story!.image.cid)).toBeNull();

    await expect(fakeSpaceView.createStory(did, new Uint8Array(), 'image/png')).rejects.toThrow(
      /story image is required/,
    );
    await expect(fakeSpaceView.createStory(did, bytes, 'image/gif')).rejects.toThrow(
      /unsupported type/,
    );
    await expect(
      fakeSpaceView.createStory(did, bytes, 'application/octet-stream'),
    ).rejects.toThrow(/unsupported type/);
    await expect(
      fakeSpaceView.createStory(did, new TextEncoder().encode('not an image'), 'image/png'),
    ).rejects.toThrow(/not a JPEG, PNG or WebP/);
    await expect(
      fakeSpaceView.createStory(did, new Uint8Array(10 * 1024 * 1024 + 1), 'image/jpeg'),
    ).rejects.toThrow(/exceeds/);
  });

  it('stores media and profile uploads with CIDs that resolve through getBlob', async () => {
    const did = carol;
    const image = new Uint8Array([1, 2, 3, 4]);
    const avatar = new Uint8Array([9, 8, 7, 6]);

    const mediaWrite = await fakeSpaceView.createMedia(did, [{ data: image, mime: 'image/png' }]);
    const rkey = mediaWrite.uri.split('/').pop();
    const item = (await fakeSpaceView.listMedia(did)).items.find((m) => m.rkey === rkey);
    expect(item?.blobs[0]).toEqual({
      cid: (await cidForRawBytes(image)).toString(),
      mimeType: 'image/png',
      size: image.byteLength,
    });
    const mediaBlob = await fakeSpaceView.getBlob(did, did, item!.blobs[0].cid);
    expect(Array.from(mediaBlob?.data ?? [])).toEqual(Array.from(image));

    await fakeSpaceView.putProfile(did, 'Uploader', undefined, { data: avatar, mime: 'image/png' });
    const profile = await fakeSpaceView.getProfile(did);
    expect(profile?.avatar).toEqual({
      cid: (await cidForRawBytes(avatar)).toString(),
      mimeType: 'image/png',
      size: avatar.byteLength,
    });
    const avatarBlob = await fakeSpaceView.getBlob(did, did, profile!.avatar!.cid);
    expect(Array.from(avatarBlob?.data ?? [])).toEqual(Array.from(avatar));
    expect(await fakeSpaceView.getBlob(did, alice, profile!.avatar!.cid)).toBeNull();
  });
});
