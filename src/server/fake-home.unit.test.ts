// Fake-mode D42 home fixtures and writes: one fixture member has a home (blob
// refs through the fake blob store), another has none; putHome keeps, replaces and removes banner/photos.
// Tests: fake-home.unit.test.ts.
import { describe, expect, it } from 'vitest';
import { fakeSpaceView } from './fake-space';
import { NOT_ALLOWLISTED_ERROR } from './members';

const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const carol = 'did:plc:q3w5e7r9t2y4u6j8k2m4n6p7';
const dave = 'did:plc:y8z2a4b6c8d2e4f6g8h2j4k6';
const outsider = 'did:plc:notamember1234567890abcdef';

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02,
]);
const PNG_2 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x03, 0x04,
]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x01]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

describe('fake SpaceView home fixture (D42)', () => {
  it('serves alice fixture home to a mutual and none for carol or non-mutuals', async () => {
    const home = await fakeSpaceView.getHome(bob, alice);
    expect(home).toMatchObject({
      did: alice,
      rkey: 'self',
      updatedAt: '2026-12-14T12:00:00.000Z',
      payload: {
        v: 1,
        theme: 'chatmo',
        headline: "Alice's balcony garden",
        status: 'Watering at dusk',
        links: [{ title: 'Community garden', url: 'https://example.org/garden' }],
        photosAlt: ['Coral tomato seedlings', 'Teal watering can'],
      },
    });
    expect(home?.banner).toMatchObject({ mimeType: 'image/png', size: 74 });
    expect(home?.photos?.map((photo) => photo.mimeType)).toEqual(['image/png', 'image/png']);
    expect(home?.photos).toHaveLength(2);

    const bannerBytes = await fakeSpaceView.getBlob(bob, alice, home?.banner?.cid ?? '');
    expect(bannerBytes?.mimeType).toBe('image/png');
    expect(bannerBytes?.data.byteLength).toBe(74);

    expect(await fakeSpaceView.getHome(bob, carol)).toBeNull();
    expect(await fakeSpaceView.getHome(bob, dave)).toBeNull();
    expect(await fakeSpaceView.getHome(bob, bob)).toBeNull();
    expect(await fakeSpaceView.getHome(bob, outsider)).toBeNull();
  });

  it('round-trips putHome create/update with blob keep, replace, keep-index and remove', async () => {
    const written = await fakeSpaceView.putHome(dave, {
      headline: 'Dave home',
      photosAlt: ['first', 'second'],
      banner: { data: PNG, mime: 'image/png' },
      photos: [
        { data: PNG, mime: 'image/png' },
        { data: JPEG, mime: 'image/jpeg' },
      ],
    });
    expect(written.uri).toBe(`at://${dave}/space.chatmo.home/self`);

    const created = await fakeSpaceView.getHome(dave, dave);
    expect(created?.payload).toEqual({ v: 1, headline: 'Dave home', photosAlt: ['first', 'second'] });
    expect(created?.banner?.mimeType).toBe('image/png');
    expect(created?.photos?.map((photo) => photo.mimeType)).toEqual(['image/png', 'image/jpeg']);
    const bannerCid = created?.banner?.cid;
    const photoCids = created?.photos?.map((photo) => photo.cid) ?? [];

    // Text-only update with undefined blobs keeps banner and photos.
    await fakeSpaceView.putHome(dave, { headline: 'Dave home edited' });
    const kept = await fakeSpaceView.getHome(dave, dave);
    expect(kept?.payload).toEqual({ v: 1, headline: 'Dave home edited' });
    expect(kept?.banner?.cid).toBe(bannerCid);
    expect(kept?.photos?.map((photo) => photo.cid)).toEqual(photoCids);

    // Replace banner, keep the first photo by index and add a new one.
    await fakeSpaceView.putHome(dave, {
      headline: 'Dave home edited',
      photosAlt: ['kept', 'added'],
      banner: { data: JPEG, mime: 'image/jpeg' },
      photos: [{ keep: 0 }, { data: PNG_2, mime: 'image/png' }],
    });
    const changed = await fakeSpaceView.getHome(dave, dave);
    expect(changed?.banner?.mimeType).toBe('image/jpeg');
    expect(changed?.banner?.cid).not.toBe(bannerCid);
    expect(changed?.photos).toHaveLength(2);
    expect(changed?.photos?.[0]?.cid).toBe(photoCids[0]);
    expect(changed?.photos?.[1]?.cid).not.toBe(photoCids[1]);

    // Remove the first photo (keep the second) and then clear everything.
    await fakeSpaceView.putHome(dave, { photos: [{ keep: 1 }], photosAlt: ['added'] });
    const onePhoto = await fakeSpaceView.getHome(dave, dave);
    expect(onePhoto?.photos).toHaveLength(1);
    expect(onePhoto?.photos?.[0]?.cid).toBe(changed?.photos?.[1]?.cid);
    expect(onePhoto?.banner?.mimeType).toBe('image/jpeg');

    await fakeSpaceView.putHome(dave, { headline: 'Bare', banner: null, photos: [] });
    const bare = await fakeSpaceView.getHome(dave, dave);
    expect(bare?.payload).toEqual({ v: 1, headline: 'Bare' });
    expect(bare?.banner).toBeUndefined();
    expect(bare?.photos).toBeUndefined();

    await fakeSpaceView.deleteHome(dave);
    expect(await fakeSpaceView.getHome(dave, dave)).toBeNull();
    await expect(fakeSpaceView.deleteHome(dave)).resolves.toBeUndefined();
  });

  it('resolves actor handles and DIDs for the home route, null otherwise', async () => {
    expect(await fakeSpaceView.resolveActor(bob, 'alice.test')).toBe(alice);
    expect(await fakeSpaceView.resolveActor(bob, '@Alice.Test')).toBe(alice);
    expect(await fakeSpaceView.resolveActor(bob, alice)).toBe(alice);
    expect(await fakeSpaceView.resolveActor(bob, 'did:plc:not-in-fixture')).toBe(
      'did:plc:not-in-fixture',
    );
    expect(await fakeSpaceView.resolveActor(bob, 'nobody.test')).toBeNull();
    expect(await fakeSpaceView.resolveActor(bob, 'not a handle')).toBeNull();
    expect(await fakeSpaceView.resolveActor(bob, '')).toBeNull();
  });

  it('rejects invalid home payloads, blobs, keep indexes and non-allowlisted writers', async () => {
    await expect(
      fakeSpaceView.putHome(outsider, { headline: 'Nope' }),
    ).rejects.toThrow(NOT_ALLOWLISTED_ERROR);
    await expect(
      fakeSpaceView.putHome(dave, { headline: 'x'.repeat(65) }),
    ).rejects.toThrow(/exceeds 64 graphemes/);
    await expect(
      fakeSpaceView.putHome(dave, { headline: 'Bad', banner: { data: GIF, mime: 'image/gif' } }),
    ).rejects.toThrow(/unsupported type/);
    await expect(
      fakeSpaceView.putHome(dave, {
        headline: 'Bad',
        banner: { data: JPEG, mime: 'image/png' },
      }),
    ).rejects.toThrow(/does not match/);
    await expect(
      fakeSpaceView.putHome(dave, { headline: 'Bad', photos: [{ keep: 0 }] }),
    ).rejects.toThrow(/out of range/);
    await expect(
      fakeSpaceView.putHome(dave, { headline: 'Bad', photosAlt: ['one'] }),
    ).rejects.toThrow(/one alt string per photo/);
  });
});
