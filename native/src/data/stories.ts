// Native story feed and own-story creation (D38 slice B). Mirrors the web
// BFF's observable rules in src/server/space.ts: own + verified-mutual active
// stories, owner-only story records, opportunistic own-expired cleanup,
// injected mutual verification, author identity merge, and D32 idempotent
// create via a submission-id rkey. Tests: native/test/data-stories.test.ts.
import {
  ACCEPTED_MEDIA_MIME_TYPES,
  detectImageMimeType,
} from '../../../shared/image-type';
import { MAX_MEDIA_BLOB_BYTES } from '../../../shared/media-limits';
import { decodeProfilePayload, decodeStoryPayload, encodeStoryPayload } from '../../../shared/payload';
import { isStorySubmissionId } from '../../../shared/story-submission';
import { uploadImageBlob, type BlobUploadClient } from './blobs';
import {
  COMMUNITY_SPACE_TYPE,
  PERSONAL_SPACE_KEY,
  ownSpaceUri,
  type SpaceReadClient,
  type SpaceStore,
  type SpacesService,
} from './spaces';
import {
  STORY_COLLECTION,
  createStory,
  deleteStory,
  getProfile,
  getStory,
  listAllStories,
  rkeyFromUri,
  type RecordWriteResult,
  type StoryRecord,
  type StoryRecordInput,
} from './records';
import { deleteExpiredStories, isExpiredStory, type ExpirableStoryEntry } from './story-cleanup';

export const STORY_TTL_MS = 24 * 60 * 60 * 1000;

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

export interface ListError {
  repo?: string;
  message: string;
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

export interface StoryFeedResult {
  own: StoryItem[];
  mutuals: StoryItem[];
  errors: ListError[];
}

export interface StrongRef {
  uri: string;
  cid?: string;
}

export interface StoryWriteResult {
  uri: string;
  cid: string;
}

export interface MutualCheckResult {
  mutual: boolean;
}

/** Narrow mutual verification interface injected from slice C (friends.ts). */
export interface MutualVerifier {
  verifyMutual(viewerDid: string, otherDid: string): Promise<MutualCheckResult>;
}

/** Candidate list + verification for the story feed; slice C supplies this. */
export interface MutualDirectory extends MutualVerifier {
  candidateMutuals(viewerDid: string): Promise<string[]>;
}

export interface AuthorIdentityLookup {
  resolveDidDocument(
    did: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ handle?: string | null; pdsUrl?: string | null } | null>;
  getPublicProfile(
    did: string,
    options?: { pdsUrl?: string; signal?: AbortSignal },
  ): Promise<{
    displayName?: string | null;
    avatarCid?: string | null;
    avatarMimeType?: string | null;
    avatarSize?: number | null;
  } | null>;
}

export interface StoryFeedDeps {
  spaces: SpacesService;
  identity: AuthorIdentityLookup;
  mutuals: MutualDirectory;
}

export interface CreateStoryDeps {
  spaces: SpacesService;
  /** Optional blob uploader override (defaults to the session client). */
  upload?: BlobUploadClient;
}

export type NowInput = number | string | Date;

export interface StoryFeedOptions {
  now?: NowInput;
}

export interface CreateStoryUpload {
  image: Uint8Array;
  mime: string;
  caption?: string;
}

export interface CreateOwnStoryOptions {
  submissionId?: string;
  now?: NowInput;
}

// ---------------------------------------------------------------------------
// Pure URI, time and ordering helpers
// ---------------------------------------------------------------------------

export function resolveNowMs(now?: NowInput): number {
  if (now === undefined) return Date.now();
  if (typeof now === 'number') {
    if (!Number.isFinite(now)) throw new TypeError('now must be a finite timestamp');
    return now;
  }
  if (now instanceof Date) {
    const ms = now.getTime();
    if (!Number.isFinite(ms)) throw new TypeError('now must be a valid Date');
    return ms;
  }
  const ms = Date.parse(now);
  if (!Number.isFinite(ms)) throw new TypeError('now must be a valid timestamp');
  return ms;
}

export function timeValue(value: unknown): number {
  if (typeof value !== 'string' || value.length === 0) return -Infinity;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? -Infinity : parsed;
}

export function spaceRecordUri(
  spaceOwnerDid: string,
  repoDid: string,
  collection: string,
  rkey: string,
): string {
  return `at:space/${spaceOwnerDid}/${COMMUNITY_SPACE_TYPE}/${PERSONAL_SPACE_KEY}/${repoDid}/${collection}/${rkey}`;
}

// D18: canonical record URI for a story in its owner's personal space:
// at:space/<owner>/space.chatmo.community/self/<owner>/space.chatmo.story/<rkey>.
export function storyRecordUri(ownerDid: string, rkey: string): string {
  return spaceRecordUri(ownerDid, ownerDid, STORY_COLLECTION, rkey);
}

export function parseStoryRecordUri(uri: string): { owner: string; rkey: string } {
  const parts = typeof uri === 'string' ? uri.split('/') : [];
  if (parts.length !== 7) throw new Error(`invalid story URI: ${String(uri)}`);
  const [scheme, owner, spaceType, key, repo, collection, rkey] = parts;
  if (
    scheme !== 'at:space' ||
    spaceType !== COMMUNITY_SPACE_TYPE ||
    key !== PERSONAL_SPACE_KEY ||
    repo !== owner ||
    collection !== STORY_COLLECTION ||
    !owner ||
    !rkey
  ) {
    throw new Error(`invalid story URI: ${String(uri)}`);
  }
  return { owner, rkey };
}

export function recordRkeyFromUri(uri: string): string {
  const fromRecord = rkeyFromUri(uri);
  if (fromRecord) return fromRecord;
  const parts = uri.split('/');
  const last = parts[parts.length - 1];
  if (!last) throw new Error('invalid record URI');
  return last;
}

export function filterActiveStories<T extends Pick<StoryItem, 'expiresAt'>>(
  stories: readonly T[],
  nowMs: number,
): T[] {
  return stories.filter((story) => timeValue(story.expiresAt) > nowMs);
}

function plainCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortStoryItems<T extends { repo: string; rkey: string; createdAt?: string }>(
  items: readonly T[],
): T[] {
  return items.slice().sort((a, b) => {
    const ta = timeValue(a.createdAt);
    const tb = timeValue(b.createdAt);
    if (ta !== tb) {
      if (ta === -Infinity) return 1;
      if (tb === -Infinity) return -1;
      return tb - ta;
    }
    const repo = plainCompare(a.repo, b.repo);
    if (repo !== 0) return repo;
    return plainCompare(a.rkey, b.rkey);
  });
}

export function withAuthor<T extends { repo: string }>(
  item: T,
  authors: ReadonlyMap<string, PublicProfile>,
): T & { author?: PublicProfile } {
  const author = authors.get(item.repo);
  if (!author) return { ...item };
  return {
    ...item,
    author: {
      ...author,
      ...(author.avatar !== undefined ? { avatar: { ...author.avatar } } : {}),
    },
  };
}

export function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

export function isMembershipNotReadyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { status?: unknown; error?: unknown };
  if (candidate.status === 403 || candidate.status === 404) return true;
  const code = typeof candidate.error === 'string' ? candidate.error : '';
  return [
    'SpaceNotFound',
    'RepoNotFound',
    'Forbidden',
    'PermissionDenied',
    'AccessDenied',
    'NotFound',
  ].includes(code);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toBlobRefView(value: unknown): BlobRefView | null {
  if (!isRecord(value)) return null;
  let cid: string | null = null;
  if (typeof value.ref === 'string' && value.ref.length > 0) {
    cid = value.ref;
  } else if (isRecord(value.ref)) {
    const link = value.ref.$link;
    if (typeof link === 'string' && link.length > 0) {
      cid = link;
    } else {
      const ref = value.ref as { toString?: () => string };
      const text = typeof ref.toString === 'function' ? ref.toString() : '';
      if (text && text !== '[object Object]') cid = text;
    }
  } else if (typeof value.cid === 'string' && value.cid.length > 0) {
    cid = value.cid;
  }
  const mimeType = typeof value.mimeType === 'string' ? value.mimeType : '';
  if (!cid || !mimeType) return null;
  const size =
    typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 0
      ? value.size
      : 0;
  return { cid, mimeType, size };
}

// ---------------------------------------------------------------------------
// Author identity join
// ---------------------------------------------------------------------------

interface SpaceProfileFields {
  displayName?: string;
  bio?: string;
  avatar?: BlobRefView;
}

interface ResolvedAuthorIdentity {
  handle?: string;
  displayName?: string;
  avatar?: BlobRefView;
}

function nonEmpty(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

async function readSpaceProfile(
  space: SpaceReadClient,
  repo: string,
  errors?: ListError[],
): Promise<SpaceProfileFields | null> {
  let record;
  try {
    record = await getProfile(space, { repo });
  } catch (error) {
    if (errors) errors.push({ repo, message: toErrorMessage(error) });
    return null;
  }
  if (!record) return null;
  try {
    const value = record.value as unknown;
    if (!isRecord(value) || typeof value.payload !== 'string') return null;
    const decoded = decodeProfilePayload(value.payload);
    const avatar = toBlobRefView(value.avatar);
    return {
      displayName: decoded.displayName,
      ...(decoded.bio !== undefined ? { bio: decoded.bio } : {}),
      ...(avatar ? { avatar } : {}),
    };
  } catch {
    /* skip malformed profile payloads */
    return null;
  }
}

async function lookupPublicIdentity(
  identity: AuthorIdentityLookup,
  repo: string,
): Promise<ResolvedAuthorIdentity | undefined> {
  let handle: string | undefined;
  let pdsUrl: string | undefined;
  try {
    const doc = await identity.resolveDidDocument(repo);
    if (doc) {
      handle = nonEmpty(doc.handle);
      pdsUrl = doc.pdsUrl ?? undefined;
    }
  } catch {
    /* public identity failures degrade to the space profile */
  }
  let profile: Awaited<ReturnType<AuthorIdentityLookup['getPublicProfile']>> = null;
  try {
    profile = await identity.getPublicProfile(repo, pdsUrl ? { pdsUrl } : {});
  } catch {
    profile = null;
  }
  const displayName = nonEmpty(profile?.displayName);
  let avatar: BlobRefView | undefined;
  if (profile && profile.avatarCid && profile.avatarMimeType) {
    const rawSize = profile.avatarSize;
    const size =
      typeof rawSize === 'number' && Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : 0;
    avatar = { cid: profile.avatarCid, mimeType: profile.avatarMimeType, size };
  }
  if (handle === undefined && displayName === undefined && avatar === undefined) return undefined;
  return {
    ...(handle !== undefined ? { handle } : {}),
    ...(displayName !== undefined ? { displayName } : {}),
    ...(avatar !== undefined ? { avatar } : {}),
  };
}

function mergeAuthorProfile(
  spaceProfile: SpaceProfileFields | undefined,
  identity: ResolvedAuthorIdentity | undefined,
): PublicProfile | undefined {
  const displayName = nonEmpty(identity?.displayName) ?? nonEmpty(spaceProfile?.displayName);
  const bio = nonEmpty(spaceProfile?.bio);
  const avatar = identity?.avatar ?? spaceProfile?.avatar;
  const handle = nonEmpty(identity?.handle);
  if (!displayName && !bio && !avatar && !handle) return undefined;
  return {
    ...(displayName !== undefined ? { displayName } : {}),
    ...(bio !== undefined ? { bio } : {}),
    ...(avatar !== undefined ? { avatar: { ...avatar } } : {}),
    ...(handle !== undefined ? { handle } : {}),
  };
}

/**
 * Resolve the display identity for one repo: the space profile record in the
 * given space merged with the public identity (public displayName/avatar win,
 * the space profile supplies fallback displayName/avatar and bio, handle comes
 * from identity resolution). Never throws for identity failures.
 */
export async function authorsForRepository(
  space: SpaceReadClient,
  repo: string,
  identity: AuthorIdentityLookup,
  errors?: ListError[],
): Promise<Map<string, PublicProfile>> {
  const spaceProfile = await readSpaceProfile(space, repo, errors);
  const publicIdentity = await lookupPublicIdentity(identity, repo);
  const merged = mergeAuthorProfile(spaceProfile ?? undefined, publicIdentity);
  const map = new Map<string, PublicProfile>();
  if (merged) map.set(repo, merged);
  return map;
}

// ---------------------------------------------------------------------------
// Own story collection
// ---------------------------------------------------------------------------

async function collectOwnerStories(
  space: SpaceReadClient,
  ownerDid: string,
  nowMs: number,
  cleanupEntries?: ExpirableStoryEntry[],
): Promise<StoryItem[]> {
  const items: StoryItem[] = [];
  for await (const record of listAllStories(space, { repo: ownerDid })) {
    const value = record.value as unknown;
    if (!isRecord(value)) continue;
    if (cleanupEntries && isExpiredStory(value.expiresAt, nowMs)) {
      cleanupEntries.push({ repo: ownerDid, rkey: record.rkey, expiresAt: value.expiresAt });
    }
    try {
      if (typeof value.payload !== 'string') continue;
      const payload = decodeStoryPayload(value.payload);
      const image = toBlobRefView(value.image);
      const createdAt = value.createdAt;
      const expiresAt = value.expiresAt;
      if (!image || typeof createdAt !== 'string' || typeof expiresAt !== 'string') continue;
      items.push({
        repo: ownerDid,
        rkey: record.rkey,
        ...(payload.text !== undefined ? { text: payload.text } : {}),
        image,
        expiresAt,
        createdAt,
        cid: record.cid,
        uri: storyRecordUri(ownerDid, record.rkey),
      });
    } catch {
      /* skip records whose payload or envelope is malformed */
    }
  }
  return items;
}

// ---------------------------------------------------------------------------
// Story feed
// ---------------------------------------------------------------------------

export async function getStoryFeed(
  viewerDid: string,
  deps: StoryFeedDeps,
  options: StoryFeedOptions = {},
): Promise<StoryFeedResult> {
  const nowMs = resolveNowMs(options.now);
  const errors: ListError[] = [];
  let own: StoryItem[] = [];

  let ownSpace: SpaceStore | undefined;
  try {
    const opened = await deps.spaces.ensureOwnSpace();
    ownSpace = opened.space;
  } catch (error) {
    errors.push({ repo: viewerDid, message: toErrorMessage(error) });
  }

  if (ownSpace) {
    try {
      const cleanup: ExpirableStoryEntry[] = [];
      const rawOwn = await collectOwnerStories(ownSpace, viewerDid, nowMs, cleanup);
      if (cleanup.length > 0) {
        try {
          await deleteExpiredStories({
            entries: cleanup,
            viewerDid,
            now: nowMs,
            deleteRecord: ({ rkey }) => deleteStory(ownSpace as SpaceStore, rkey),
          });
        } catch {
          /* opportunistic cleanup never fails the feed */
        }
      }
      const authors = await authorsForRepository(ownSpace, viewerDid, deps.identity, errors);
      own = sortStoryItems(
        filterActiveStories(rawOwn, nowMs).map((item) => withAuthor(item, authors)),
      );
    } catch (error) {
      errors.push({ repo: viewerDid, message: toErrorMessage(error) });
      own = [];
    }
  }

  let candidates: string[] = [];
  try {
    const listed = await deps.mutuals.candidateMutuals(viewerDid);
    candidates = [...new Set(listed)]
      .filter((did) => typeof did === 'string' && did.length > 0 && did !== viewerDid)
      .sort();
  } catch (error) {
    errors.push({ message: toErrorMessage(error) });
  }

  const mutualItems: StoryItem[] = [];
  for (const mutualDid of candidates) {
    try {
      const evaluation = await deps.mutuals.verifyMutual(viewerDid, mutualDid);
      if (!evaluation?.mutual) continue;
      const space = deps.spaces.openOtherSpace(ownSpaceUri(mutualDid)).space;
      const raw = await collectOwnerStories(space, mutualDid, nowMs);
      const authors = await authorsForRepository(space, mutualDid, deps.identity);
      mutualItems.push(
        ...filterActiveStories(raw, nowMs).map((item) => withAuthor(item, authors)),
      );
    } catch (error) {
      if (!isMembershipNotReadyError(error)) {
        errors.push({ repo: mutualDid, message: toErrorMessage(error) });
      }
    }
  }

  return { own, mutuals: sortStoryItems(mutualItems), errors };
}

// ---------------------------------------------------------------------------
// Own story creation (D32)
// ---------------------------------------------------------------------------

export type StoryUploadErrorCode = 'required' | 'unsupported' | 'too-large';

export class StoryUploadError extends Error {
  readonly code: StoryUploadErrorCode;

  constructor(code: StoryUploadErrorCode, message: string) {
    super(message);
    this.name = 'StoryUploadError';
    this.code = code;
  }
}

const acceptedMimeTypes = new Set<string>(ACCEPTED_MEDIA_MIME_TYPES);

/**
 * Validate a story upload before any blob is uploaded or space touched.
 * Returns the encoded story payload (validates the caption through the shared
 * payload contract); declared MIME must match the magic-byte sniffed type.
 */
export function validateStoryUpload(image: Uint8Array, mime: string, caption?: string): string {
  if (!image || !(image instanceof Uint8Array) || image.byteLength === 0) {
    throw new StoryUploadError('required', 'story image is required');
  }
  if (typeof mime !== 'string' || !acceptedMimeTypes.has(mime)) {
    throw new StoryUploadError('unsupported', `story image has unsupported type: ${String(mime)}`);
  }
  if (image.byteLength > MAX_MEDIA_BLOB_BYTES) {
    throw new StoryUploadError('too-large', `story image exceeds ${MAX_MEDIA_BLOB_BYTES} bytes`);
  }
  const detected = detectImageMimeType(image);
  if (!detected) {
    throw new StoryUploadError(
      'unsupported',
      'story image content is not a JPEG, PNG or WebP image',
    );
  }
  if (detected !== mime) {
    throw new StoryUploadError(
      'unsupported',
      `story image content type ${detected} does not match ${mime}`,
    );
  }
  return encodeStoryPayload({ text: caption });
}

function isRecordAlreadyExistsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { error?: unknown; code?: unknown; name?: unknown };
  return (
    candidate.error === 'RecordAlreadyExists' ||
    candidate.code === 'RecordAlreadyExists' ||
    candidate.name === 'RecordAlreadyExists'
  );
}

export async function createOwnStory(
  viewerDid: string,
  upload: CreateStoryUpload,
  deps: CreateStoryDeps,
  options: CreateOwnStoryOptions = {},
): Promise<StoryWriteResult> {
  const payload = validateStoryUpload(upload.image, upload.mime, upload.caption);
  const nowMs = resolveNowMs(options.now);
  const submissionKey = isStorySubmissionId(options.submissionId) ? options.submissionId : undefined;
  const { space } = await deps.spaces.ensureOwnSpace();

  const readExisting = async (rkey: string): Promise<StoryWriteResult> => {
    const existing = await getStory(space, rkey, { repo: viewerDid });
    if (!existing) throw new Error('story record not found');
    return { uri: storyRecordUri(viewerDid, rkey), cid: existing.cid };
  };

  if (submissionKey) {
    const existing = await getStory(space, submissionKey, { repo: viewerDid });
    if (existing) {
      return { uri: storyRecordUri(viewerDid, submissionKey), cid: existing.cid };
    }
  }

  const uploadClient = deps.upload ?? (deps.spaces.client as unknown as BlobUploadClient);
  const uploaded = await uploadImageBlob(uploadClient, upload.image);
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + STORY_TTL_MS).toISOString();
  const record: StoryRecordInput = {
    image: uploaded.blob,
    createdAt: createdAt as never,
    expiresAt: expiresAt as never,
    payload,
  };

  let result: RecordWriteResult;
  if (!submissionKey) {
    result = await createStory(space, record);
  } else {
    try {
      result = await createStory(space, record, { rkey: submissionKey });
    } catch (error) {
      if (!isRecordAlreadyExistsError(error)) throw error;
      return readExisting(submissionKey);
    }
  }

  const rkey = recordRkeyFromUri(result.uri);
  return { uri: storyRecordUri(viewerDid, rkey), cid: result.cid };
}
