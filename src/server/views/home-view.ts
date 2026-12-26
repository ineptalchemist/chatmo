// Pure D42 `/home/<actor>` page view model, with no wall-clock reads and no
// OAuth/PDS imports: callers pass the resolved member profile and the
// already-loaded home record, so unit tests and the page agree on the same
// state. The chatmo
// theme is the only v1 rendering; home content follows the fixed field order
// headline -> status -> description -> links -> photos and a missing/empty
// home renders the default identity view.
// Tests: home-view.unit.test.ts.
import { avatarUrl, blobUrl, type HomeItem, type PublicProfile } from '../space-view';
import {
  avatarTint,
  handleLabel,
  profileInitial,
  profileName,
  shortDid,
  type AvatarTint,
} from '../profile-display';

export const HOME_THEME = 'chatmo' as const;
export const HOME_LINK_REL = 'nofollow noopener noreferrer ugc';

export interface HomeViewIdentity {
  did: string;
  name: string;
  handle?: string;
  shortDid: string;
  bio?: string;
  tint: AvatarTint;
  initials: string;
  hasAvatar: boolean;
  avatarSrc?: string;
}

export interface HomeLinkView {
  title: string;
  url: string;
  rel: typeof HOME_LINK_REL;
}

export interface HomePhotoView {
  src: string;
  alt: string;
}

export interface HomeBodyView {
  headline?: string;
  status?: string;
  description?: string;
  links: HomeLinkView[];
  photos: HomePhotoView[];
  bannerSrc?: string;
}

export interface HomeViewBase {
  theme: typeof HOME_THEME;
  identity: HomeViewIdentity;
  isOwner: boolean;
}

export type HomeView =
  | (HomeViewBase & { kind: 'home'; home: HomeBodyView })
  | (HomeViewBase & { kind: 'default' });

export interface BuildHomeViewInput {
  viewerDid: string;
  subjectDid: string;
  profile?: PublicProfile | null;
  home?: HomeItem | null;
  // Dev-preview override for deterministic local scene assets; live pages use
  // blobUrl (`/media/<repo>/<cid>`).
  mediaUrl?: (repo: string, cid: string) => string;
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function httpsUrl(value: string): string | undefined {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function buildHomeView(input: BuildHomeViewInput): HomeView {
  const profile = input.profile ?? undefined;
  const profileBio = nonEmpty(profile?.bio);
  const identity: HomeViewIdentity = {
    did: input.subjectDid,
    name: profileName(profile, input.subjectDid),
    ...(handleLabel(profile) ? { handle: handleLabel(profile) } : {}),
    shortDid: shortDid(input.subjectDid),
    ...(profileBio ? { bio: profileBio } : {}),
    tint: avatarTint(input.subjectDid),
    initials: profileInitial(profile, input.subjectDid),
    hasAvatar: Boolean(profile?.avatar),
    ...(profile?.avatar ? { avatarSrc: avatarUrl(input.subjectDid) } : {}),
  };
  const base: HomeViewBase = {
    theme: HOME_THEME,
    identity,
    isOwner: input.viewerDid === input.subjectDid,
  };

  const home = input.home;
  if (!home) return { ...base, kind: 'default' };

  const payload = home.payload ?? { v: 1 };
  const headline = nonEmpty(payload.headline);
  const status = nonEmpty(payload.status);
  const description = nonEmpty(payload.description);
  const links: HomeLinkView[] = (payload.links ?? [])
    .map((link) => ({
      title: nonEmpty(link.title),
      url: httpsUrl(link.url),
    }))
    .filter((link): link is { title: string; url: string } => Boolean(link.title && link.url))
    .map((link) => ({ ...link, rel: HOME_LINK_REL }));
  const mediaUrl = input.mediaUrl ?? blobUrl;
  const photos: HomePhotoView[] = (home.photos ?? []).map((photo, index) => ({
    src: mediaUrl(input.subjectDid, photo.cid),
    alt: nonEmpty(payload.photosAlt?.[index]) ?? '',
  }));
  const bannerSrc = home.banner ? mediaUrl(input.subjectDid, home.banner.cid) : undefined;

  const hasContent = Boolean(
    headline || status || description || links.length > 0 || photos.length > 0 || bannerSrc,
  );
  if (!hasContent) return { ...base, kind: 'default' };

  return {
    ...base,
    kind: 'home',
    home: {
      ...(headline ? { headline } : {}),
      ...(status ? { status } : {}),
      ...(description ? { description } : {}),
      links,
      photos,
      ...(bannerSrc ? { bannerSrc } : {}),
    },
  };
}
