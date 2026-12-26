import { describe, expect, it } from 'vitest';
import { buildHomeView, HOME_LINK_REL } from './home-view';
import type { HomeItem, PublicProfile } from '../space-view';

const VIEWER = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const ALICE = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const BANNER = { cid: 'bafkreibanner', mimeType: 'image/png', size: 74 };
const PHOTO_A = { cid: 'bafkreiphotoa', mimeType: 'image/png', size: 74 };
const PHOTO_B = { cid: 'bafkreiphotob', mimeType: 'image/png', size: 74 };
const AVATAR = { cid: 'bafkreiavatar', mimeType: 'image/png', size: 74 };

const aliceProfile: PublicProfile = {
  displayName: 'Alice',
  handle: 'alice.test',
  bio: 'Community garden volunteer.',
  avatar: AVATAR,
};

function aliceHome(overrides: Partial<HomeItem> = {}): HomeItem {
  return {
    did: ALICE,
    rkey: 'self',
    updatedAt: '2026-12-14T12:00:00.000Z',
    payload: {
      v: 1,
      theme: 'chatmo',
      headline: "Alice's balcony garden",
      status: 'Watering at dusk',
      description: 'Tomatoes, herbs and a stubborn courgette.',
      links: [{ title: 'Community garden', url: 'https://example.org/garden' }],
      photosAlt: ['Coral tomato seedlings', 'Teal watering can'],
    },
    banner: BANNER,
    photos: [PHOTO_A, PHOTO_B],
    ...overrides,
  };
}

describe('home view model (D42)', () => {
  it('builds the identity header from the resolved member profile', () => {
    const view = buildHomeView({
      viewerDid: VIEWER,
      subjectDid: ALICE,
      profile: aliceProfile,
      home: aliceHome(),
    });
    expect(view.kind).toBe('home');
    expect(view.theme).toBe('chatmo');
    expect(view.isOwner).toBe(false);
    expect(view.identity).toEqual({
      did: ALICE,
      name: 'Alice',
      handle: '@alice.test',
      shortDid: 'did:plc:k72m…yf2a',
      bio: 'Community garden volunteer.',
      tint: expect.any(String),
      initials: 'A',
      hasAvatar: true,
      avatarSrc: `/avatar/${ALICE}`,
    });
  });

  it('falls back to @handle, short DID and an initials chip when the profile is thin', () => {
    const handleOnly = buildHomeView({
      viewerDid: ALICE,
      subjectDid: ALICE,
      profile: { handle: 'alice.test' },
    });
    expect(handleOnly.kind).toBe('default');
    expect(handleOnly.isOwner).toBe(true);
    expect(handleOnly.identity).toMatchObject({
      name: '@alice.test',
      handle: '@alice.test',
      shortDid: 'did:plc:k72m…yf2a',
      initials: 'A',
      hasAvatar: false,
    });
    expect(handleOnly.identity.avatarSrc).toBeUndefined();
    expect(handleOnly.identity.bio).toBeUndefined();

    const nobody = buildHomeView({ viewerDid: VIEWER, subjectDid: ALICE, profile: null });
    expect(nobody.identity.name).toBe('did:plc:k72m…yf2a');
    expect(nobody.identity.handle).toBeUndefined();
    expect(nobody.kind).toBe('default');
  });

  it('builds home content in fixed order with /media blobs, alt text and safe links', () => {
    const view = buildHomeView({
      viewerDid: VIEWER,
      subjectDid: ALICE,
      profile: aliceProfile,
      home: aliceHome(),
    });
    if (view.kind !== 'home') throw new Error('expected a home view');
    expect(Object.keys(view.home)).toEqual([
      'headline',
      'status',
      'description',
      'links',
      'photos',
      'bannerSrc',
    ]);
    expect(view.home).toMatchObject({
      headline: "Alice's balcony garden",
      status: 'Watering at dusk',
      description: 'Tomatoes, herbs and a stubborn courgette.',
      bannerSrc: `/media/${ALICE}/${BANNER.cid}`,
    });
    expect(view.home.links).toEqual([
      { title: 'Community garden', url: 'https://example.org/garden', rel: HOME_LINK_REL },
    ]);
    expect(view.home.photos).toEqual([
      { src: `/media/${ALICE}/${PHOTO_A.cid}`, alt: 'Coral tomato seedlings' },
      { src: `/media/${ALICE}/${PHOTO_B.cid}`, alt: 'Teal watering can' },
    ]);
  });

  it('drops non-https links, trims text and allows missing alt text', () => {
    const view = buildHomeView({
      viewerDid: VIEWER,
      subjectDid: ALICE,
      home: aliceHome({
        payload: {
          v: 1,
          headline: '  balcony garden  ',
          links: [
            { title: 'Garden', url: 'https://example.org/garden' },
            { title: 'Bad scheme', url: 'javascript:alert(1)' },
          ],
          photosAlt: [''],
        },
        photos: [PHOTO_A],
      }),
      mediaUrl: (repo, cid) => `/local/${repo}/${cid}`,
    });
    if (view.kind !== 'home') throw new Error('expected a home view');
    expect(view.home.headline).toBe('balcony garden');
    expect(view.home.links.map((link) => link.title)).toEqual(['Garden']);
    expect(view.home.photos).toEqual([
      { src: `/local/${ALICE}/${PHOTO_A.cid}`, alt: '' },
    ]);
  });

  it('renders the default identity state when there is no home or an empty one', () => {
    const missing = buildHomeView({
      viewerDid: VIEWER,
      subjectDid: ALICE,
      profile: aliceProfile,
      home: null,
    });
    expect(missing.kind).toBe('default');
    expect('home' in missing).toBe(false);

    const empty = buildHomeView({
      viewerDid: VIEWER,
      subjectDid: ALICE,
      profile: aliceProfile,
      home: aliceHome({ payload: { v: 1 }, banner: undefined, photos: undefined }),
    });
    expect(empty.kind).toBe('default');
  });
});
