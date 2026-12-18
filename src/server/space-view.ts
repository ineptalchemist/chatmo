// The view pages render from. Pages depend on the SpaceView interface, not on
// OAuth or a PDS. In development `YAPCHAT_DATA=fake` swaps in an in-memory
// fixture implementation; production builds compile that branch away.
import { createSpaceService } from './space';
import { encodeStoryPayload } from './payload';

export type Did = `did:${string}:${string}`;

export interface StrongRef {
  uri: string;
  cid: string;
}

export interface ReplyRef {
  root: StrongRef;
  parent: StrongRef;
}

export interface FeedItem {
  repo: string;
  rkey: string;
  text: string;
  createdAt: string;
  cid?: string;
  reply?: ReplyRef;
}

export interface ReplyItem extends FeedItem {
  reply: ReplyRef;
}

export interface StoryItem {
  repo: string;
  rkey: string;
  text?: string;
  image: unknown;
  expiresAt: string;
}

export interface MediaUpload {
  data: Uint8Array;
  mime: string;
}

export interface MediaItem {
  repo: string;
  rkey: string;
  blobs: unknown[];
  caption?: string;
  alt?: string[];
  createdAt: string;
}

export interface ProfileAvatar {
  data: Uint8Array;
  mime: string;
}

export interface ProfileItem {
  did: string;
  rkey: string;
  displayName: string;
  bio?: string;
  avatar?: unknown;
  updatedAt: string;
}

export interface SpaceMember {
  did: string;
  read: boolean;
  write: boolean;
}

export interface SpaceWriteOutput {
  uri: string;
  cid: string;
  validationStatus?: string;
}

// A reply target can be given as a strong ref, or as the target post's URI
// (the service resolves the CID and whether the target is itself a reply).
export type ReplyTarget = StrongRef | string;

export interface SpaceView {
  listFeed(did: string, limit?: number): Promise<FeedItem[]>;
  createPost(did: string, text: string): Promise<SpaceWriteOutput>;
  createReply(did: string, text: string, target: ReplyTarget): Promise<SpaceWriteOutput>;
  listReplies(did: string, rootUri: string): Promise<ReplyItem[]>;
  listThread(did: string, rootUri: string): Promise<ReplyItem[]>;
  listStories(did: string): Promise<StoryItem[]>;
  createStory(did: string, image: Uint8Array, mime: string, caption?: string): Promise<SpaceWriteOutput>;
  createMedia(
    did: string,
    uploads: MediaUpload[],
    caption?: string,
    alt?: string[],
  ): Promise<SpaceWriteOutput>;
  listMedia(did: string, limit?: number): Promise<MediaItem[]>;
  putProfile(
    did: string,
    displayName: string,
    bio?: string,
    avatar?: ProfileAvatar,
  ): Promise<SpaceWriteOutput>;
  getProfile(did: string, subject?: string): Promise<ProfileItem | null>;
  listProfiles(did: string): Promise<ProfileItem[]>;
  createCommunitySpace(did: string): Promise<string>;
  listMembers(did: string): Promise<SpaceMember[]>;
}

export const ACCEPTED_MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/octet-stream',
] as const;

export const MAX_MEDIA_BLOBS = 4;
export const MAX_MEDIA_BLOB_BYTES = 10 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const acceptedMimeTypes = new Set<string>(ACCEPTED_MEDIA_MIME_TYPES);

function assertAcceptedMime(label: string, mime: string): void {
  if (!acceptedMimeTypes.has(mime)) {
    throw new Error(`${label} has unsupported type: ${mime}`);
  }
}

export function validateMediaUploads(uploads: readonly MediaUpload[]): void {
  if (!Array.isArray(uploads) || uploads.length < 1 || uploads.length > MAX_MEDIA_BLOBS) {
    throw new Error(`media requires between 1 and ${MAX_MEDIA_BLOBS} blobs`);
  }
  for (const upload of uploads) {
    if (!upload || !(upload.data instanceof Uint8Array)) {
      throw new Error('media blob data must be a Uint8Array');
    }
    assertAcceptedMime('media blob', upload.mime);
    if (upload.data.byteLength > MAX_MEDIA_BLOB_BYTES) {
      throw new Error(`media blob exceeds ${MAX_MEDIA_BLOB_BYTES} bytes`);
    }
  }
}

export function validateAvatarUpload(avatar: ProfileAvatar): void {
  if (!avatar || !(avatar.data instanceof Uint8Array)) {
    throw new Error('avatar data must be a Uint8Array');
  }
  assertAcceptedMime('avatar', avatar.mime);
  if (avatar.data.byteLength > MAX_AVATAR_BYTES) {
    throw new Error(`avatar exceeds ${MAX_AVATAR_BYTES} bytes`);
  }
}

// Validate a story upload (image and caption) before any blob is uploaded, so
// a bad record cannot leave an orphaned blob behind. Returns the encoded payload.
export function validateStoryUpload(image: Uint8Array, mime: string, caption?: string): string {
  if (!image || !(image instanceof Uint8Array) || image.byteLength === 0) {
    throw new Error('story image is required');
  }
  assertAcceptedMime('story image', mime);
  if (image.byteLength > MAX_MEDIA_BLOB_BYTES) {
    throw new Error(`story image exceeds ${MAX_MEDIA_BLOB_BYTES} bytes`);
  }
  return encodeStoryPayload({ text: caption });
}

// D14 reply rules: a reply to a top-level post sets root = parent = target;
// a reply to a reply copies root from the target record.
export function buildReplyRef(target: StrongRef, targetReply?: ReplyRef): ReplyRef {
  const ref = { uri: target.uri, cid: target.cid };
  return {
    root: targetReply ? { ...targetReply.root } : { ...ref },
    parent: ref,
  };
}

// Fake data is a development-only affordance. `import.meta.env.DEV` is a
// build-time constant (true under `astro dev`, false under `astro build`), so
// in production this folds to `false` and the fake branches are unreachable.
const FAKE_ENABLED = import.meta.env.DEV && process.env.YAPCHAT_DATA === 'fake';

export function isFakeData(): boolean {
  return FAKE_ENABLED;
}

let pdsView: SpaceView | undefined;

export async function getSpaceView(): Promise<SpaceView> {
  if (FAKE_ENABLED) {
    const { fakeSpaceView } = await import('./fake-space');
    return fakeSpaceView;
  }
  return (pdsView ??= createSpaceService());
}

export interface ViewerSession {
  did: string;
  view: SpaceView;
}

// In fake mode there is no OAuth login, so a missing `did` cookie is treated as
// the fixture viewer. Otherwise a missing cookie means signed out.
export async function resolveViewer(cookieDid: string | undefined): Promise<ViewerSession | null> {
  if (FAKE_ENABLED) {
    const { fakeSpaceView, fakeViewerDid } = await import('./fake-space');
    return { did: cookieDid || fakeViewerDid, view: fakeSpaceView };
  }
  if (!cookieDid) return null;
  return { did: cookieDid, view: await getSpaceView() };
}
