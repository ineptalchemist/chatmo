// The view pages render from (including D39 direct-message item/contract
// types). Pages depend on the SpaceView interface, not on OAuth or a PDS. In
// development `CHATMO_DATA=fake` swaps in an in-memory fixture implementation;
// production builds compile that branch away.
// Tests: space-view.upload.unit.test.ts, stories.unit.test.ts, space-methods.unit.test.ts, direct-messages.unit.test.ts, fake-home.unit.test.ts.
import {
  clearViewerCaches,
  createSpaceService,
  restoreVerifiedOAuthSession,
} from './space';
import { encodeStoryPayload, type HomePayload, type HomePayloadInput } from './payload';
import { MAX_AVATAR_BYTES, MAX_MEDIA_BLOB_BYTES } from './media-limits';
import { ACCEPTED_MEDIA_MIME_TYPES, detectImageMimeType } from './image-type';
import { destroyAppSession, resolveAppSession } from './session';
import { sessionStore } from './stores';
import { perfCounter, perfSpan } from './perf-trace';
import type { StoryCleanupResult } from './story-cleanup';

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
  handle?: string;
}

// The BFF blob proxy route. DIDs contain `:` which is valid in a path segment
// and reaches the route handler as `params.repo` unchanged.
export function blobUrl(repo: string, cid: string): string {
  return `/media/${repo}/${cid}`;
}

// The BFF avatar proxy route: resolves the member's Bluesky avatar (or their
// space profile avatar) server-side and serves the bytes; no third-party URL
// reaches the browser.
export function avatarUrl(did: string): string {
  return `/avatar/${did}`;
}

export interface AvatarResult {
  data: Uint8Array;
  mimeType: string;
  version: string;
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

export interface StoryCommentWriteOutput extends StoryCommentItem {
  uri: string;
  cid: string;
  replayed: boolean;
  validationStatus?: string;
}

// D39: one direct message as read from an author's outbox space. `uri` is the
// computed canonical record URI; the thread merges both outboxes by
// `(createdAt, uri)`.
export interface DirectMessageItem {
  repo: string;
  rkey: string;
  text: string;
  createdAt: string;
  uri: string;
  cid?: string;
}

export interface DirectMessageWriteOutput extends DirectMessageItem {
  cid: string;
  replayed: boolean;
  validationStatus?: string;
}

// D39: one inbox row. `messages` are the first page of each outbox merged in
// ascending `(createdAt, uri)` order; `lastMessage` drives inbox ordering.
export interface DirectThreadItem {
  peerDid: string;
  messages: DirectMessageItem[];
  lastMessage: DirectMessageItem;
  lastMessageAt: string;
}

// D39 service methods shared by the real service (see
// DirectMessageSpaceView) and the fake view.
export interface DirectMessageSpaceView {
  sendDirectMessage(
    did: string,
    peerDid: string,
    text: string,
    submissionId?: string,
  ): Promise<DirectMessageWriteOutput>;
  listDirectThread(did: string, peerDid: string): Promise<ListResult<DirectMessageItem>>;
  listDirectThreads(did: string): Promise<ListResult<DirectThreadItem>>;
  deleteDirectMessage(did: string, peerDid: string, rkey: string): Promise<void>;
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
  handle?: string;
}

export interface FriendInviteInfo {
  did: string;
  createdAt: string;
  /** Rendezvous invite id (targeted invites; absent only in fixtures). */
  id?: string;
  status?: 'pending' | 'accepting' | 'declined';
  expiresAt?: string;
  /** Open capability links have no invitee DID and require their URL secret. */
  requiresSecret?: boolean;
  displayName?: string;
  avatar?: BlobRefView;
  handle?: string;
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

export interface AcceptInviteOptions {
  /** Targeted invite id from the Friends UI, or the id from a link landing. */
  inviteId?: string;
  /** Open-link capability secret from the URL fragment (never logged). */
  secret?: string;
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

// D42: one member's editable home page, read from their own personal space
// (`space.chatmo.home`, rkey `self`). `payload` is the decoded v1 payload.
export interface HomeItem {
  did: string;
  rkey: string;
  updatedAt: string;
  payload: HomePayload;
  banner?: BlobRefView;
  photos?: BlobRefView[];
}

// D42 `putHome` input: the payload text fields plus blob intent so a builder
// can edit text without re-uploading images.
// - `banner: undefined` keeps the current banner; `null` removes it; an image
//   upload replaces it.
// - `photos: undefined` keeps the current photo list; an array replaces the
//   list in order. Each entry is either an upload (a new photo) or
//   `{ keep: index }`, which carries the existing photo at that index through
//   without re-uploading; an empty array removes all photos.
export type HomePhotoInput = MediaUpload | { keep: number };

export interface HomeWriteInput extends HomePayloadInput {
  banner?: MediaUpload | null;
  photos?: HomePhotoInput[];
}

export interface SpaceMember {
  did: string;
  read: boolean;
  write: boolean;
  role?: string;
}

export class MutationConflictError extends Error {
  constructor(message: string = 'submission id already belongs to another target') {
    super(message);
    this.name = 'MutationConflictError';
  }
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
  clearInviteViewCaches?(did: string): void;
  cleanupExpiredFor(did: string): Promise<{
    stories: StoryCleanupResult;
    comments: StoryCleanupResult;
  }>;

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
    avatar?: ProfileAvatar | null,
  ): Promise<SpaceWriteOutput>;
  getProfile(did: string, subject?: string): Promise<ProfileItem | null>;
  listProfiles(did: string): Promise<ProfileItem[]>;
  // D42 home read/write: read/write the member's own space.chatmo.home.
  getHome(viewerDid: string, subjectDid: string): Promise<HomeItem | null>;
  putHome(did: string, input: HomeWriteInput): Promise<SpaceWriteOutput>;
  deleteHome(did: string): Promise<void>;
  // D42 `/home/<actor>`: resolve a handle (com.atproto.identity.resolveHandle,
  // the same path invites use) or accept a DID; null when invalid/unresolvable.
  resolveActor(viewerDid: string, handleOrDid: string): Promise<string | null>;
  // D42 resolved member identity for display: public handle + space profile
  // displayName/avatar with the public Bluesky profile fallback, merged per
  // field; never throws into page rendering.
  getMemberProfile(did: string, subject?: string): Promise<PublicProfile | null>;
  createCommunitySpace(did: string): Promise<string>;
  listMembers(did: string): Promise<SpaceMember[]>;
  getBlob(
    did: string,
    repo: string,
    cid: string,
  ): Promise<{ data: Uint8Array; mimeType: string } | null>;
  getAvatar(viewerDid: string, subjectDid: string): Promise<AvatarResult | null>;
  // D17/D18 personal story spaces, mutual invitations and story comments.
  getStoryFeed(did: string): Promise<StoryFeedResult>;
  deleteStory(did: string, rkey: string): Promise<void>;
  createOwnStory(
    did: string,
    image: Uint8Array,
    mime: string,
    caption?: string,
    submissionId?: string,
  ): Promise<SpaceWriteOutput>;
  listStoryComments(did: string, story: StrongRef): Promise<ListResult<StoryCommentItem>>;
  createStoryComment(
    did: string,
    story: StrongRef,
    text: string,
    submissionId?: string,
  ): Promise<StoryCommentWriteOutput>;
  getFriendsState(did: string): Promise<FriendsState>;
  inviteFriend(did: string, handleOrDid: string): Promise<InviteResult>;
  acceptInvite(did: string, inviterDid: string, options?: AcceptInviteOptions): Promise<void>;
  declineInvite(did: string, inviterDid: string, inviteId?: string): Promise<void>;
  cancelInvite(did: string, inviteeDid: string, inviteId?: string): Promise<void>;
  unfriend(did: string, friendDid: string): Promise<void>;
  // D39 direct messages.
  sendDirectMessage(
    did: string,
    peerDid: string,
    text: string,
    submissionId?: string,
  ): Promise<DirectMessageWriteOutput>;
  listDirectThread(did: string, peerDid: string): Promise<ListResult<DirectMessageItem>>;
  listDirectThreads(did: string): Promise<ListResult<DirectThreadItem>>;
  deleteDirectMessage(did: string, peerDid: string, rkey: string): Promise<void>;
}

export { MAX_MEDIA_BLOB_BYTES, MAX_AVATAR_BYTES } from './media-limits';
export { ACCEPTED_MEDIA_MIME_TYPES, detectImageMimeType } from './image-type';
export const MAX_MEDIA_BLOBS = 4;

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

export type HomeUploadErrorCode = 'invalid' | 'unsupported' | 'too-large';

export class HomeUploadError extends Error {
  constructor(
    readonly code: HomeUploadErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'HomeUploadError';
  }
}

// Detect the accepted image formats from their bytes (implemented in
// image-type.ts and re-exported above).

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

// D42: a home banner or photo is an image upload only (jpeg/png/webp, magic
// bytes matching the declared MIME, <= 10 MiB); octet-stream is never written
// before the D16 encryption path exists.
export function validateHomeImageUpload(label: string, upload: MediaUpload): void {
  if (!upload || !(upload.data instanceof Uint8Array)) {
    throw new HomeUploadError('invalid', `${label} data must be a Uint8Array`);
  }
  if (upload.data.byteLength === 0) {
    throw new HomeUploadError('invalid', `${label} image is required`);
  }
  if (!acceptedMimeTypes.has(upload.mime)) {
    throw new HomeUploadError('unsupported', `${label} has unsupported type: ${upload.mime}`);
  }
  if (upload.data.byteLength > MAX_MEDIA_BLOB_BYTES) {
    throw new HomeUploadError('too-large', `${label} exceeds ${MAX_MEDIA_BLOB_BYTES} bytes`);
  }
  const detected = detectImageMimeType(upload.data);
  if (!detected) {
    throw new HomeUploadError(
      'unsupported',
      `${label} content is not a JPEG, PNG or WebP image`,
    );
  }
  if (detected !== upload.mime) {
    throw new HomeUploadError(
      'unsupported',
      `${label} content type ${detected} does not match ${upload.mime}`,
    );
  }
}

export function isHomeKeepPhoto(entry: HomePhotoInput): entry is { keep: number } {
  return !!entry && typeof entry === 'object' && 'keep' in entry;
}

// Validate the blob intent (banner + photo list shape and each new upload)
// before anything is uploaded; keep indexes are bounds-checked against the
// current photo list by the writer.
export function validateHomeUploads(input: HomeWriteInput): void {
  if (input.banner !== undefined && input.banner !== null) {
    validateHomeImageUpload('home banner', input.banner);
  }
  if (input.photos !== undefined) {
    if (!Array.isArray(input.photos)) {
      throw new HomeUploadError('invalid', 'home photos must be an array');
    }
    if (input.photos.length > MAX_MEDIA_BLOBS) {
      throw new HomeUploadError('invalid', `home supports at most ${MAX_MEDIA_BLOBS} photos`);
    }
    input.photos.forEach((entry, index) => {
      if (isHomeKeepPhoto(entry)) {
        if (
          !entry ||
          Object.keys(entry).some((key) => key !== 'keep') ||
          !Number.isInteger(entry.keep) ||
          entry.keep < 0
        ) {
          throw new HomeUploadError(
            'invalid',
            `home photos[${index}].keep must be a non-negative integer index`,
          );
        }
        return;
      }
      validateHomeImageUpload(`home photos[${index}]`, entry as MediaUpload);
    });
  }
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
  return perfSpan('session.resolve', async () => {
    if (FAKE_ENABLED) {
      perfCounter('session.fake');
      const { fakeSpaceView, fakeViewerDid } = await import('./fake-space');
      return { did: fakeViewerDid, view: fakeSpaceView };
    }
    if (!cookieSid) {
      perfCounter('session.miss');
      return null;
    }
    const did = await resolveAppSession(cookieSid);
    if (!did) {
      perfCounter('session.miss');
      return null;
    }
    if (!(await sessionStore.get(did))) {
      await destroyAppSession(cookieSid);
      clearViewerCaches(did);
      perfCounter('session.miss');
      return null;
    }
    const outcome = await restoreVerifiedOAuthSession(did);
    if (outcome.status === 'scope-miss') {
      await sessionStore.del(did);
      await destroyAppSession(cookieSid);
      clearViewerCaches(did);
      perfCounter('session.scope.miss');
      return null;
    }
    if (outcome.status === 'expected-error') {
      await destroyAppSession(cookieSid);
      clearViewerCaches(did);
      perfCounter('session.miss');
      return null;
    }
    perfCounter('session.hit');
    return { did, view: await getSpaceView() };
  });
}

