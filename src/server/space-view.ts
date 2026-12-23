// The view pages render from. Pages depend on the SpaceView interface, not on
// OAuth or a PDS. In development `CHATMO_DATA=fake` swaps in an in-memory
// fixture implementation; production builds compile that branch away.
import { isExpectedSessionError } from '@atproto/oauth-client-node';
import { createSpaceService } from './space';
import { encodeStoryPayload } from './payload';
import { oauthClient } from './oauth';
import { sessionHasCurrentScope } from './config';
import { MAX_MEDIA_BLOB_BYTES } from './media-limits';
import { destroyAppSession, resolveAppSession } from './session';
import { sessionStore } from './stores';

export type Did = `did:${string}:${string}`;

export interface StrongRef {
  uri: string;
  cid: string;
}

export interface ReplyRef {
  root: StrongRef;
  parent: StrongRef;
}

export interface ListError {
  repo?: string;
  message: string;
}

export interface ListResult<T> {
  items: T[];
  cursor?: string;
  errors: ListError[];
}

export interface ListOptions {
  limit?: number;
  cursor?: string;
}

export interface FeedItem {
  kind: 'post';
  repo: string;
  rkey: string;
  text: string;
  createdAt: string;
  cid?: string;
  reply?: ReplyRef;
  author?: PublicProfile;
}

export interface ReplyItem extends FeedItem {
  reply: ReplyRef;
}

export interface BlobRefView {
  cid: string;
  mimeType: string;
  size: number;
}

export interface PublicProfile {
  displayName?: string;
  bio?: string;
  avatar?: BlobRefView;
}

// The BFF blob proxy route. DIDs contain `:` which is valid in a path segment
// and reaches the route handler as `params.repo` unchanged.
export function blobUrl(repo: string, cid: string): string {
  return `/media/${repo}/${cid}`;
}

export interface StoryItem {
  repo: string;
  rkey: string;
  text?: string;
  image: BlobRefView;
  expiresAt: string;
  createdAt: string;
  cid?: string;
  uri?: string;
  author?: PublicProfile;
}

// D18: canonical record URI for a story in its owner's personal space:
// at:space/<owner>/space.chatmo.community/self/<owner>/space.chatmo.story/<rkey>.
export function storyRecordUri(owner: string, rkey: string): string {
  return `at:space/${owner}/space.chatmo.community/self/${owner}/space.chatmo.story/${rkey}`;
}

export interface StoryCommentItem {
  repo: string;
  rkey: string;
  storyUri: string;
  text: string;
  createdAt: string;
  expiresAt: string;
  cid?: string;
  author?: PublicProfile;
}

export interface StoryFeedResult {
  own: StoryItem[];
  mutuals: StoryItem[];
  errors: ListError[];
}

export interface FriendInfo {
  did: string;
  displayName?: string;
  avatar?: BlobRefView;
}

export interface FriendInviteInfo {
  did: string;
  createdAt: string;
  displayName?: string;
}

export interface FriendsState {
  friends: FriendInfo[];
  incoming: FriendInviteInfo[];
  outgoing: FriendInviteInfo[];
}

export interface InviteResult {
  status: 'pending' | 'accepted' | 'already_mutual';
  did: string;
}

export interface MediaUpload {
  data: Uint8Array;
  mime: string;
}

export interface MediaItem {
  kind: 'media';
  repo: string;
  rkey: string;
  blobs: BlobRefView[];
  caption?: string;
  alt?: string[];
  createdAt: string;
  cid?: string;
  author?: PublicProfile;
}

export type TimelineEntry = FeedItem | MediaItem;

export interface ProfileAvatar {
  data: Uint8Array;
  mime: string;
}

export interface ProfileItem {
  did: string;
  rkey: string;
  displayName: string;
  bio?: string;
  avatar?: BlobRefView;
  updatedAt: string;
}

export interface SpaceMember {
  did: string;
  read: boolean;
  write: boolean;
  role?: string;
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
  listFeed(did: string, opts?: ListOptions): Promise<ListResult<TimelineEntry>>;
  createPost(did: string, text: string): Promise<SpaceWriteOutput>;
  createReply(did: string, text: string, target: ReplyTarget): Promise<SpaceWriteOutput>;
  listReplies(did: string, rootUri: string): Promise<ReplyItem[]>;
  listThread(did: string, rootUri: string): Promise<ReplyItem[]>;
  listStories(did: string, opts?: ListOptions): Promise<ListResult<StoryItem>>;
  createStory(did: string, image: Uint8Array, mime: string, caption?: string): Promise<SpaceWriteOutput>;
  createMedia(
    did: string,
    uploads: MediaUpload[],
    caption?: string,
    alt?: string[],
  ): Promise<SpaceWriteOutput>;
  listMedia(did: string, opts?: ListOptions): Promise<ListResult<MediaItem>>;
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
  getBlob(
    did: string,
    repo: string,
    cid: string,
  ): Promise<{ data: Uint8Array; mimeType: string } | null>;
  // D17/D18 personal story spaces, mutual invitations and story comments.
  getStoryFeed(did: string): Promise<StoryFeedResult>;
  createOwnStory(
    did: string,
    image: Uint8Array,
    mime: string,
    caption?: string,
  ): Promise<SpaceWriteOutput>;
  listStoryComments(did: string, story: StrongRef): Promise<ListResult<StoryCommentItem>>;
  createStoryComment(did: string, story: StrongRef, text: string): Promise<SpaceWriteOutput>;
  getFriendsState(did: string): Promise<FriendsState>;
  inviteFriend(did: string, handleOrDid: string): Promise<InviteResult>;
  acceptInvite(did: string, inviterDid: string): Promise<void>;
  declineInvite(did: string, inviterDid: string): Promise<void>;
  cancelInvite(did: string, inviteeDid: string): Promise<void>;
  unfriend(did: string, friendDid: string): Promise<void>;
}

// D14: lexicons accept application/octet-stream for future encrypted blobs,
// but until encryption exists the app accepts image types only.
export const ACCEPTED_MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export { MAX_MEDIA_BLOB_BYTES } from './media-limits';
export const MAX_MEDIA_BLOBS = 4;
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const acceptedMimeTypes = new Set<string>(ACCEPTED_MEDIA_MIME_TYPES);

export type StoryUploadErrorCode = 'required' | 'unsupported' | 'too-large';

export class StoryUploadError extends Error {
  constructor(
    readonly code: StoryUploadErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'StoryUploadError';
  }
}

// Detect the accepted image formats from their bytes; a browser-supplied MIME
// type (or an empty one) is never trusted to decide the upload type.
export function detectImageMimeType(
  image: Uint8Array,
): (typeof ACCEPTED_MEDIA_MIME_TYPES)[number] | null {
  const startsWith = (offset: number, signature: readonly number[]): boolean => {
    if (image.length < offset + signature.length) return false;
    for (let i = 0; i < signature.length; i += 1) {
      if (image[offset + i] !== signature[i]) return false;
    }
    return true;
  };
  if (startsWith(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(0, [0x52, 0x49, 0x46, 0x46]) && startsWith(8, [0x57, 0x45, 0x42, 0x50])) {
    return 'image/webp';
  }
  return null;
}

function assertAcceptedMime(label: string, mime: string): void {
  if (!acceptedMimeTypes.has(mime)) {
    throw new StoryUploadError('unsupported', `${label} has unsupported type: ${mime}`);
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
    throw new StoryUploadError('required', 'story image is required');
  }
  assertAcceptedMime('story image', mime);
  if (image.byteLength > MAX_MEDIA_BLOB_BYTES) {
    throw new StoryUploadError('too-large', `story image exceeds ${MAX_MEDIA_BLOB_BYTES} bytes`);
  }
  const detected = detectImageMimeType(image);
  if (!detected) {
    throw new StoryUploadError('unsupported', 'story image content is not a JPEG, PNG or WebP image');
  }
  if (detected !== mime) {
    throw new StoryUploadError(
      'unsupported',
      `story image content type ${detected} does not match ${mime}`,
    );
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
const FAKE_ENABLED = import.meta.env.DEV && process.env.CHATMO_DATA === 'fake';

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

// In fake mode there is no OAuth login: the viewer is always the fixture
// viewer from fixtures/space.json, and any `sid` cookie value is ignored (the
// cookie never selects or carries a DID). Otherwise the cookie holds an opaque
// session id that maps to a DID through the session store (never a DID
// itself). A session whose stored OAuth grant is missing or revoked is treated
// as signed out.
export async function resolveViewer(cookieSid: string | undefined): Promise<ViewerSession | null> {
  if (FAKE_ENABLED) {
    const { fakeSpaceView, fakeViewerDid } = await import('./fake-space');
    return { did: fakeViewerDid, view: fakeSpaceView };
  }
  if (!cookieSid) return null;
  const did = await resolveAppSession(cookieSid);
  if (!did) return null;
  if (!(await sessionStore.get(did))) {
    await destroyAppSession(cookieSid);
    return null;
  }
  try {
    const client = await oauthClient();
    const session = await client.restore(did as Did);
    if (!(await sessionHasCurrentScope(session))) {
      await sessionStore.del(did);
      await destroyAppSession(cookieSid);
      return null;
    }
  } catch (err) {
    if (isExpectedSessionError(err)) {
      await destroyAppSession(cookieSid);
      return null;
    }
    throw err;
  }
  return { did, view: await getSpaceView() };
}
