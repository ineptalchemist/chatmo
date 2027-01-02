// Server-only space work: community/personal spaces, stories, comments, D39
// direct-message outboxes and friend lifecycle hooks. All credentials stay in
// this module's scope: pages only receive the data they render.
// Tests: space-methods.unit.test.ts, space-blob.unit.test.ts, space-authority.unit.test.ts, direct-messages.unit.test.ts, stories.unit.test.ts, timeline.unit.test.ts, test/protocol/*.test.ts.
import { createHash } from 'node:crypto';
import {
  Client,
  getBlobCidString,
  getBlobMime,
  getBlobSize,
  type BlobRef,
  type SpaceRefString,
} from '@atproto/lex';
import {
  SpaceClient,
  listSpaces,
  SpaceManager,
  MemberspacePolicyManager,
  memberspace,
  buildSpaceCredentialProvider,
  delegationTokenProviderFor,
  type SpaceCredential,
  type SpaceCredentialProvider,
} from '@atproto/lex-space';
import { createDidResolver, type AtprotoDidResolver } from '@atproto-labs/did-resolver';
import { safeFetch, asBindableFetch } from './safe-outbound-fetch';
import { safeOAuthFetch } from './safe-oauth-fetch';
import { isExpectedSessionError, type NodeOAuthClient } from '@atproto/oauth-client-node';
import { oauthClient } from './oauth';
import {
  communitySpace,
  directSpace,
  home,
  media,
  member,
  message,
  post,
  profile,
  resolveHandle,
  story,
  storyComment,
} from './lexicons';
import { loadConfig, sessionHasCurrentScope } from './config';
import {
  assertAllowlisted,
  buildMemberRoster,
  decodeMemberRecord,
  type RosterRecord,
} from './members';
import { filterActiveStories } from './feed';
import {
  deleteExpiredStories,
  isExpiredStory,
  type ExpirableStoryEntry,
  type StoryCleanupResult,
} from './story-cleanup';
import {
  collectPerRepo,
  decodeCursor,
  DEFAULT_LIST_LIMIT,
  mapBounded,
  mergeTimeline,
  profileToPublicProfile,
  sortEntries,
  timeValue,
  toListResult,
  withAuthor,
} from './list';
import {
  BoundedTtlCache,
  createPublicProfileService,
  mergePublicProfile,
  type PublicProfileService,
} from './public-profiles';
import { detectImageMimeType } from './image-type';
import { MAX_AVATAR_BYTES } from './media-limits';
import { isStorySubmissionId, isSubmissionId } from './story-submission';
import {
  candidateMutualDids,
  classifySpaceAccessError,
  evaluateMutual,
  evaluateOwnHalfCleanup,
  isFriendMemberRecord,
  rosterHasSubject,
  type MemberRecordView,
  type MutualEvaluation,
  type OtherHalfEvidence,
  type OwnHalfEvidence,
  type SpaceAccessErrorKind,
} from './mutual-rules';
import {
  PayloadError,
  decodeHomePayload,
  decodeMediaPayload,
  decodeMessagePayload,
  decodePostPayload,
  decodeProfilePayload,
  decodeStoryCommentPayload,
  decodeStoryPayload,
  encodeHomePayload,
  encodeMediaPayload,
  encodeMessagePayload,
  encodePostPayload,
  encodeProfilePayload,
  encodeStoryCommentPayload,
} from './payload';
import { RendezvousError, type InviteView, type RendezvousStore } from './rendezvous';
import { getRendezvousStore } from './rendezvous-runtime';
import {
  FriendLocalStateStore,
  getFriendLocalStateStore,
} from './friend-local-state';
import { LegacyFriendsStore, getLegacyFriendsStore } from './legacy-friends';
import {
  buildReplyRef,
  HomeUploadError,
  MutationConflictError,
  isHomeKeepPhoto,
  storyRecordUri,
  validateAvatarUpload,
  validateHomeUploads,
  validateMediaUploads,
  validateStoryUpload,
  type AvatarResult,
  type BlobRefView,
  type Did,
  type AcceptInviteOptions,
  type DirectMessageItem,
  type DirectMessageWriteOutput,
  type DirectMessageSpaceView,
  type DirectThreadItem,
  type FeedItem,
  type FriendInfo,
  type FriendInviteInfo,
  type FriendsState,
  type HomeItem,
  type HomeWriteInput,
  type InviteResult,
  type ListError,
  type ListOptions,
  type ListResult,
  type MediaItem,
  type MediaUpload,
  type ProfileAvatar,
  type ProfileItem,
  type PublicProfile,
  type ReplyItem,
  type ReplyTarget,
  type SpaceMember,
  type SpaceView,
  type SpaceWriteOutput,
  type StoryCommentItem,
  type StoryCommentWriteOutput,
  type StoryFeedResult,
  type StoryItem,
  type StrongRef,
  type TimelineEntry,
} from './space-view';
import { perfCounter, perfSpan } from './perf-trace';
import { invalidateRequest, memoizeRequest } from './request-context';

export type { Did } from './space-view';

const DEFAULT_OAUTH_SCOPE: object = Object.freeze({});

export interface VerifiedOAuthSessionOutcome {
  status: 'ok' | 'expected-error' | 'scope-miss';
  restored: { session: unknown; lexClient: Client } | null;
}

export async function restoreVerifiedOAuthSession(
  did: string,
  getClient: () => Promise<Pick<NodeOAuthClient, 'restore'>> = oauthClient,
  oauthScope: object = DEFAULT_OAUTH_SCOPE,
): Promise<VerifiedOAuthSessionOutcome> {
  return memoizeRequest(oauthScope, did, 'oauth:restore', () =>
    perfSpan('session.oauth.restore', async () => {
      perfCounter('session.oauth.restore');
      const client = await getClient();
      let session: Awaited<ReturnType<typeof client.restore>>;
      try {
        session = await client.restore(did as Did);
      } catch (error) {
        if (isExpectedSessionError(error)) return { status: 'expected-error', restored: null };
        throw error;
      }
      if (!(await sessionHasCurrentScope(session))) {
        return { status: 'scope-miss', restored: null };
      }
      // lex-client builds its agent around the OAuth session; requests use
      // session.fetchHandler (the hardened OAuth fetch in production).
      return { status: 'ok', restored: { session, lexClient: new Client(session as never) } };
    }),
  );
}

export function invalidateVerifiedOAuthSession(
  did: string,
  oauthScope: object = DEFAULT_OAUTH_SCOPE,
): void {
  invalidateRequest(
    ({ scope, viewer, key }) =>
      scope === oauthScope && viewer === did && key === 'oauth:restore',
  );
}

// D39 direct-message addressing. The pair key is the same under either
// author's authority so both sides compute both outbox URIs without an index.
export function pairDirectKey(a: string, b: string): string {
  const first = a <= b ? a : b;
  const second = a <= b ? b : a;
  const hex = createHash('sha256')
    .update(first)
    .update('\0')
    .update(second)
    .update('\0space.chatmo.direct')
    .digest('hex');
  return `dm-${hex.slice(0, 32)}`;
}

export function directSpaceUriFor(authorDid: string, peerDid: string): string {
  return `at:space/${authorDid}/${directSpace.spaceType}/${pairDirectKey(authorDid, peerDid)}`;
}

export function directMessageUriFor(
  authorDid: string,
  peerDid: string,
  rkey: string,
): string {
  return `${directSpaceUriFor(authorDid, peerDid)}/${authorDid}/${message.$type}/${rkey}`;
}

// Threads merge each author's outbox ascending by `(createdAt, uri)`.
export function compareDirectMessages(
  a: Pick<DirectMessageItem, 'createdAt' | 'uri'>,
  b: Pick<DirectMessageItem, 'createdAt' | 'uri'>,
): number {
  const ta = timeValue(a.createdAt);
  const tb = timeValue(b.createdAt);
  if (ta !== tb) {
    if (ta === -Infinity) return -1;
    if (tb === -Infinity) return 1;
    return ta - tb;
  }
  return a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0;
}

export function mergeDirectMessages<T extends Pick<DirectMessageItem, 'createdAt' | 'uri'>>(
  ...groups: readonly (readonly T[])[]
): T[] {
  const merged: T[] = [];
  for (const group of groups) merged.push(...group);
  return merged.sort(compareDirectMessages);
}

// Inbox rows are newest last-message first; tie-break descending by message
// URI for a deterministic order.
export function compareDirectThreads(
  a: Pick<DirectThreadItem, 'lastMessage'>,
  b: Pick<DirectThreadItem, 'lastMessage'>,
): number {
  return compareDirectMessages(b.lastMessage, a.lastMessage);
}

export function sortDirectThreads<T extends Pick<DirectThreadItem, 'lastMessage'>>(
  threads: readonly T[],
): T[] {
  return threads.slice().sort(compareDirectThreads);
}

// Only `SpaceNotFound` (absent or denied by membership) means an outbox does
// not exist; every other failure is reported to the caller.
export function isDirectSpaceNotFoundError(error: unknown): boolean {
  return classifySpaceAccessError(error).code === 'SpaceNotFound';
}

export function isSpaceAlreadyExistsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { error?: unknown; name?: unknown };
  return candidate.error === 'SpaceAlreadyExists' || candidate.name === 'SpaceAlreadyExists';
}

// Issue #126: the legacy community-space lookup must only ever open a space
// whose authority is the viewer (`at:space/<did>/<spaceType>/<skey>`). Never
// fall back to another authority's space of the same type.
export function selectOwnCommunitySpace(
  spaces: readonly { space: string }[],
  did: string,
  spaceType: string,
): SpaceRefString | null {
  const ownPrefix = `at:space/${did}/${spaceType}/`;
  const match = spaces.find((s) => s.space.startsWith(ownPrefix));
  return (match?.space as SpaceRefString | undefined) ?? null;
}

// Short-TTL, bounded probe cache for the inbox (positive and negative) because
// a peer-outbox probe costs a delegation token, credential exchange and list.
export const DIRECT_PROBE_TTL_MS = 15_000;
export const DIRECT_PROBE_CACHE_MAX = 512;
export const SPACE_READ_CONCURRENCY = 4;
export const MAX_STORY_COMMENT_REPOS = 64;
export const MAX_STORY_COMMENTS_PER_REPO = 50;
export const MAX_STORY_COMMENTS = 200;

interface SpaceCredentialCacheEntry {
  credential?: SpaceCredential;
  pending?: Promise<SpaceCredential>;
}

// D18 process-level space credential cache keyed by viewer DID + space URI.
// SpaceClient.openSpace otherwise builds a fresh provider (and its own cache)
// per reader, causing N delegation-token + authorizeSpaceSync exchanges when a
// request opens N mutuals' personal spaces.
const spaceCredentialCache = new Map<string, SpaceCredentialCacheEntry>();

export interface SpaceServiceDeps {
  getOAuthClient?: () => Promise<Pick<NodeOAuthClient, 'restore'>>;
  devPlcUrl?: string;
  didResolver?: AtprotoDidResolver;
  publicProfiles?: PublicProfileService;
  rendezvousStore?: RendezvousStore;
  friendLocalState?: FriendLocalStateStore;
  legacyFriends?: LegacyFriendsStore;
  // Clock injection for protocol tests of invite expiry and unfriend grace.
  now?: () => number;
  // Slice 4 viewer-partitioned read caches; 0 keeps Slice 3 behavior only.
  readCacheTtlMs?: number;
  // Test seam: open the legacy shared community space for a non-mutual blob.
  openLegacyBlobSpace?: (
    lexClient: Client,
    viewerDid: string,
  ) => Pick<SpaceClient<typeof communitySpace>, 'getBlob'> | null;
  // Test seam: legacy shared-space fixtures open one space owned by another
  // account for every member (never set in production; production opens only
  // selectOwnCommunitySpace).
  openLegacyCommunitySpace?: (
    lexClient: Client,
    viewerDid: string,
  ) => SpaceRefString | null;
  // Test seam: open the personal space that holds the requested blob.
  openPersonalBlobSpace?: (
    lexClient: Client,
    ownerDid: string,
  ) => Pick<SpaceClient<typeof communitySpace>, 'getBlob'>;
  // Test seam: replace roster-based mutual verification (blob unit tests).
  mutualVerifier?: (
    viewerDid: string,
    otherDid: string,
    restored: { lexClient: Client } | null,
  ) => Promise<MutualEvaluation>;
}

function parsePostUri(uri: string): { repo: Did; rkey: string } {
  const match = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)$/.exec(uri);
  if (!match) throw new Error(`invalid post URI: ${uri}`);
  const [, repo, collection, rkey] = match;
  if (collection !== post.$type) throw new Error(`reply target is not a post: ${uri}`);
  return { repo: repo as Did, rkey: rkey as string };
}

function toBlobRefView(blob: BlobRef): BlobRefView {
  return {
    cid: getBlobCidString(blob),
    mimeType: getBlobMime(blob),
    size: getBlobSize(blob) ?? 0,
  };
}

// Missing/forbidden blobs surface as XRPC response errors (e.g. BlobNotFound,
// RepoNotFound, Forbidden, or a 401/403/404 status). Everything else, such as
// a CID verification failure, is an upstream fault and is not hidden.
function isRecordAlreadyExistsError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as { error?: unknown }).error === 'RecordAlreadyExists'
  );
}

function isRecordNotFoundError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as { error?: unknown }).error === 'RecordNotFound'
  );
}

function isBlobUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { status?: unknown; error?: unknown };
  if (candidate.status === 404 || candidate.status === 403 || candidate.status === 401) return true;
  const code = typeof candidate.error === 'string' ? candidate.error : '';
  return [
    'NotFound',
    'BlobNotFound',
    'RepoNotFound',
    'SpaceNotFound',
    'Forbidden',
    'AuthenticationRequired',
    'PermissionDenied',
    'AccessDenied',
  ].includes(code);
}

// Structured, non-secret description of a blob error for server logs: no
// message text (which may include upstream details or tokens) is included.
function blobErrorTag(error: unknown): string {
  if (!error || typeof error !== 'object') return 'unknown';
  const candidate = error as { name?: unknown; status?: unknown; error?: unknown; code?: unknown };
  const token = (value: unknown): string | null =>
    typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(value) ? value : null;
  const parts: string[] = [];
  const name = token(candidate.name);
  if (name) parts.push(name);
  if (typeof candidate.status === 'number') parts.push(`status=${candidate.status}`);
  const code = token(candidate.error);
  if (code) parts.push(`error=${code}`);
  const systemCode = token(candidate.code);
  if (systemCode) parts.push(`code=${systemCode}`);
  return parts.length > 0 ? parts.join(' ') : 'unknown';
}

export function createSpaceService(
  deps: SpaceServiceDeps = {},
): SpaceView & DirectMessageSpaceView & {
  clearViewerCaches(did: string): void;
  clearInviteViewCaches(did: string): void;
} {
  const serviceScope = {};
  const oauthScope = deps.getOAuthClient ? serviceScope : DEFAULT_OAUTH_SCOPE;
  const getOAuthClient = deps.getOAuthClient ?? oauthClient;
  let rendezvousStore = deps.rendezvousStore;
  const getRendezvous = (): RendezvousStore => (rendezvousStore ??= getRendezvousStore());
  let friendLocalState = deps.friendLocalState;
  const getFriendState = (): FriendLocalStateStore =>
    (friendLocalState ??= getFriendLocalStateStore());
  let legacyFriendsStore = deps.legacyFriends;
  const getLegacyFriends = (): LegacyFriendsStore =>
    (legacyFriendsStore ??= getLegacyFriendsStore());
  const clock = deps.now ?? Date.now;
  let devDidResolver: AtprotoDidResolver | undefined;
  let hardenedDidResolver: AtprotoDidResolver | undefined;
  function devPlcFixtureUrl(): string | undefined {
    return deps.devPlcUrl ?? loadConfig().devPlcUrl;
  }
  function getDidResolver(): AtprotoDidResolver | undefined {
    if (deps.didResolver) return deps.didResolver;
    const devPlcUrl = devPlcFixtureUrl();
    if (!devPlcUrl) return undefined;
    devDidResolver ??= createDidResolver({ plcDirectoryUrl: devPlcUrl, allowHttp: true });
    return devDidResolver;
  }
  // Production DID resolution (PLC and did:web) uses the pinned,
  // private-IP-blocking fetch; the dev fixture keeps its loopback resolver.
  function getHardenedDidResolver(): AtprotoDidResolver {
    hardenedDidResolver ??= createDidResolver({
      fetch: asBindableFetch(safeFetch),
      allowHttp: false,
    });
    return hardenedDidResolver;
  }
  function spaceDidResolver(): AtprotoDidResolver {
    return getDidResolver() ?? getHardenedDidResolver();
  }
  // Space clients resolve member/space-authority DIDs and send credential and
  // cross-repo XRPC requests to hosts named by those DID documents. Production
  // and plain dev use the hardened resolver plus safeOAuthFetch (POST support,
  // bounded redirects); the explicit dev PLC fixture needs its loopback HTTP
  // resolver and the SDK default global fetch.
  function spaceClientTransport(): {
    didResolver: AtprotoDidResolver;
    fetch?: typeof globalThis.fetch;
  } {
    const devPlcUrl = devPlcFixtureUrl();
    return {
      didResolver: spaceDidResolver(),
      ...(devPlcUrl ? {} : { fetch: safeOAuthFetch as unknown as typeof globalThis.fetch }),
    };
  }

  // Public handle + Bluesky profile lookup (issue #76). Bounded TTL cache in
  // public-profiles.ts; derived from the DID document + public PDS record, no
  // OAuth scopes or space access. Failures degrade to the space profile/short
  // DID and never fail a page render.
  let publicProfiles: PublicProfileService | undefined;
  function getPublicProfiles(): PublicProfileService {
    if (deps.publicProfiles) return deps.publicProfiles;
    if (publicProfiles) return publicProfiles;
    const devPlcUrl = devPlcFixtureUrl();
    publicProfiles = createPublicProfileService({
      resolveDid: (subjectDid, options) =>
        spaceDidResolver().resolve(subjectDid as never, options),
      allowHttp: Boolean(devPlcUrl),
    });
    return publicProfiles;
  }

  const avatarResultCache = new BoundedTtlCache<AvatarResult>(32, () => clock());
  // Bumped on every profile save so an edited or removed avatar shows at once
  // instead of waiting for the short avatar cache TTL.
  let avatarCacheEpoch = 0;
  const mutualVerificationCache = new BoundedTtlCache<MutualEvaluation>(512, () => clock());
  const profileCopySynced = new BoundedTtlCache<boolean>(512, () => clock());
  const repairOwnHalfCooldown = new BoundedTtlCache<boolean>(512, () => clock());
  const ownHalfCleanupProbeCooldown = new BoundedTtlCache<boolean>(512, () => clock());
  const directMembershipVerified = new BoundedTtlCache<boolean>(512, () => clock());
  // D39 inbox peer-outbox probe results (positive and negative), keyed by
  // viewer + peer. Failures (other than SpaceNotFound) are never cached.
  const directProbeCache = new BoundedTtlCache<DirectMessageItem[]>(
    DIRECT_PROBE_CACHE_MAX,
    () => clock(),
  );

  const readCachesEnabled = deps.readCacheTtlMs !== 0;
  async function useProcessReadCaches(): Promise<boolean> {
    return readCachesEnabled;
  }
  const readCacheTtl = (defaultTtlMs: number): number =>
    readCachesEnabled ? (deps.readCacheTtlMs ?? defaultTtlMs) : 0;
  const viewerEpochs = new Map<string, number>();
  let nextViewerEpoch = 0;
  let feedEpoch = 0;
  let commentsEpoch = 0;
  const subjectEpochs = new Map<string, number>();
  let nextSubjectEpoch = 0;
  function subjectEpochOf(did: string): number {
    const existing = subjectEpochs.get(did);
    if (existing !== undefined) {
      subjectEpochs.delete(did);
      subjectEpochs.set(did, existing);
      return existing;
    }
    if (subjectEpochs.size >= 1024) {
      const oldest = subjectEpochs.keys().next().value;
      if (oldest !== undefined) subjectEpochs.delete(oldest);
    }
    const epoch = ++nextSubjectEpoch;
    subjectEpochs.set(did, epoch);
    return epoch;
  }
  function bumpSubjectEpoch(did: string): void {
    subjectEpochs.delete(did);
    subjectEpochs.set(did, ++nextSubjectEpoch);
    while (subjectEpochs.size > 1024) {
      const oldest = subjectEpochs.keys().next().value;
      if (oldest === undefined) break;
      subjectEpochs.delete(oldest);
    }
  }
  function rememberViewerEpoch(did: string): number {
    const existing = viewerEpochs.get(did);
    if (existing !== undefined) {
      viewerEpochs.delete(did);
      viewerEpochs.set(did, existing);
      return existing;
    }
    if (viewerEpochs.size >= 1024) {
      const oldest = viewerEpochs.keys().next().value;
      if (oldest !== undefined) viewerEpochs.delete(oldest);
    }
    const epoch = ++nextViewerEpoch;
    viewerEpochs.set(did, epoch);
    return epoch;
  }
  function epochOf(did: string): number {
    return rememberViewerEpoch(did);
  }
  function bumpViewerEpoch(did: string): number {
    const epoch = ++nextViewerEpoch;
    viewerEpochs.delete(did);
    if (viewerEpochs.size >= 1024) {
      const oldest = viewerEpochs.keys().next().value;
      if (oldest !== undefined) viewerEpochs.delete(oldest);
    }
    viewerEpochs.set(did, epoch);
    return epoch;
  }

  type ProfileCacheValue = {
    record?: ProfileItem | null;
    member?: PublicProfile | null;
  };
  const ownHalfCache = new BoundedTtlCache<OwnHalfEvidence>(256, () => clock());
  const ownDirectSpaceUrisCache = new BoundedTtlCache<string[]>(256, () => clock());
  const ownProfileCache = new BoundedTtlCache<ProfileCacheValue>(256, () => clock());
  const ownHomeCache = new BoundedTtlCache<HomeItem | null>(256, () => clock());
  const storyFeedCache = new BoundedTtlCache<StoryFeedResult>(128, () => clock());
  const storyCommentsCache = new BoundedTtlCache<ListResult<StoryCommentItem>>(128, () => clock());
  const directThreadsCache = new BoundedTtlCache<ListResult<DirectThreadItem>>(128, () => clock());
  const directThreadCache = new BoundedTtlCache<ListResult<DirectMessageItem>>(256, () => clock());
  const friendsStateCache = new BoundedTtlCache<FriendsState>(128, () => clock());
  const peerProfileCache = new BoundedTtlCache<ProfileCacheValue>(256, () => clock());
  const peerHomeCache = new BoundedTtlCache<HomeItem | null>(256, () => clock());
  const peerProfileKeySubjects = new Map<string, string>();
  const peerHomeKeySubjects = new Map<string, string>();
  const directThreadKeys = new Map<string, string>();
  const ownHalfKeys = new Map<string, string>();

  function rememberKey(index: Map<string, string>, key: string, owner: string, limit: number): void {
    index.delete(key);
    index.set(key, owner);
    while (index.size > limit) {
      const oldest = index.keys().next().value;
      if (oldest === undefined) break;
      index.delete(oldest);
    }
  }
  function deleteKeysFor(index: Map<string, string>, owner: string, remove: (key: string) => void): void {
    for (const [key, value] of [...index]) {
      if (value !== owner) continue;
      remove(key);
      index.delete(key);
    }
  }
  function invalidateSubjectCaches(subjectDid: string, bumpFeed = false): void {
    bumpSubjectEpoch(subjectDid);
    deleteKeysFor(peerProfileKeySubjects, subjectDid, (key) => peerProfileCache.delete(key));
    deleteKeysFor(peerHomeKeySubjects, subjectDid, (key) => peerHomeCache.delete(key));
    if (bumpFeed) feedEpoch += 1;
  }
  function invalidateViewerReadCaches(did: string): void {
    const epoch = epochOf(did);
    ownDirectSpaceUrisCache.delete(`${did}\0${epoch}`);
    ownProfileCache.delete(`${did}\0${epoch}`);
    ownHomeCache.delete(`${did}\0${epoch}`);
    storyFeedCache.delete(`${did}\0${epoch}\0${feedEpoch}`);
    directThreadsCache.delete(`${did}\0${epoch}`);
    friendsStateCache.delete(`${did}\0${epoch}`);
    deleteKeysFor(ownHalfKeys, did, (key) => ownHalfCache.delete(key));
    bumpViewerEpoch(did);
  }
  function invalidateDirectThreadPair(a: string, b: string): void {
    directProbeCache.delete(`${a}\0${b}`);
    directProbeCache.delete(`${b}\0${a}`);
    deleteKeysFor(directThreadKeys, `${a}\0${b}`, (key) => directThreadCache.delete(key));
    deleteKeysFor(directThreadKeys, `${b}\0${a}`, (key) => directThreadCache.delete(key));
    invalidateViewerReadCaches(a);
    invalidateViewerReadCaches(b);
  }

  async function openCommunitySpace(did: string) {
    const restored = await restoreSessionFor(did);
    if (!restored) return null;
    const { lexClient } = restored;
    const target = deps.openLegacyCommunitySpace
      ? deps.openLegacyCommunitySpace(lexClient, did)
      : selectOwnCommunitySpace(
          (await lexClient.call(listSpaces, { spaceType: communitySpace.spaceType })).spaces,
          did,
          communitySpace.spaceType,
        );
    if (!target) return null;
    const space = SpaceClient.openSpace(communitySpace, target, {
      agent: lexClient.agent,
      ...spaceClientTransport(),
      credentialProvider: credentialProviderFor(lexClient.agent),
    });
    return { space, lexClient };
  }

  async function collectWriters(space: SpaceClient<typeof communitySpace>): Promise<Did[]> {
    const writers: Did[] = [];
    for await (const w of space.writers()) {
      if (w.$type === 'com.atproto.space.defs#repoWrite') writers.push(w.repo);
    }
    return writers;
  }

  interface RosterReadResult {
    roster: SpaceMember[];
    failed: boolean;
  }

  // The roster is the space authority's space.chatmo.member records in the
  // space. Role comes from the record; the roster itself is the accepted
  // membership intent (D18), so write is true for every roster entry. A
  // legitimately empty roster is not an error; a failed roster read is
  // reported separately so writes can fail closed.
  async function readRoster(
    space: SpaceClient<typeof communitySpace>,
  ): Promise<RosterReadResult> {
    const records: RosterRecord[] = [];
    try {
      for await (const r of space.listAll(member.$type, { repo: space.ref.spaceDid })) {
        if (!r.valid) continue;
        const decoded = decodeMemberRecord(r.value);
        if (decoded) records.push(decoded);
      }
    } catch (error) {
      console.warn('chatmo: could not read community roster:', error);
      return { roster: [], failed: true };
    }
    return { roster: buildMemberRoster(records), failed: false };
  }

  // Write allowlist: the DID must appear in the community roster as a writer.
  // While the roster is legitimately empty, the space authority (whoever
  // created the space) may write so the space can be bootstrapped; everyone
  // else is refused. A failed roster read refuses every write.
  async function assertWriteAllowed(
    space: SpaceClient<typeof communitySpace>,
    did: string,
  ): Promise<void> {
    const { roster, failed } = await readRoster(space);
    if (failed) throw new Error('community roster unavailable');
    assertAllowlisted(roster, did, space.ref.spaceDid);
  }


  async function collectPosts(
    space: SpaceClient<typeof communitySpace>,
    writers: readonly Did[],
    errors: ListError[],
  ): Promise<FeedItem[]> {
    const items: FeedItem[] = [];
    await collectPerRepo(
      writers,
      (repo) => space.listAll(post.$type, { repo }),
      (r, repo) => {
        if (!r.valid) return;
        try {
          const payload = decodePostPayload(r.value.payload);
          items.push({
            kind: 'post',
            repo,
            rkey: r.rkey,
            text: payload.text,
            createdAt: r.value.createdAt,
            cid: r.cid,
          });
        } catch {
          /* skip records whose payload does not decode */
        }
      },
      errors,
      { concurrency: SPACE_READ_CONCURRENCY },
    );
    return items;
  }

  async function collectMedia(
    space: SpaceClient<typeof communitySpace>,
    writers: readonly Did[],
    errors: ListError[],
  ): Promise<MediaItem[]> {
    const items: MediaItem[] = [];
    await collectPerRepo(
      writers,
      (repo) => space.listAll(media.$type, { repo }),
      (r, repo) => {
        if (!r.valid) return;
        try {
          const decoded = decodeMediaPayload(r.value.payload, r.value.blobs.length);
          items.push({
            kind: 'media',
            repo,
            rkey: r.rkey,
            blobs: r.value.blobs.map(toBlobRefView),
            ...(decoded.caption !== undefined ? { caption: decoded.caption } : {}),
            ...(decoded.alt !== undefined ? { alt: decoded.alt } : {}),
            createdAt: r.value.createdAt,
            cid: r.cid,
          });
        } catch {
          /* skip records whose payload does not decode */
        }
      },
      errors,
      { concurrency: SPACE_READ_CONCURRENCY },
    );
    return items;
  }

  // While collecting stories, also gather expired records in the viewer's own
  // repo as cleanup candidates. Only valid records are considered; the
  // expiresAt check runs before payload decoding so a malformed caption payload
  // does not leave an expired own record behind forever.
  function toErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message) return error.message;
    return String(error);
  }

  function validateCursor(opts: ListOptions): void {
    if (opts.cursor !== undefined) decodeCursor(opts.cursor);
  }

  async function openForList(did: string) {
    try {
      return { opened: await openCommunitySpace(did), errors: [] as ListError[] };
    } catch (error) {
      return { opened: null, errors: [{ message: toErrorMessage(error) }] as ListError[] };
    }
  }

  async function writersForList(space: SpaceClient<typeof communitySpace>) {
    try {
      return { writers: await collectWriters(space), errors: [] as ListError[] };
    } catch (error) {
      return { writers: [] as Did[], errors: [{ message: toErrorMessage(error) }] as ListError[] };
    }
  }

  interface StoryCleanupCandidates {
    viewerDid: string;
    now: string;
    entries: ExpirableStoryEntry[];
  }

  async function collectStories(
    space: SpaceClient<typeof communitySpace>,
    writers: readonly Did[],
    errors: ListError[],
    cleanup: StoryCleanupCandidates,
  ): Promise<StoryItem[]> {
    const items: StoryItem[] = [];
    await collectPerRepo(
      writers,
      (repo) => space.listAll(story.$type, { repo }),
      (r, repo) => {
        if (!r.valid) return;
        if (repo === cleanup.viewerDid && isExpiredStory(r.value.expiresAt, cleanup.now)) {
          cleanup.entries.push({ repo, rkey: r.rkey, expiresAt: r.value.expiresAt });
        }
        try {
          const payload = decodeStoryPayload(r.value.payload);
          items.push({
            repo,
            rkey: r.rkey,
            ...(payload.text !== undefined ? { text: payload.text } : {}),
            image: toBlobRefView(r.value.image),
            expiresAt: r.value.expiresAt,
            createdAt: r.value.createdAt,
          });
        } catch {
          /* skip records whose payload does not decode */
        }
      },
      errors,
      { concurrency: SPACE_READ_CONCURRENCY },
    );
    return items;
  }

  // Join author profiles once per list call using the same per-repo profile
  // reading as listProfiles, enriched with public handles + Bluesky profiles.
  async function loadProfileMap(
    space: SpaceClient<typeof communitySpace>,
    writers: readonly Did[],
    errors: ListError[] = [],
  ): Promise<Map<string, PublicProfile>> {
    const spaceProfiles = new Map<string, PublicProfile>();
    const profileReads = await mapBounded(writers, SPACE_READ_CONCURRENCY, async (repo) => {
      const readErrors: ListError[] = [];
      const item = await readProfile(space, repo, readErrors);
      return { item, errors: readErrors };
    });
    for (const [index, result] of profileReads.entries()) {
      errors.push(...result.errors);
      if (result.item) {
        const repo = writers[index] as Did;
        spaceProfiles.set(repo, profileToPublicProfile(result.item));
      }
    }
    const identities = await getPublicProfiles()
      .lookupMany(writers)
      .catch(() => new Map());
    const profiles = new Map<string, PublicProfile>();
    for (const repo of writers) {
      const merged = mergePublicProfile(spaceProfiles.get(repo), identities.get(repo));
      if (merged) profiles.set(repo, merged);
    }
    return profiles;
  }

  async function listFeed(
    did: string,
    opts: ListOptions = {},
  ): Promise<ListResult<TimelineEntry>> {
    validateCursor(opts);
    const { opened, errors: openErrors } = await openForList(did);
    if (openErrors.length > 0) return { items: [], errors: openErrors };
    if (!opened) return { items: [], errors: [] };
    const { space } = opened;
    const { writers, errors: writerErrors } = await writersForList(space);
    if (writerErrors.length > 0) return { items: [], errors: writerErrors };
    const postErrors: ListError[] = [];
    const mediaErrors: ListError[] = [];
    const profileErrors: ListError[] = [];
    const [posts, mediaItems, authors] = await Promise.all([
      collectPosts(space, writers, postErrors),
      collectMedia(space, writers, mediaErrors),
      loadProfileMap(space, writers, profileErrors),
    ]);
    const errors = [...postErrors, ...mediaErrors, ...profileErrors];
    const timeline = mergeTimeline<TimelineEntry>(
      posts.map((item) => withAuthor(item, authors)),
      mediaItems.map((item) => withAuthor(item, authors)),
    );
    return toListResult(timeline, opts, errors);
  }

  async function createPost(did: string, text: string) {
    const payload = encodePostPayload({ text });
    const opened = await openCommunitySpace(did);
    if (!opened) throw new Error('no community space');
    const { space } = opened;
    await assertWriteAllowed(space, did);
    await space.authorize();
    return space.create(post.build({
      payload,
      createdAt: new Date().toISOString() as never,
    }));
  }

  async function createReply(did: string, text: string, target: ReplyTarget) {
    const payload = encodePostPayload({ text });
    const targetUri = typeof target === 'string' ? target : target.uri;
    const { repo, rkey } = parsePostUri(targetUri);
    const opened = await openCommunitySpace(did);
    if (!opened) throw new Error('no community space');
    const { space } = opened;
    await assertWriteAllowed(space, did);
    await space.authorize();
    let targetRecord;
    try {
      targetRecord = await space.get(post.$type, { repo, rkey });
    } catch {
      throw new Error(`reply target not found: ${targetUri}`);
    }
    const parent: StrongRef = { uri: targetRecord.uri, cid: targetRecord.cid };
    const targetReply = targetRecord.value.reply
      ? {
          root: {
            uri: targetRecord.value.reply.root.uri,
            cid: targetRecord.value.reply.root.cid,
          },
          parent: {
            uri: targetRecord.value.reply.parent.uri,
            cid: targetRecord.value.reply.parent.cid,
          },
        }
      : undefined;
    const reply = buildReplyRef(parent, targetReply);
    return space.create(post.build({
      payload,
      createdAt: new Date().toISOString() as never,
      reply: reply as never,
    }));
  }

  async function listReplies(did: string, rootUri: string): Promise<ReplyItem[]> {
    const { opened } = await openForList(did);
    if (!opened) return [];
    const { space } = opened;
    const { writers } = await writersForList(space);
    const items: ReplyItem[] = [];
    for (const repo of writers) {
      try {
        for await (const r of space.listAll(post.$type, { repo })) {
          if (!r.valid) continue;
          const reply = r.value.reply;
          if (!reply || reply.root.uri !== rootUri) continue;
          try {
            const payload = decodePostPayload(r.value.payload);
            items.push({
              kind: 'post',
              repo,
              rkey: r.rkey,
              text: payload.text,
              createdAt: r.value.createdAt,
              cid: r.cid,
              reply: {
                root: { uri: reply.root.uri, cid: reply.root.cid },
                parent: { uri: reply.parent.uri, cid: reply.parent.cid },
              },
            });
          } catch {
            /* skip records whose payload does not decode */
          }
        }
      } catch { /* ignore */ }
    }
    items.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.rkey.localeCompare(b.rkey));
    return items;
  }

  async function createStory(did: string, image: Uint8Array, mime: string, caption?: string) {
    const payload = validateStoryUpload(image, mime, caption);
    const opened = await openCommunitySpace(did);
    if (!opened) throw new Error('no community space');
    const { space, lexClient } = opened;
    await assertWriteAllowed(space, did);
    await space.authorize();
    const blob = await lexClient.uploadBlob(image, { encoding: mime as `${string}/${string}` });
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    return space.create(story.build({
      image: blob.body.blob,
      createdAt: now.toISOString() as never,
      expiresAt: expires.toISOString() as never,
      payload,
    }));
  }

  async function listStories(
    did: string,
    opts: ListOptions = {},
  ): Promise<ListResult<StoryItem>> {
    validateCursor(opts);
    const { opened, errors: openErrors } = await openForList(did);
    if (openErrors.length > 0) return { items: [], errors: openErrors };
    if (!opened) return { items: [], errors: [] };
    const { space } = opened;
    const { writers, errors: writerErrors } = await writersForList(space);
    if (writerErrors.length > 0) return { items: [], errors: writerErrors };
    const errors: ListError[] = [];
    const now = new Date().toISOString();
    const cleanup: StoryCleanupCandidates = { viewerDid: did, now, entries: [] };
    const stories = await collectStories(space, writers, errors, cleanup);
    if (cleanup.entries.length > 0) {
      // Deletes run through the author's own session; failures are warned about
      // and never turned into list errors or abort the listing.
      await deleteExpiredStories({
        entries: cleanup.entries,
        viewerDid: did,
        now,
        concurrency: SPACE_READ_CONCURRENCY,
        deleteRecord: ({ rkey }) => space.delete(story.$type, { rkey }),
        warn: (message) => console.warn(message),
      });
    }
    const authors = await loadProfileMap(space, writers, errors);
    const active = filterActiveStories(stories, now).map((item) => withAuthor(item, authors));
    return toListResult(active, opts, errors);
  }

  async function createMedia(
    did: string,
    uploads: MediaUpload[],
    caption?: string,
    alt?: string[],
  ) {
    validateMediaUploads(uploads);
    const payload = encodeMediaPayload({ caption, alt }, uploads.length);
    const opened = await openCommunitySpace(did);
    if (!opened) throw new Error('no community space');
    const { space, lexClient } = opened;
    await assertWriteAllowed(space, did);
    await space.authorize();
    const blobs = [];
    for (const upload of uploads) {
      const blob = await lexClient.uploadBlob(upload.data, {
        encoding: upload.mime as `${string}/${string}`,
      });
      blobs.push(blob.body.blob);
    }
    return space.create(media.build({
      blobs,
      createdAt: new Date().toISOString() as never,
      payload,
    }));
  }

  async function listMedia(
    did: string,
    opts: ListOptions = {},
  ): Promise<ListResult<MediaItem>> {
    validateCursor(opts);
    const { opened, errors: openErrors } = await openForList(did);
    if (openErrors.length > 0) return { items: [], errors: openErrors };
    if (!opened) return { items: [], errors: [] };
    const { space } = opened;
    const { writers, errors: writerErrors } = await writersForList(space);
    if (writerErrors.length > 0) return { items: [], errors: writerErrors };
    const errors: ListError[] = [];
    const mediaItems = await collectMedia(space, writers, errors);
    const authors = await loadProfileMap(space, writers, errors);
    const items = mediaItems.map((item) => withAuthor(item, authors));
    return toListResult(items, opts, errors);
  }

  // D42: avatar intent mirrors the home blob intent — `undefined` keeps the
  // current record's avatar blob ref, `null` removes it, an upload replaces
  // it. Kept avatars are carried by ref (no re-upload).
  async function readOwnProfileAvatar(
    space: SpaceClient<typeof communitySpace>,
    ownerDid: string,
  ): Promise<BlobRef | undefined> {
    for await (const r of space.listAll(profile.$type, { repo: ownerDid as Did })) {
      if (r.valid && r.rkey === 'self') return r.value.avatar;
    }
    return undefined;
  }

  async function putProfile(
    did: string,
    displayName: string,
    bio?: string,
    avatar?: ProfileAvatar | null,
  ) {
    if (avatar) validateAvatarUpload(avatar);
    const payload = encodeProfilePayload({ displayName, bio });
    const opened = await openCommunitySpace(did);
    if (!opened) throw new Error('no community space');
    const { space, lexClient } = opened;
    await assertWriteAllowed(space, did);
    await space.authorize();
    let avatarBlob;
    if (avatar) {
      const blob = await lexClient.uploadBlob(avatar.data, {
        encoding: avatar.mime as `${string}/${string}`,
      });
      avatarBlob = blob.body.blob;
    } else if (avatar === undefined) {
      avatarBlob = await readOwnProfileAvatar(space, did);
    }
    const record = profile.build({
      updatedAt: new Date().toISOString() as never,
      payload,
      ...(avatarBlob ? { avatar: avatarBlob } : {}),
    });
    const result = await space.put(record, { rkey: 'self' });
    avatarCacheEpoch += 1;
    invalidateViewerReadCaches(did);
    invalidateSubjectCaches(did, true);
    // D42: a profile save refreshes the member's profile copy into verified
    // friends' spaces best-effort instead of waiting for the 24 h sync.
    await fanOutOwnProfileCopy(did, { lexClient });
    return result;
  }

  async function readProfile(
    space: SpaceClient<typeof communitySpace>,
    repo: Did,
    errors?: ListError[],
  ): Promise<ProfileItem | null> {
    perfCounter('space.profile.list');
    try {
      return await perfSpan('external.space.profile.list', async () => {
        for await (const r of space.listAll(profile.$type, { repo })) {
        if (!r.valid || r.rkey !== 'self') continue;
        try {
          const decoded = decodeProfilePayload(r.value.payload);
          return {
            did: repo,
            rkey: r.rkey,
            displayName: decoded.displayName,
            ...(decoded.bio !== undefined ? { bio: decoded.bio } : {}),
            ...(r.value.avatar !== undefined
              ? { avatar: toBlobRefView(r.value.avatar) }
              : {}),
            updatedAt: r.value.updatedAt,
          };
        } catch {
          /* skip records whose payload does not decode */
        }
      }
      return null;
      });
    } catch (error) {
      // A missing profile just yields no records; surface real read failures.
      if (errors) errors.push({ repo, message: toErrorMessage(error) });
    }
    return null;
  }

  async function getProfile(did: string, subject?: string): Promise<ProfileItem | null> {
    perfCounter('profile.record.read');
    const processReadCache = await useProcessReadCaches();
    const targetDid = subject ?? did;
    const own = targetDid === did;
    const cache = own ? ownProfileCache : peerProfileCache;
    const key = own
      ? `${did}\0${epochOf(did)}`
      : `${did}\0${epochOf(did)}\0${targetDid}`;
    const subjectEpoch = subjectEpochOf(targetDid);
    const cached = processReadCache ? cache.get(key) : undefined;
    if (cached?.record !== undefined) {
      if (!own) rememberKey(peerProfileKeySubjects, key, targetDid, 256);
      return cached.record;
    }
    const opened = await openCommunitySpace(did);
    const value = opened ? await readProfile(opened.space, targetDid as Did) : null;
    if (processReadCache && subjectEpoch === subjectEpochOf(targetDid)) {
      cache.set(key, { ...(cached ?? {}), record: value }, readCacheTtl(own ? 30_000 : 15_000));
      if (!own) rememberKey(peerProfileKeySubjects, key, targetDid, 256);
    }
    return value;
  }

  // D35/D42: resolved member identity for the profile hub and the top-bar
  // profile button. Same sources and merge order as the friends rows: the
  // public DID document supplies the handle; a set space.chatmo.profile wins
  // for displayName and avatar (D42 precedence) with the public Bluesky
  // profile as fallback, and the space profile supplies the bio. Failures
  // degrade to whatever resolved.
  async function getMemberProfile(
    did: string,
    subject?: string,
  ): Promise<PublicProfile | null> {
    perfCounter('profile.member.read');
    const processReadCache = await useProcessReadCaches();
    const targetDid = subject ?? did;
    const own = targetDid === did;
    const cache = own ? ownProfileCache : peerProfileCache;
    const key = own
      ? `${did}\0${epochOf(did)}`
      : `${did}\0${epochOf(did)}\0${targetDid}`;
    const subjectEpoch = subjectEpochOf(targetDid);
    const cached = processReadCache ? cache.get(key) : undefined;
    if (cached?.member !== undefined) {
      if (!own) rememberKey(peerProfileKeySubjects, key, targetDid, 256);
      return cached.member;
    }
    let spaceProfile: PublicProfile | undefined;
    // D42: when the viewer is the owner or a verified mutual, read the
    // subject's own space profile so a set displayName/bio/avatar blob ref
    // travels with the identity; a copy in the viewer's space (no avatar) and
    // the public Bluesky profile are fallbacks.
    try {
      const restored = await restoreSessionFor(did);
      if (restored) {
        let allowed = targetDid === did;
        if (!allowed) {
          try {
            allowed = (await verifyMutual(did, targetDid, restored)).mutual;
          } catch {
            allowed = false;
          }
        }
        if (allowed) {
          const ownSpace = spaceFromLexClient(restored.lexClient, targetDid);
          const item = await readProfile(ownSpace, targetDid as Did);
          if (item) spaceProfile = profileToPublicProfile(item);
        }
      }
    } catch {
      /* fall back to the viewer-space copy below */
    }
    if (!spaceProfile) {
      try {
        const opened = await openCommunitySpace(did);
        if (opened) {
          const item = await readProfile(opened.space, targetDid as Did);
          if (item) spaceProfile = profileToPublicProfile(item);
        }
      } catch {
        /* the public identity can still resolve without the space profile */
      }
    }
    const identities = await getPublicProfiles()
      .lookupMany([targetDid])
      .catch(() => new Map());
    const value = mergePublicProfile(spaceProfile, identities.get(targetDid)) ?? null;
    if (processReadCache && subjectEpoch === subjectEpochOf(targetDid)) {
      cache.set(key, { ...(cached ?? {}), member: value }, readCacheTtl(own ? 30_000 : 15_000));
      if (!own) rememberKey(peerProfileKeySubjects, key, targetDid, 256);
    }
    return value;
  }

  async function listProfiles(did: string): Promise<ProfileItem[]> {
    const { opened } = await openForList(did);
    if (!opened) return [];
    const { writers } = await writersForList(opened.space);
    const profileReads = await mapBounded(writers, SPACE_READ_CONCURRENCY, (repo) =>
      readProfile(opened.space, repo),
    );
    const profiles = profileReads.filter((item): item is ProfileItem => item !== null);
    profiles.sort((a, b) => a.did.localeCompare(b.did));
    return profiles;
  }

  // D42: `space.chatmo.home` lives in the owner's own personal space, so reads
  // only ever look at the owner's repo; a record in another repo is ignored.
  async function readHomeRecord(
    space: SpaceClient<typeof communitySpace>,
    ownerDid: Did,
  ) {
    perfCounter('home.record.list');
    return perfSpan('external.space.home.list', async () => {
      for await (const r of space.listAll(home.$type, { repo: ownerDid })) {
        if (r.valid && r.rkey === 'self') return r;
      }
      return null;
    });
  }

  async function readHome(
    space: SpaceClient<typeof communitySpace>,
    ownerDid: Did,
  ): Promise<HomeItem | null> {
    const record = await readHomeRecord(space, ownerDid);
    if (!record) return null;
    try {
      const payload = decodeHomePayload(record.value.payload);
      return {
        did: ownerDid,
        rkey: record.rkey,
        updatedAt: record.value.updatedAt,
        payload,
        ...(record.value.banner !== undefined
          ? { banner: toBlobRefView(record.value.banner) }
          : {}),
        ...(record.value.photos !== undefined && record.value.photos.length > 0
          ? { photos: record.value.photos.map((blob) => toBlobRefView(blob)) }
          : {}),
      };
    } catch {
      /* a home whose payload does not decode reads as absent */
      return null;
    }
  }

  // D42: owner or verified mutual only; non-mutual, missing, undecodable and
  // forbidden all answer null (no existence leak).
  async function getHome(viewerDid: string, subjectDid: string): Promise<HomeItem | null> {
    perfCounter('home.read');
    const processReadCache = await useProcessReadCaches();
    if (!/^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/.test(subjectDid)) return null;
    let restored: Awaited<ReturnType<typeof restoreSessionFor>>;
    try {
      restored = await restoreSessionFor(viewerDid);
    } catch {
      return null;
    }
    if (!restored) return null;
    const own = viewerDid === subjectDid;
    if (!own) {
      try {
        if (!(await verifyMutual(viewerDid, subjectDid, restored)).mutual) return null;
      } catch {
        return null;
      }
    }
    const cache = own ? ownHomeCache : peerHomeCache;
    const key = own
      ? `${viewerDid}\0${epochOf(viewerDid)}`
      : `${viewerDid}\0${epochOf(viewerDid)}\0${subjectDid}`;
    const subjectEpoch = subjectEpochOf(subjectDid);
    const cached = processReadCache ? cache.get(key) : undefined;
    if (cached !== undefined) {
      if (!own) rememberKey(peerHomeKeySubjects, key, subjectDid, 256);
      return cached;
    }
    const space = spaceFromLexClient(restored.lexClient, subjectDid);
    let value: HomeItem | null;
    try {
      value = await readHome(space, subjectDid as Did);
    } catch (error) {
      if (isMembershipNotReadyError(error) || isSpaceMissingError(error)) return null;
      throw error;
    }
    if (processReadCache && subjectEpoch === subjectEpochOf(subjectDid)) {
      cache.set(key, value, readCacheTtl(own ? 30_000 : 15_000));
      if (!own) rememberKey(peerHomeKeySubjects, key, subjectDid, 256);
    }
    return value;
  }

  async function putHome(did: string, input: HomeWriteInput): Promise<SpaceWriteOutput> {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new PayloadError('home payload input must be an object');
    }
    const payload = encodeHomePayload(input);
    validateHomeUploads(input);
    const decoded = decodeHomePayload(payload);
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    const opened = await ensureOwnSpaceWith(did, restored.lexClient);
    const { space } = opened;
    await space.authorize();
    const existing = await readHomeRecord(space, did as Did);
    const existingPhotos = existing?.value.photos ?? [];
    const photoPlan: ({ keep: BlobRef } | { upload: MediaUpload })[] = [];
    if (input.photos !== undefined) {
      input.photos.forEach((entry, index) => {
        if (isHomeKeepPhoto(entry)) {
          if (entry.keep >= existingPhotos.length) {
            throw new HomeUploadError(
              'invalid',
              `home photos[${index}].keep index ${entry.keep} is out of range`,
            );
          }
          photoPlan.push({ keep: existingPhotos[entry.keep] as BlobRef });
        } else {
          photoPlan.push({ upload: entry as MediaUpload });
        }
      });
    }
    const finalPhotoCount =
      input.photos === undefined ? existingPhotos.length : input.photos.length;
    if (decoded.photosAlt !== undefined && decoded.photosAlt.length !== finalPhotoCount) {
      throw new PayloadError(
        `payload.home.photosAlt must have one alt string per photo (expected ${finalPhotoCount}, got ${decoded.photosAlt.length})`,
      );
    }
    // Every upload was validated above, so a bad request cannot leave an
    // orphaned blob behind.
    let bannerRef: BlobRef | undefined = existing?.value.banner as BlobRef | undefined;
    if (input.banner === null) {
      bannerRef = undefined;
    } else if (input.banner !== undefined) {
      const blob = await restored.lexClient.uploadBlob(input.banner.data, {
        encoding: input.banner.mime as `${string}/${string}`,
      });
      bannerRef = blob.body.blob;
    }
    let photosRef: BlobRef[] | undefined = existing?.value.photos as BlobRef[] | undefined;
    if (input.photos !== undefined) {
      const resolved: BlobRef[] = [];
      for (const item of photoPlan) {
        if ('keep' in item) {
          resolved.push(item.keep);
        } else {
          const blob = await restored.lexClient.uploadBlob(item.upload.data, {
            encoding: item.upload.mime as `${string}/${string}`,
          });
          resolved.push(blob.body.blob);
        }
      }
      photosRef = resolved;
    }
    const record = home.build({
      updatedAt: new Date().toISOString() as never,
      payload,
      ...(bannerRef !== undefined ? { banner: bannerRef } : {}),
      ...(photosRef !== undefined && photosRef.length > 0 ? { photos: photosRef } : {}),
    });
    const result = await space.put(record, { rkey: 'self' });
    invalidateViewerReadCaches(did);
    invalidateSubjectCaches(did);
    return result;
  }

  // D42 `/home/<actor>`: a DID path segment is accepted as-is; a handle is
  // resolved through the same com.atproto.identity.resolveHandle call the
  // invite flow uses. Invalid or unresolvable values answer null (the page
  // renders 404 without leaking whether a DID exists).
  async function resolveActor(viewerDid: string, handleOrDid: string): Promise<string | null> {
    const input = String(handleOrDid ?? '')
      .trim()
      .replace(/^@/, '');
    if (/^did:[a-z]+:[a-zA-Z0-9._:%-]+$/i.test(input)) return input;
    if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/.test(input)) return null;
    try {
      const restored = await restoreSessionFor(viewerDid);
      if (!restored) return null;
      const result = (await restored.lexClient.call(resolveHandle, {
        handle: input as `${string}.${string}`,
      })) as { did?: string };
      return result.did ?? null;
    } catch {
      return null;
    }
  }

  async function deleteHome(did: string): Promise<void> {
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    const space = spaceFromLexClient(restored.lexClient, did);
    try {
      await space.delete(home.$type, { rkey: 'self' });
      invalidateViewerReadCaches(did);
      invalidateSubjectCaches(did);
    } catch (error) {
      if (isRecordNotFoundError(error) || isSpaceMissingError(error)) return;
      throw error;
    }
  }

  async function createCommunitySpace(did: string) {
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    const { uri } = await ensureOwnSpaceWith(did, restored.lexClient);
    return uri;
  }

  // The roster is read from the authority's space.chatmo.member records. If
  // there is no space or no roster to read, return an empty list.
  async function listMembers(did: string): Promise<SpaceMember[]> {
    const { opened } = await openForList(did);
    if (!opened) return [];
    const { roster } = await readRoster(opened.space);
    return roster;
  }

  // Legacy shared-space read for the retained legacy server modules/tests
  // (D21): the old shared-space model stored every member's records in the
  // viewer's community space. Kept separate from the personal-space read so it
  // can never mask a personal-space failure.
  async function readLegacySharedSpaceBlob(
    did: string,
    repo: string,
    cid: string,
    restoredInput?: { lexClient: Client } | null,
  ) {
    let space: Pick<SpaceClient<typeof communitySpace>, 'getBlob'>;
    if (deps.openLegacyBlobSpace) {
      const restored = restoredInput ?? (await restoreSessionFor(did));
      if (!restored) return null;
      const injected = deps.openLegacyBlobSpace(restored.lexClient, did);
      if (!injected) return null;
      space = injected;
    } else {
      const opened = await openCommunitySpace(did);
      if (!opened) return null;
      space = opened.space;
    }
    try {
      const response = await space.getBlob({ repo: repo as Did, cid });
      const body = response.body;
      if (!body) return null;
      return {
        data: body instanceof Uint8Array ? body : new Uint8Array(body),
        mimeType: response.encoding ?? 'application/octet-stream',
      };
    } catch (error) {
      if (isBlobUnavailableError(error)) return null;
      console.error(`chatmo: legacy shared-space blob read failed (${blobErrorTag(error)})`);
      throw error;
    }
  }

  // Avatar proxy source (issue #76, precedence flipped by D42): prefer the
  // member's space profile avatar when the viewer is allowed to read that space
  // (self or mutual), then fall back to their public Bluesky avatar (fetched by
  // the public profile service). Never bypasses membership for space blobs;
  // returns null on any failure so the avatar route answers 404 and the UI
  // shows the initial chip.
  async function getAvatar(viewerDid: string, subjectDid: string): Promise<AvatarResult | null> {
    if (!/^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/.test(subjectDid)) return null;
    const cacheKey = `${avatarCacheEpoch}\0${viewerDid}\0${subjectDid}`;
    const cached = avatarResultCache.get(cacheKey);
    if (cached) return { ...cached, data: cached.data };

    let result: AvatarResult | null = null;
    try {
      const restored = await restoreSessionFor(viewerDid);
      const allowed =
        restored !== null &&
        (subjectDid === viewerDid ||
          (await verifyMutual(viewerDid, subjectDid, restored)).mutual);
      if (restored && allowed) {
        const space = spaceFromLexClient(restored.lexClient, subjectDid);
        const p = await readProfile(space, subjectDid as Did);
        if (p?.avatar) {
          const response = await space.getBlob({
            repo: subjectDid as Did,
            cid: p.avatar.cid,
          });
          const body = response.body;
          const data = body
            ? body instanceof Uint8Array
              ? body
              : new Uint8Array(body)
            : null;
          const mimeType = data ? detectImageMimeType(data) : null;
          if (data && data.byteLength > 0 && data.byteLength <= MAX_AVATAR_BYTES && mimeType) {
            result = { data, mimeType, version: p.avatar.cid };
          }
        }
      }
    } catch {
      result = null;
    }

    if (!result) {
      try {
        const pub = await getPublicProfiles().getAvatar(subjectDid);
        if (pub) result = { data: pub.data, mimeType: pub.mimeType, version: pub.version };
      } catch {
        result = null;
      }
    }

    if (!result) return null;
    avatarResultCache.set(cacheKey, result, 5 * 60_000);
    return { ...result, data: result.data };
  }

  // D17 personal spaces: blobs in a story/comment/profile authored by `repo`
  // live in that account's own personal space. Open it directly as the
  // signed-in viewer (members can read blobs in spaces they belong to). Only
  // known missing/forbidden personal-space errors answer null; anything else is
  // logged (without secrets) and surfaced instead of being hidden by the
  // legacy shared-space fallback. The fallback remains only for non-mutual
  // reads of the retained legacy shared-space modules/tests (D21).
  const openBlobSpace = deps.openPersonalBlobSpace ?? spaceFromLexClient;
  async function getBlob(did: string, repo: string, cid: string) {
    const restored = await restoreSessionFor(did);
    if (!restored) return null;
    if (repo !== did && !(await verifyMutual(did, repo, restored)).mutual) {
      return readLegacySharedSpaceBlob(did, repo, cid, restored);
    }
    const personalSpace = openBlobSpace(restored.lexClient, repo);
    try {
      const response = await personalSpace.getBlob({ repo: repo as Did, cid });
      const body = response.body;
      if (!body) return null;
      return {
        data: body instanceof Uint8Array ? body : new Uint8Array(body),
        mimeType: response.encoding ?? 'application/octet-stream',
      };
    } catch (error) {
      if (isBlobUnavailableError(error)) return null;
      console.error(`chatmo: blob read failed (${blobErrorTag(error)})`);
      throw error;
    }
  }


  // ---------------------------------------------------------------------
  // D17/D18: personal story spaces, mutual invitations and story comments
  // ---------------------------------------------------------------------

  function personalSpaceUriFor(did: string): string {
    return `at:space/${did}/${communitySpace.spaceType}/self`;
  }

  async function restoreSessionFor(
    did: string,
  ): Promise<{ session: unknown; lexClient: Client } | null> {
    return (await restoreVerifiedOAuthSession(did, getOAuthClient, oauthScope)).restored;
  }

  function credentialProviderFor(agent: Client['agent']): SpaceCredentialProvider {
    const rawDid = (agent as { did?: unknown }).did;
    if (typeof rawDid !== 'string' || rawDid.length === 0) {
      throw new Error('viewer agent is missing a DID');
    }
    const viewerDid = rawDid;
    return async (space, options = {}) => {
      const key = `${viewerDid}\0${space.toString()}`;
      let entry = spaceCredentialCache.get(key);
      if (!entry) {
        if (spaceCredentialCache.size >= 256) {
          const oldest = spaceCredentialCache.keys().next().value;
          if (oldest !== undefined) spaceCredentialCache.delete(oldest);
        }
        entry = {};
        spaceCredentialCache.set(key, entry);
      }
      if (!options.renew && entry.credential && !entry.credential.needsRenewal) {
        perfCounter('credential.hit');
        return entry.credential;
      }
      if (entry.pending) {
        perfCounter('credential.pending.hit');
        return entry.pending;
      }
      const current = entry;
      const renew = Boolean(options.renew || current.credential?.needsRenewal);
      perfCounter(renew ? 'credential.renew' : 'credential.mint');
      const mint = buildSpaceCredentialProvider({
        ...spaceClientTransport(),
        delegationTokenProvider: delegationTokenProviderFor(agent),
      });
      const promise = perfSpan('external.space.credential', () => mint(space, { ...options, renew })).then(
        (credential) => {
          current.credential = credential;
          current.pending = undefined;
          return credential;
        },
        (error: unknown) => {
          current.pending = undefined;
          throw error;
        },
      );
      current.pending = promise;
      return promise;
    };
  }

  function spaceFromLexClient(
    lexClient: Client,
    ownerDid: string,
  ): SpaceClient<typeof communitySpace> {
    return SpaceClient.openSpace(
      communitySpace,
      personalSpaceUriFor(ownerDid) as SpaceRefString,
      {
        agent: lexClient.agent,
        ...spaceClientTransport(),
        credentialProvider: credentialProviderFor(lexClient.agent),
      },
    );
  }

  function invalidateOwnHalfRequestState(ownerDid: string, otherDid?: string): void {
    const ownerSpacePrefix = `roster:${personalSpaceUriFor(ownerDid)}:`;
    const ownHalfKey = `own-half:${personalSpaceUriFor(ownerDid)}`;
    invalidateRequest(({ scope, viewer, key }) => {
      if (scope !== serviceScope) return false;
      if (viewer === ownerDid && key === ownHalfKey) return true;
      if (key.startsWith(ownerSpacePrefix)) return true;
      if (otherDid === undefined) {
        return (viewer === ownerDid && key.startsWith('mutual:')) || key === `mutual:${ownerDid}`;
      }
      return (
        (viewer === ownerDid && key === `mutual:${otherDid}`) ||
        (viewer === otherDid && key === `mutual:${ownerDid}`)
      );
    });
  }


  function invalidateMutualCache(a: string, b: string): void {
    mutualVerificationCache.delete(`${a}\0${b}`);
    mutualVerificationCache.delete(`${b}\0${a}`);
    invalidateOwnHalfRequestState(a, b);
    invalidateOwnHalfRequestState(b, a);
  }

  function invalidateFriendReadCaches(a: string, b?: string): void {
    repairOwnHalfCooldown.delete(a);
    if (b === undefined) return;
    repairOwnHalfCooldown.delete(b);
    ownHalfCleanupProbeCooldown.delete(`${a}\0${b}`);
    ownHalfCleanupProbeCooldown.delete(`${b}\0${a}`);
    directMembershipVerified.delete(`${a}\0${b}`);
    directMembershipVerified.delete(`${b}\0${a}`);
    directProbeCache.delete(`${a}\0${b}`);
    directProbeCache.delete(`${b}\0${a}`);
  }

  async function readAuthorityRoster(
    space: SpaceClient<typeof communitySpace>,
    authorityDid: string,
    viewerDid: string,
  ): Promise<MemberRecordView[]> {
    return memoizeRequest(
      serviceScope,
      viewerDid,
      `roster:${space.ref.toString()}:${authorityDid}`,
      () => readAuthorityRosterUncached(space, authorityDid),
    );
  }

  async function readAuthorityRosterUncached(
    space: SpaceClient<typeof communitySpace>,
    authorityDid: string,
  ): Promise<MemberRecordView[]> {
    perfCounter('space.member.list');
    return perfSpan('external.space.member.list', async () => {
      const roster: MemberRecordView[] = [];
      for await (const r of space.listAll(member.$type, { repo: authorityDid as Did })) {
        if (!r.valid) continue;
        const decoded = decodeMemberRecord(r.value);
        if (!decoded) continue;
        roster.push({ subject: decoded.did, role: decoded.role, addedAt: decoded.addedAt });
      }
      return roster;
    });
  }

  async function readOwnHalf(
    restored: { lexClient: Client },
    viewerDid: string,
    opened?: { uri: string; space: SpaceClient<typeof communitySpace> },
    options?: { bypassMemo?: boolean },
  ): Promise<OwnHalfEvidence> {
    const uri = opened?.uri ?? personalSpaceUriFor(viewerDid);
    if (options?.bypassMemo) {
      invalidateOwnHalfRequestState(viewerDid);
      return memoizeRequest(serviceScope, viewerDid, `own-half:${uri}`, () =>
        readOwnHalfUncached(restored, viewerDid, opened),
      );
    }
    if (!(await useProcessReadCaches())) {
      return memoizeRequest(serviceScope, viewerDid, `own-half:${uri}`, () =>
        readOwnHalfUncached(restored, viewerDid, opened),
      );
    }
    const key = `${viewerDid}\0${epochOf(viewerDid)}\0${uri}`;
    const cached = ownHalfCache.get(key);
    if (cached) {
      rememberKey(ownHalfKeys, key, viewerDid, 256);
      perfCounter('own_half.cache.hit');
      return cached;
    }
    perfCounter('own_half.cache.miss');
    const value = await memoizeRequest(serviceScope, viewerDid, `own-half:${uri}`, () =>
      readOwnHalfUncached(restored, viewerDid, opened),
    );
    if (value.roster !== null && value.members !== null) {
      ownHalfCache.set(key, value, readCacheTtl(15_000));
      rememberKey(ownHalfKeys, key, viewerDid, 256);
    }
    return value;
  }

  async function readOwnHalfUncached(
    restored: { lexClient: Client },
    viewerDid: string,
    opened?: { uri: string; space: SpaceClient<typeof communitySpace> },
  ): Promise<OwnHalfEvidence> {
    perfCounter('own_half.read');
    let roster: MemberRecordView[] | null = null;
    let members: string[] | null = null;
    try {
      const space = opened?.space ?? spaceFromLexClient(restored.lexClient, viewerDid);
      roster = await readAuthorityRoster(space, viewerDid, viewerDid);
    } catch (error) {
      if (!isRecordNotFoundError(error) && !isMembershipNotReadyError(error)) throw error;
      roster = null;
    }
    try {
      const uri = opened?.uri ?? personalSpaceUriFor(viewerDid);
      // SpaceManager only takes an agent and routes through the same
      // lexClient/session fetchHandler.
      const manager = await SpaceManager.open(restored.lexClient.agent, uri as SpaceRefString, {
        policies: [MemberspacePolicyManager],
      });
      if (manager instanceof MemberspacePolicyManager) {
        perfCounter('space.members.list');
        const list: string[] = [];
        await perfSpan('external.space.members.list', async () => {
          for await (const entry of manager.members()) list.push(entry.did);
        });
        members = list;
      }
    } catch (error) {
      if (!isRecordNotFoundError(error) && !isMembershipNotReadyError(error)) throw error;
      members = null;
    }
    return { roster, members };
  }

  async function readOtherHalf(
    restored: { lexClient: Client },
    otherDid: string,
    viewerDid: string,
    space?: SpaceClient<typeof communitySpace>,
  ): Promise<OtherHalfEvidence> {
    try {
      const otherSpace = space ?? spaceFromLexClient(restored.lexClient, otherDid);
      const roster = await readAuthorityRoster(otherSpace, otherDid, viewerDid);
      return { readable: true, roster };
    } catch {
      return { readable: false, roster: null };
    }
  }

  // Verify a friendship from both members' authority rosters + the viewer's
  // own membership list (D34). Never inferred from SQLite or a single half.
  async function verifyMutual(
    viewerDid: string,
    otherDid: string,
    restoredInput?: { lexClient: Client } | null,
  ): Promise<MutualEvaluation> {
    if (viewerDid === otherDid) {
      return evaluateMutual({
        viewerDid,
        otherDid,
        own: { roster: [], members: [] },
        other: { readable: true, roster: [] },
      });
    }
    const evaluated = await memoizeRequest(serviceScope, viewerDid, `mutual:${otherDid}`, () =>
      verifyMutualUncached(viewerDid, otherDid, restoredInput),
    );
    if (evaluated.mutual && !deps.mutualVerifier) {
      getFriendState().recordVerified(viewerDid, otherDid, clock());
    }
    return evaluated;
  }

  async function verifyMutualUncached(
    viewerDid: string,
    otherDid: string,
    restoredInput?: { lexClient: Client } | null,
  ): Promise<MutualEvaluation> {
    const key = `${viewerDid}\0${otherDid}`;
    const cached = mutualVerificationCache.get(key);
    if (cached) {
      perfCounter('mutual.verify.hit');
      return cached;
    }
    perfCounter('mutual.verify.miss');
    const restored =
      restoredInput === undefined ? await restoreSessionFor(viewerDid) : restoredInput;
    let result: MutualEvaluation;
    if (deps.mutualVerifier) {
      result = await deps.mutualVerifier(viewerDid, otherDid, restored);
    } else if (!restored) {
      result = evaluateMutual({
        viewerDid,
        otherDid,
        own: { roster: null, members: null },
        other: { readable: false, roster: null },
      });
    } else {
      const own = await readOwnHalf(restored, viewerDid);
      const other = await readOtherHalf(restored, otherDid, viewerDid);
      result = evaluateMutual({ viewerDid, otherDid, own, other });
    }
    mutualVerificationCache.set(key, result, result.mutual ? 30_000 : 5_000);
    return result;
  }

  // Find the caller's own personal space (filtering by authority, paginating
  // if needed) and create it lazily with a memberspace policy when absent.
  async function ensureOwnSpaceWith(
    did: string,
    lexClient: Client,
  ): Promise<{ uri: string; space: SpaceClient<typeof communitySpace> }> {
    const ownPrefix = `at:space/${did}/${communitySpace.spaceType}/`;
    let cursor: string | undefined;
    let ownUri: string | undefined;
    do {
      const result = await lexClient.call(listSpaces, {
        spaceType: communitySpace.spaceType,
        ...(cursor ? { cursor } : {}),
      });
      ownUri = result.spaces.find((s) => s.space.startsWith(ownPrefix))?.space;
      cursor = (result as { cursor?: string }).cursor;
    } while (!ownUri && cursor);
    if (ownUri) {
      return { uri: ownUri, space: spaceFromLexClient(lexClient, did) };
    }
    const { memberspace } = await import('@atproto/lex-space');
    const created = await SpaceClient.createSpace(
      lexClient.agent,
      communitySpace,
      { policy: memberspace.policy.$build({}) },
      { ...spaceClientTransport(), credentialProvider: credentialProviderFor(lexClient.agent) },
    );
    invalidateOwnHalfRequestState(did);
    return { uri: created.uri, space: created as SpaceClient<typeof communitySpace> };
  }

  function isMembershipNotReadyError(error: unknown): boolean {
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

  function isSpaceMissingError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const candidate = error as { status?: unknown; error?: unknown };
    if (candidate.status === 404) return true;
    const code = typeof candidate.error === 'string' ? candidate.error : '';
    return ['SpaceNotFound', 'RepoNotFound', 'NotFound'].includes(code);
  }

  function parseStoryRecordUri(uri: string): { owner: string; rkey: string } {
    const parts = uri.split('/');
    if (
      parts.length !== 7 ||
      parts[0] !== 'at:space' ||
      parts[2] !== communitySpace.spaceType ||
      parts[3] !== 'self' ||
      parts[4] !== parts[1] ||
      parts[5] !== story.$type ||
      !parts[1] ||
      !parts[6]
    ) {
      throw new Error(`invalid story URI: ${uri}`);
    }
    return { owner: parts[1], rkey: parts[6] };
  }

  async function authorsForRepository(
    space: SpaceClient<typeof communitySpace>,
    repo: string,
    errors?: ListError[],
  ): Promise<Map<string, PublicProfile>> {
    const profileItem = await readProfile(space, repo as Did, errors);
    const identities = await getPublicProfiles()
      .lookupMany([repo])
      .catch(() => new Map());
    const merged = mergePublicProfile(
      profileItem ? profileToPublicProfile(profileItem) : undefined,
      identities.get(repo),
    );
    const map = new Map<string, PublicProfile>();
    if (merged) map.set(repo, merged);
    return map;
  }

  async function collectOwnerStories(
    space: SpaceClient<typeof communitySpace>,
    ownerDid: string,
    now: string,
    cleanupEntries?: ExpirableStoryEntry[],
  ): Promise<StoryItem[]> {
    perfCounter('stories.list');
    const items: StoryItem[] = [];
    await perfSpan('external.space.story.list', async () => {
      for await (const r of space.listAll(story.$type, { repo: ownerDid as Did })) {
        if (!r.valid) continue;
        if (cleanupEntries && isExpiredStory(r.value.expiresAt, now)) {
          cleanupEntries.push({ repo: ownerDid, rkey: r.rkey, expiresAt: r.value.expiresAt });
        }
        try {
          const payload = decodeStoryPayload(r.value.payload);
          items.push({
            repo: ownerDid,
            rkey: r.rkey,
            ...(payload.text !== undefined ? { text: payload.text } : {}),
            image: toBlobRefView(r.value.image),
            expiresAt: r.value.expiresAt,
            createdAt: r.value.createdAt,
            cid: r.cid,
            uri: storyRecordUri(ownerDid, r.rkey),
          });
        } catch {
          /* skip records whose payload does not decode */
        }
      }
    });
    return items;
  }

  async function getStoryFeed(did: string): Promise<StoryFeedResult> {
    perfCounter('stories.feed');
    const processReadCache = await useProcessReadCaches();
    const cacheKey = `${did}\0${epochOf(did)}\0${feedEpoch}`;
    const cached = processReadCache ? storyFeedCache.get(cacheKey) : undefined;
    if (cached) {
      perfCounter('stories.feed.cache.hit');
      return cached;
    }
    perfCounter('stories.feed.cache.miss');
    const errors: ListError[] = [];
    let restored: Awaited<ReturnType<typeof restoreSessionFor>> = null;
    try {
      restored = await reconcileOwnFriendChanges(did);
    } catch (error) {
      console.warn('chatmo: could not reconcile friend changes:', error);
      restored = await restoreSessionFor(did).catch(() => null);
    }
    if (!restored) {
      return { own: [], mutuals: [], errors: [{ message: 'sign-in session unavailable' }] };
    }
    const now = new Date().toISOString();
    let own: StoryItem[] = [];
    let opened: Awaited<ReturnType<typeof ensureOwnSpaceWith>> | undefined;
    try {
      opened = await ensureOwnSpaceWith(did, restored.lexClient);
      const ownSpace = opened.space;
      const cleanup: ExpirableStoryEntry[] = [];
      const rawOwn = await collectOwnerStories(ownSpace, did, now, cleanup);
      if (cleanup.length > 0) {
        const cleanupResult = await deleteExpiredStories({
          entries: cleanup,
          viewerDid: did,
          now,
          concurrency: SPACE_READ_CONCURRENCY,
          deleteRecord: ({ rkey }) => ownSpace.delete(story.$type, { rkey }),
          warn: (message) => console.warn(message),
        });
        if (cleanupResult.deleted > 0) invalidateSubjectCaches(did, true);
      }
      const authors = await authorsForRepository(ownSpace, did, errors);
      own = sortEntries(filterActiveStories(rawOwn, now).map((item) => withAuthor(item, authors)));
    } catch (error) {
      errors.push({ repo: did, message: toErrorMessage(error) });
    }

    const ownHalf: OwnHalfEvidence = opened
      ? await readOwnHalf(restored, did, opened)
      : { roster: null, members: null };
    const mutualDids = candidateMutualDids(ownHalf, did);
    // Resolve public identities in parallel before the per-mutual space reads
    // so a cold cache does not serialize remote lookups.
    await getPublicProfiles()
      .lookupMany([did, ...mutualDids])
      .catch(() => {});
    const mutualResults = await mapBounded(
      mutualDids,
      SPACE_READ_CONCURRENCY,
      async (mutualDid) => {
        try {
          const space = spaceFromLexClient(restored.lexClient, mutualDid);
          const roster = await readAuthorityRoster(space, mutualDid, did);
          const evaluation = evaluateMutual({
            viewerDid: did,
            otherDid: mutualDid,
            own: ownHalf,
            other: { readable: true, roster },
          });
          mutualVerificationCache.set(
            `${did}\0${mutualDid}`,
            evaluation,
            evaluation.mutual ? 30_000 : 5_000,
          );
          if (!evaluation.mutual) {
            await maybeCleanupOwnHalf(did, mutualDid, restored, clock()).catch((error: unknown) => {
              console.warn('chatmo: could not evaluate unfriend cleanup:', error);
            });
            return { mutual: false as const, items: [] as StoryItem[], error: null };
          }
          const raw = await collectOwnerStories(space, mutualDid, now);
          const authors = await authorsForRepository(space, mutualDid);
          return {
            mutual: true as const,
            items: filterActiveStories(raw, now).map((item) => withAuthor(item, authors)),
            error: null,
          };
        } catch (error) {
          const membershipNotReady = isMembershipNotReadyError(error);
          if (membershipNotReady) {
            await maybeCleanupOwnHalf(did, mutualDid, restored, clock()).catch((cleanupError: unknown) => {
              console.warn('chatmo: could not evaluate unfriend cleanup:', cleanupError);
            });
          }
          return {
            mutual: false as const,
            items: [] as StoryItem[],
            error: membershipNotReady ? null : { repo: mutualDid, message: toErrorMessage(error) },
          };
        }
      },
    );
    const mutuals: StoryItem[] = [];
    for (const [index, result] of mutualResults.entries()) {
      if (result.error) errors.push(result.error);
      if (result.mutual && !deps.mutualVerifier) {
        getFriendState().recordVerified(did, mutualDids[index] as string, clock());
      }
      mutuals.push(...result.items);
    }
    const result = { own, mutuals: sortEntries(mutuals), errors };
    if (processReadCache && errors.length === 0 && epochOf(did) === Number(cacheKey.split('\0')[1]) && feedEpoch === Number(cacheKey.split('\0')[2])) {
      storyFeedCache.set(cacheKey, result, readCacheTtl(10_000));
    }
    return result;
  }

  async function deleteStory(did: string, rkey: string): Promise<void> {
    if (typeof rkey !== 'string' || rkey === '.' || rkey === '..' || !/^[A-Za-z0-9._:~-]{1,512}$/.test(rkey)) {
      throw new Error('story rkey is required');
    }
    const storyUri = storyRecordUri(did, rkey);
    try {
      const restored = await restoreSessionFor(did);
      if (!restored) throw new Error('sign-in session unavailable');
      const ownUri = selectOwnCommunitySpace(
        (await restored.lexClient.call(listSpaces, { spaceType: communitySpace.spaceType })).spaces,
        did,
        communitySpace.spaceType,
      );
      if (!ownUri) return;
      const space = SpaceClient.openSpace(communitySpace, ownUri, {
        agent: restored.lexClient.agent,
        ...spaceClientTransport(),
        credentialProvider: credentialProviderFor(restored.lexClient.agent),
      });
      await space.authorize();
      try {
        await space.delete(story.$type, { rkey: rkey as never });
      } catch (error) {
        if (!isRecordNotFoundError(error) && !isSpaceMissingError(error)) throw error;
      }
      const ownComments: { rkey: string }[] = [];
      try {
        for await (const r of space.listAll(storyComment.$type, { repo: did as Did })) {
          if (r.valid && r.value.story.uri === storyUri) ownComments.push({ rkey: r.rkey });
        }
      } catch (error) {
        if (!isSpaceMissingError(error)) {
          console.warn('chatmo: could not list own story comments for deletion:', error);
        }
      }
      await mapBounded(ownComments, SPACE_READ_CONCURRENCY, async ({ rkey: commentRkey }) => {
        try {
          await space.delete(storyComment.$type, { rkey: commentRkey as never });
        } catch (error) {
          if (!isRecordNotFoundError(error) && !isSpaceMissingError(error)) {
            console.warn('chatmo: could not delete own story comment:', error);
          }
        }
      });
    } finally {
      commentsEpoch += 1;
      invalidateViewerReadCaches(did);
      invalidateSubjectCaches(did, true);
    }
  }

  async function cleanupExpiredFor(
    did: string,
  ): Promise<{ stories: StoryCleanupResult; comments: StoryCleanupResult }> {
    const empty = (): StoryCleanupResult => ({ deleted: 0, failed: 0, errors: [] });
    const result = { stories: empty(), comments: empty() };
    let restored: Awaited<ReturnType<typeof restoreSessionFor>>;
    try {
      restored = await restoreSessionFor(did);
    } catch (error) {
      console.warn(`chatmo: expiry cleanup session unavailable (${blobErrorTag(error)})`);
      return result;
    }
    if (!restored) return result;

    let space: SpaceClient<typeof communitySpace> | undefined;
    try {
      const own = selectOwnCommunitySpace(
        (await restored.lexClient.call(listSpaces, { spaceType: communitySpace.spaceType })).spaces,
        did,
        communitySpace.spaceType,
      );
      if (!own) return result;
      space = SpaceClient.openSpace(communitySpace, own, {
        agent: restored.lexClient.agent,
        ...spaceClientTransport(),
        credentialProvider: credentialProviderFor(restored.lexClient.agent),
      });
      await space.authorize();
    } catch (error) {
      if (!isMembershipNotReadyError(error) && !isSpaceMissingError(error)) {
        console.warn(`chatmo: expiry cleanup space unavailable (${blobErrorTag(error)})`);
      }
      return result;
    }

    const now = new Date(clock()).toISOString();
    const storyEntries: ExpirableStoryEntry[] = [];
    try {
      for await (const record of space.listAll(story.$type, { repo: did as Did })) {
        if (record.valid && isExpiredStory(record.value.expiresAt, now)) {
          storyEntries.push({ repo: did, rkey: record.rkey, expiresAt: record.value.expiresAt });
        }
      }
    } catch (error) {
      if (!isMembershipNotReadyError(error) && !isSpaceMissingError(error)) {
        console.warn(`chatmo: expiry cleanup story list failed (${blobErrorTag(error)})`);
      }
    }
    result.stories = await deleteExpiredStories({
      entries: storyEntries,
      viewerDid: did,
      now,
      concurrency: SPACE_READ_CONCURRENCY,
      deleteRecord: ({ rkey }) => space!.delete(story.$type, { rkey }),
      warn: () => console.warn('chatmo: expiry cleanup story delete failed'),
    });

    const commentEntries: ExpirableStoryEntry[] = [];
    try {
      for await (const record of space.listAll(storyComment.$type, { repo: did as Did })) {
        if (record.valid && isExpiredStory(record.value.expiresAt, now)) {
          commentEntries.push({
        repo: did,
        rkey: record.rkey,
        expiresAt: record.value.expiresAt,
      });
        }
      }
    } catch (error) {
      if (!isMembershipNotReadyError(error) && !isSpaceMissingError(error)) {
        console.warn(`chatmo: expiry cleanup comment list failed (${blobErrorTag(error)})`);
      }
    }
    result.comments = await deleteExpiredStories({
      entries: commentEntries,
      viewerDid: did,
      now,
      concurrency: SPACE_READ_CONCURRENCY,
      deleteRecord: ({ rkey }) => space!.delete(storyComment.$type, { rkey }),
      warn: () => console.warn('chatmo: expiry cleanup comment delete failed'),
    });

    if (result.stories.deleted > 0 || result.comments.deleted > 0) {
      commentsEpoch += 1;
      invalidateViewerReadCaches(did);
      invalidateSubjectCaches(did, true);
    }
    return result;
  }

  async function createOwnStory(
    did: string,
    image: Uint8Array,
    mime: string,
    caption?: string,
    submissionId?: string,
  ): Promise<Awaited<ReturnType<SpaceView['createOwnStory']>>> {
    const payload = validateStoryUpload(image, mime, caption);
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    const opened = await ensureOwnSpaceWith(did, restored.lexClient);
    await opened.space.authorize();
    const submissionKey = isStorySubmissionId(submissionId) ? submissionId : undefined;
    const existingStoryWrite = async () => {
      const existing = await opened.space.get(story.$type, {
        repo: did as Did,
        rkey: submissionKey as never,
      });
      return { uri: existing.uri, cid: existing.cid };
    };
    if (submissionKey) {
      try {
        return await existingStoryWrite();
      } catch (error) {
        if (!isRecordNotFoundError(error)) throw error;
      }
    }
    const blob = await restored.lexClient.uploadBlob(image, {
      encoding: mime as `${string}/${string}`,
    });
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const record = story.build({
      image: blob.body.blob,
      createdAt: now.toISOString() as never,
      expiresAt: expires.toISOString() as never,
      payload,
    });
    if (!submissionKey) {
      const result = await opened.space.create(record);
      invalidateViewerReadCaches(did);
      invalidateSubjectCaches(did, true);
      return result;
    }
    try {
      const result = await opened.space.create(record, { rkey: submissionKey as never });
      invalidateViewerReadCaches(did);
      invalidateSubjectCaches(did, true);
      return result;
    } catch (error) {
      if (!isRecordAlreadyExistsError(error)) throw error;
      return existingStoryWrite();
    }
  }

  // D18 profile sync: copy the member's own-space profile text into their repo
  // inside the space where they interact. Avatars are omitted in the copy, so
  // the target must never be the member's own personal space (that would drop
  // their avatar). Returns whether the copy was written; failures warn and
  // never throw.
  async function ensureProfileInSpace(
    lexClient: Client,
    viewerDid: string,
    targetSpace: SpaceClient<typeof communitySpace>,
  ): Promise<boolean> {
    try {
      if (targetSpace.uri === personalSpaceUriFor(viewerDid)) return false;
      const ownSpace = spaceFromLexClient(lexClient, viewerDid);
      const ownProfile = await readProfile(ownSpace, viewerDid as Did);
      if (!ownProfile) return false;
      const payload = encodeProfilePayload({
        displayName: ownProfile.displayName,
        ...(ownProfile.bio !== undefined ? { bio: ownProfile.bio } : {}),
      });
      await targetSpace.put(
        profile.build({
          updatedAt: new Date().toISOString() as never,
          payload,
        }),
        { rkey: 'self' },
      );
      return true;
    } catch (error) {
      console.warn('chatmo: could not copy profile into space:', error);
      return false;
    }
  }

  async function listStoryComments(
    did: string,
    storyRef: StrongRef,
  ): Promise<ListResult<StoryCommentItem>> {
    perfCounter('comments.read');
    const { owner, rkey } = parseStoryRecordUri(storyRef.uri);
    if (did !== owner && !(await verifyMutual(did, owner)).mutual) {
      throw new Error('not a mutual');
    }
    const processReadCache = await useProcessReadCaches();
    const viewerEpoch = epochOf(did);
    const commentsEpochAtStart = commentsEpoch;
    const cacheKey = `${did}\0${storyRef.uri}\0${storyRef.cid ?? ''}\0${viewerEpoch}\0${commentsEpochAtStart}`;
    const restored = await restoreSessionFor(did);
    if (!restored) return { items: [], errors: [{ message: 'sign-in session unavailable' }] };
    const space = spaceFromLexClient(restored.lexClient, owner);
    let target;
    try {
      target = await space.get(story.$type, { repo: owner as Did, rkey });
    } catch (error) {
      if (isMembershipNotReadyError(error) || isRecordNotFoundError(error) || isSpaceMissingError(error)) {
        return { items: [], errors: [] };
      }
      throw error;
    }
    if (target.uri !== storyRef.uri) return { items: [], errors: [] };
    if (storyRef.cid && target.cid !== storyRef.cid) return { items: [], errors: [] };
    const nowMs = Date.now();
    if (!(timeValue(target.value.expiresAt) > nowMs)) return { items: [], errors: [] };

    const nowIso = new Date(nowMs).toISOString();
    if (processReadCache) {
      const cached = storyCommentsCache.get(cacheKey);
      if (cached) {
        const ownExpired: ExpirableStoryEntry[] = [];
        try {
          for await (const r of space.listAll(storyComment.$type, { repo: did as Did })) {
            if (r.valid && isExpiredStory(r.value.expiresAt, nowIso)) {
              ownExpired.push({ repo: did, rkey: r.rkey, expiresAt: r.value.expiresAt });
            }
          }
        } catch (error) {
          if (!isMembershipNotReadyError(error) && !isSpaceMissingError(error)) {
            // A cleanup probe is best-effort and must not turn a cached read into
            // a user-visible failure; the next non-cached read reports normally.
            console.warn('chatmo: could not probe own expired story comments:', error);
          }
        }
        if (ownExpired.length > 0) {
          await deleteExpiredStories({
            entries: ownExpired,
            viewerDid: did,
            now: nowIso,
            concurrency: SPACE_READ_CONCURRENCY,
            deleteRecord: ({ rkey }) => space.delete(storyComment.$type, { rkey }),
            warn: (message) => console.warn(message),
          });
        }
        return cached;
      }
    }

    const errors: ListError[] = [];
    const items: StoryCommentItem[] = [];
    const ownExpired: ExpirableStoryEntry[] = [];
    let ownerRoster: MemberRecordView[] = [];
    try {
      ownerRoster = await readAuthorityRoster(space, owner, did);
    } catch (error) {
      if (!isMembershipNotReadyError(error)) {
        errors.push({ repo: owner, message: toErrorMessage(error) });
      }
    }
    const commenters = Array.from(
      new Set([owner, ...ownerRoster.filter(isFriendMemberRecord).map((record) => record.subject)]),
    );
    if (commenters.length > MAX_STORY_COMMENT_REPOS) {
      commenters.splice(MAX_STORY_COMMENT_REPOS);
    }
    const storyExpiresAt = timeValue(target.value.expiresAt);
    const commentResults = await mapBounded(
      commenters,
      SPACE_READ_CONCURRENCY,
      async (commenter) => {
        const repoItems: StoryCommentItem[] = [];
        const repoExpired: ExpirableStoryEntry[] = [];
        try {
          for await (const r of space.listAll(storyComment.$type, { repo: commenter as Did })) {
            if (!r.valid) continue;
            // Opportunistic cleanup: a commenter removes their own expired
            // comments in this space when they still have membership.
            if (commenter === did && isExpiredStory(r.value.expiresAt, nowIso)) {
              repoExpired.push({ repo: commenter, rkey: r.rkey, expiresAt: r.value.expiresAt });
              continue;
            }
            if (r.value.story.uri !== target.uri || r.value.story.cid !== target.cid) continue;
            const commentExpiresAt = timeValue(r.value.expiresAt);
            if (!(commentExpiresAt > nowMs) || commentExpiresAt > storyExpiresAt) continue;
            try {
              const payload = decodeStoryCommentPayload(r.value.payload);
              repoItems.push({
                repo: commenter,
                rkey: r.rkey,
                storyUri: r.value.story.uri,
                text: payload.text,
                createdAt: r.value.createdAt,
                expiresAt: r.value.expiresAt,
                cid: r.cid,
              });
              if (repoItems.length >= MAX_STORY_COMMENTS_PER_REPO) break;
            } catch {
              /* skip malformed payload */
            }
          }
          return { items: repoItems, expired: repoExpired, error: null };
        } catch (error) {
          return {
            items: repoItems,
            expired: repoExpired,
            error: isMembershipNotReadyError(error)
              ? null
              : { repo: commenter, message: toErrorMessage(error) },
          };
        }
      },
    );
    for (const result of commentResults) {
      items.push(...result.items);
      ownExpired.push(...result.expired);
      if (result.error) errors.push(result.error);
    }
    if (ownExpired.length > 0) {
      await deleteExpiredStories({
        entries: ownExpired,
        viewerDid: did,
        now: nowIso,
        concurrency: SPACE_READ_CONCURRENCY,
        deleteRecord: ({ rkey }) => space.delete(storyComment.$type, { rkey }),
        warn: (message) => console.warn(message),
      });
    }
    const allAuthors = new Map<string, PublicProfile>();
    const commentersWithItems = new Set(items.map((item) => item.repo));
    await getPublicProfiles()
      .lookupMany([...commentersWithItems])
      .catch(() => {});
    const authorMaps = await mapBounded(
      [...commentersWithItems],
      SPACE_READ_CONCURRENCY,
      (commenter) => authorsForRepository(space, commenter),
    );
    for (const authors of authorMaps) {
      for (const [key, value] of authors) allAuthors.set(key, value);
    }
    const ordered = items
      .sort(
        (a, b) =>
          timeValue(a.createdAt) - timeValue(b.createdAt) ||
          a.repo.localeCompare(b.repo) ||
          a.rkey.localeCompare(b.rkey),
      )
      .slice(0, MAX_STORY_COMMENTS)
      .map((item) => withAuthor(item, allAuthors));
    const result = { items: ordered, errors };
    if (
      processReadCache &&
      result.errors.length === 0 &&
      epochOf(did) === viewerEpoch &&
      commentsEpoch === commentsEpochAtStart
    ) {
      storyCommentsCache.set(cacheKey, result, readCacheTtl(10_000));
    }
    return result;
  }

  async function createStoryComment(
    did: string,
    storyRef: StrongRef,
    text: string,
    submissionId?: string,
  ): Promise<Awaited<ReturnType<SpaceView['createStoryComment']>>> {
    const payload = encodeStoryCommentPayload({ text });
    const { owner, rkey } = parseStoryRecordUri(storyRef.uri);
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    if (did !== owner && !(await verifyMutual(did, owner, restored)).mutual) {
      throw new Error('only mutuals can comment on this story');
    }
    const space = spaceFromLexClient(restored.lexClient, owner);
    let target;
    try {
      target = await space.get(story.$type, { repo: owner as Did, rkey });
    } catch (error) {
      if (isRecordNotFoundError(error) || isSpaceMissingError(error)) {
        throw new Error('story not found');
      }
      throw error;
    }
    if (target.uri !== storyRef.uri) throw new Error('story reference mismatch');
    if (target.cid !== storyRef.cid) throw new Error('story reference mismatch');
    if (!(timeValue(target.value.expiresAt) > Date.now())) throw new Error('story has expired');
    const submissionKey = isSubmissionId(submissionId) ? submissionId : undefined;
    const canonicalExisting = (existing: {
      uri: string;
      cid: string;
      value: {
        story: { uri: string; cid: string };
        payload: string;
        createdAt: string;
        expiresAt: string;
      };
    }): StoryCommentWriteOutput => {
      if (existing.value.story.uri !== target.uri || existing.value.story.cid !== target.cid) {
        throw new MutationConflictError();
      }
      return {
        repo: did,
        rkey: submissionKey as string,
        storyUri: existing.value.story.uri,
        text: decodeStoryCommentPayload(existing.value.payload).text,
        createdAt: existing.value.createdAt,
        expiresAt: existing.value.expiresAt,
        uri: existing.uri,
        cid: existing.cid,
        replayed: true,
      };
    };
    const existingStoryComment = async () =>
      canonicalExisting(
        await space.get(storyComment.$type, {
          repo: did as Did,
          rkey: submissionKey as never,
        }),
      );
    if (submissionKey) {
      try {
        return await existingStoryComment();
      } catch (error) {
        if (!isRecordNotFoundError(error) && !isSpaceMissingError(error)) throw error;
      }
    }
    // Only copy into the story owner's space when the commenter is someone else;
    // a self-comment must not touch the owner's own profile copy.
    if (did !== owner) await ensureProfileInSpace(restored.lexClient, did, space);
    const record = storyComment.build({
      story: { uri: target.uri, cid: target.cid } as never,
      createdAt: new Date().toISOString() as never,
      expiresAt: target.value.expiresAt as never,
      payload,
    });
    try {
      const result = submissionKey
        ? await space.create(record, { rkey: submissionKey as never })
        : await space.create(record);
      commentsEpoch += 1;
      invalidateViewerReadCaches(did);
      return {
        repo: did,
        rkey: submissionKey ?? (result.uri.split('/').pop() ?? ''),
        storyUri: target.uri,
        text: decodeStoryCommentPayload(record.payload).text,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        ...result,
        replayed: false,
      };
    } catch (error) {
      if (!submissionKey || !isRecordAlreadyExistsError(error)) throw error;
      return existingStoryComment();
    }
  }

  // ---------------------------------------------------------------------
  // D39: direct messages (per-author outbox spaces)
  // ---------------------------------------------------------------------

  function openDirectSpace(
    lexClient: Client,
    spaceUri: string,
  ): SpaceClient<typeof directSpace> {
    return SpaceClient.openSpace(directSpace, spaceUri as SpaceRefString, {
      agent: lexClient.agent,
      ...spaceClientTransport(),
      credentialProvider: credentialProviderFor(lexClient.agent),
    });
  }

  async function putDirectMemberReadOnly(
    ownerDid: string,
    lexClient: Client,
    peerDid: string,
  ): Promise<void> {
    const manager = await SpaceManager.open(
      lexClient.agent,
      directSpaceUriFor(ownerDid, peerDid) as SpaceRefString,
      { policies: [MemberspacePolicyManager] },
    );
    if (!(manager instanceof MemberspacePolicyManager)) {
      throw new Error('space memberspace policy is not supported');
    }
    await manager.putMembers([{ did: peerDid as never, read: true, write: false }]);
  }

  async function removeDirectMember(
    ownerDid: string,
    lexClient: Client,
    peerDid: string,
  ): Promise<void> {
    const manager = await SpaceManager.open(
      lexClient.agent,
      directSpaceUriFor(ownerDid, peerDid) as SpaceRefString,
      { policies: [MemberspacePolicyManager] },
    );
    if (!(manager instanceof MemberspacePolicyManager)) {
      throw new Error('space memberspace policy is not supported');
    }
    try {
      await manager.removeMembers([peerDid as never]);
    } catch (error) {
      if (!isRecordNotFoundError(error) && !isSpaceMissingError(error)) throw error;
    }
  }

  // Friend lifecycle hooks (D39): best effort, never create a direct space and
  // never fail the friend operation.
  async function addFriendToDirectSpace(
    ownerDid: string,
    lexClient: Client,
    friendDid: string,
  ): Promise<void> {
    try {
      await putDirectMemberReadOnly(ownerDid, lexClient, friendDid);
      directMembershipVerified.set(`${ownerDid}\0${friendDid}`, true, 5 * 60 * 1000);
    } catch (error) {
      if (isSpaceMissingError(error)) return;
      console.warn('chatmo: could not add friend to direct-message space:', error);
    }
  }

  async function removeFriendFromDirectSpace(
    ownerDid: string,
    lexClient: Client,
    friendDid: string,
  ): Promise<void> {
    directMembershipVerified.delete(`${ownerDid}\0${friendDid}`);
    try {
      await removeDirectMember(ownerDid, lexClient, friendDid);
    } catch (error) {
      if (isSpaceMissingError(error)) return;
      console.warn('chatmo: could not remove friend from direct-message space:', error);
    }
  }

  // Re-friending restores the owner's read-only peer membership when a thread
  // is opened; best effort and never fails the thread read.
  async function repairOwnDirectMembership(
    did: string,
    lexClient: Client,
    peerDid: string,
  ): Promise<void> {
    const key = `${did}\0${peerDid}`;
    if (directMembershipVerified.get(key)) return;
    try {
      const manager = await SpaceManager.open(
        lexClient.agent,
        directSpaceUriFor(did, peerDid) as SpaceRefString,
        { policies: [MemberspacePolicyManager] },
      );
      if (!(manager instanceof MemberspacePolicyManager)) {
        throw new Error('space memberspace policy is not supported');
      }
      let present = false;
      const getMembers = (manager as unknown as {
        getMembers?: () => Promise<Iterable<{ did: string }>> | Iterable<{ did: string }>;
      }).getMembers;
      if (getMembers) {
        const members = await getMembers.call(manager);
        present = Array.from(members).some((member) => member.did === peerDid);
      } else {
        for await (const member of manager.members()) {
          if (member.did === peerDid) {
            present = true;
            break;
          }
        }
      }
      if (!present) {
        await manager.putMembers([{ did: peerDid as never, read: true, write: false }]);
      }
      directMembershipVerified.set(key, true, 5 * 60 * 1000);
    } catch (error) {
      if (isSpaceMissingError(error)) return;
      console.warn('chatmo: could not repair direct-message membership:', error);
    }
  }

  async function ensureOwnDirectSpace(
    did: string,
    lexClient: Client,
    peerDid: string,
  ): Promise<{ uri: string; space: SpaceClient<typeof directSpace> }> {
    const uri = directSpaceUriFor(did, peerDid);
    try {
      const created = await SpaceClient.createSpace(
        lexClient.agent,
        directSpace,
        {
          policy: memberspace.policy.$build({}),
          skey: pairDirectKey(did, peerDid) as never,
        },
        {
          ...spaceClientTransport(),
          credentialProvider: credentialProviderFor(lexClient.agent),
        },
      );
      return { uri, space: created };
    } catch (error) {
      if (!isSpaceAlreadyExistsError(error)) throw error;
      return { uri, space: openDirectSpace(lexClient, uri) };
    }
  }

  function directMessageItemFromRecord(
    repo: string,
    peerDid: string,
    record: { valid: boolean; rkey: string; cid: string; value?: unknown },
  ): DirectMessageItem | null {
    if (!record.valid || !record.value || typeof record.value !== 'object') return null;
    const value = record.value as { createdAt?: unknown; payload?: unknown };
    if (typeof value.createdAt !== 'string' || typeof value.payload !== 'string') return null;
    try {
      const payload = decodeMessagePayload(value.payload);
      return {
        repo,
        rkey: record.rkey,
        text: payload.text,
        createdAt: value.createdAt,
        uri: directMessageUriFor(repo, peerDid, record.rkey),
        cid: record.cid,
      };
    } catch {
      return null;
    }
  }

  async function readDirectMessages(
    lexClient: Client,
    spaceUri: string,
    repo: string,
    peerDid: string,
    errors: ListError[],
    firstPageOnly = false,
  ): Promise<DirectMessageItem[]> {
    perfCounter('space.message.list');
    const items: DirectMessageItem[] = [];
    try {
      const space = openDirectSpace(lexClient, spaceUri);
      let cursor: string | undefined;
      do {
        const page = await perfSpan('external.space.message.list', () =>
          space.list(message.$type, {
            repo: repo as Did,
            limit: DEFAULT_LIST_LIMIT,
            ...(cursor ? { cursor } : {}),
          }),
        );
        for (const record of page.records) {
          const item = directMessageItemFromRecord(repo, peerDid, record);
          if (item) items.push(item);
        }
        if (firstPageOnly) break;
        const next = page.cursor;
        cursor = next && next !== cursor ? next : undefined;
      } while (cursor);
    } catch (error) {
      if (!isDirectSpaceNotFoundError(error)) {
        errors.push({ repo, message: toErrorMessage(error) });
      }
    }
    return items;
  }

  async function sendDirectMessage(
    did: string,
    peerDid: string,
    text: string,
    submissionId?: string,
  ): Promise<DirectMessageWriteOutput> {
    const payload = encodeMessagePayload({ text });
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    if (!(await verifyMutual(did, peerDid, restored)).mutual) throw new Error('not a mutual');
    const { space } = await ensureOwnDirectSpace(did, restored.lexClient, peerDid);
    await putDirectMemberReadOnly(did, restored.lexClient, peerDid);
    directMembershipVerified.set(`${did}\0${peerDid}`, true, 5 * 60 * 1000);
    const submissionKey = isSubmissionId(submissionId) ? submissionId : undefined;
    const invalidateWrite = () => {
      invalidateDirectThreadPair(did, peerDid);
      ownDirectSpaceUrisCache.delete(`${did}\0${epochOf(did)}`);
    };
    const canonicalExisting = async (): Promise<DirectMessageWriteOutput> => {
      const existing = await space.get(message.$type, {
        repo: did as Did,
        rkey: submissionKey as never,
      });
      invalidateWrite();
      return {
        repo: did,
        rkey: submissionKey as string,
        text: decodeMessagePayload(existing.value.payload).text,
        createdAt: existing.value.createdAt,
        uri: existing.uri,
        cid: existing.cid,
        replayed: true,
      };
    };
    if (submissionKey) {
      try {
        return await canonicalExisting();
      } catch (error) {
        if (!isRecordNotFoundError(error) && !isSpaceMissingError(error)) throw error;
      }
    }
    const record = message.build({
      createdAt: new Date().toISOString() as never,
      payload,
    });
    try {
      const result = submissionKey
        ? await space.create(record, { rkey: submissionKey as never })
        : await space.create(record);
      invalidateWrite();
      return {
        repo: did,
        rkey: submissionKey ?? (result.uri.split('/').pop() ?? ''),
        text: decodeMessagePayload(record.payload).text,
        createdAt: record.createdAt,
        ...result,
        replayed: false,
      };
    } catch (error) {
      if (!submissionKey || !isRecordAlreadyExistsError(error)) throw error;
      return canonicalExisting();
    }
  }

  async function listDirectThread(
    did: string,
    peerDid: string,
  ): Promise<ListResult<DirectMessageItem>> {
    perfCounter('threads.read');
    const processReadCache = await useProcessReadCaches();
    const restored = await restoreSessionFor(did);
    if (!restored) return { items: [], errors: [{ message: 'sign-in session unavailable' }] };
    if (!(await verifyMutual(did, peerDid, restored)).mutual) throw new Error('not a mutual');
    const cacheKey = `${did}\0${epochOf(did)}\0${peerDid}`;
    const cached = processReadCache ? directThreadCache.get(cacheKey) : undefined;
    if (cached) {
      rememberKey(directThreadKeys, cacheKey, `${did}\0${peerDid}`, 256);
      perfCounter('threads.cache.hit');
      return cached;
    }
    perfCounter('threads.cache.miss');
    await repairOwnDirectMembership(did, restored.lexClient, peerDid);
    const ownErrors: ListError[] = [];
    const peerErrors: ListError[] = [];
    const [ownItems, peerItems] = await Promise.all([
      readDirectMessages(
        restored.lexClient,
        directSpaceUriFor(did, peerDid),
        did,
        peerDid,
        ownErrors,
      ),
      readDirectMessages(
        restored.lexClient,
        directSpaceUriFor(peerDid, did),
        peerDid,
        did,
        peerErrors,
      ),
    ]);
    const result = {
      items: mergeDirectMessages(ownItems, peerItems),
      errors: [...ownErrors, ...peerErrors],
    };
    if (processReadCache && result.errors.length === 0) {
      directThreadCache.set(cacheKey, result, readCacheTtl(5_000));
      rememberKey(directThreadKeys, cacheKey, `${did}\0${peerDid}`, 256);
    }
    return result;
  }

  async function listOwnDirectSpaceUris(did: string, lexClient: Client): Promise<string[]> {
    const processReadCache = await useProcessReadCaches();
    const cacheKey = `${did}\0${epochOf(did)}`;
    const cached = processReadCache ? ownDirectSpaceUrisCache.get(cacheKey) : undefined;
    if (cached) return cached;
    const ownPrefix = `at:space/${did}/${directSpace.spaceType}/`;
    const uris: string[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const result = await lexClient.call(listSpaces, {
        spaceType: directSpace.spaceType,
        ...(cursor ? { cursor } : {}),
      });
      for (const entry of result.spaces) {
        if (!entry.space.startsWith(ownPrefix) || seen.has(entry.space)) continue;
        seen.add(entry.space);
        uris.push(entry.space);
      }
      const next = (result as { cursor?: string }).cursor;
      cursor = next && next !== cursor ? next : undefined;
    } while (cursor);
    if (processReadCache) ownDirectSpaceUrisCache.set(cacheKey, uris, readCacheTtl(30_000));
    return uris;
  }

  async function probePeerDirectOutbox(
    lexClient: Client,
    viewerDid: string,
    peerDid: string,
  ): Promise<{ items: DirectMessageItem[]; errors: ListError[] }> {
    const key = `${viewerDid}\0${peerDid}`;
    const cached = directProbeCache.get(key);
    if (cached) {
      perfCounter('probe.hit');
      return { items: cached, errors: [] };
    }
    perfCounter('probe.miss');
    const probeErrors: ListError[] = [];
    const items = await readDirectMessages(
      lexClient,
      directSpaceUriFor(peerDid, viewerDid),
      peerDid,
      viewerDid,
      probeErrors,
      true,
    );
    if (probeErrors.length > 0) return { items: [], errors: probeErrors };
    directProbeCache.set(key, items, DIRECT_PROBE_TTL_MS);
    return { items, errors: [] };
  }

  async function listDirectThreads(did: string): Promise<ListResult<DirectThreadItem>> {
    perfCounter('threads.inbox.read');
    const processReadCache = await useProcessReadCaches();
    const cacheKey = `${did}\0${epochOf(did)}`;
    const cached = processReadCache ? directThreadsCache.get(cacheKey) : undefined;
    if (cached) {
      perfCounter('threads.inbox.cache.hit');
      return cached;
    }
    perfCounter('threads.inbox.cache.miss');
    let restored: Awaited<ReturnType<typeof restoreSessionFor>> = null;
    try {
      restored = await reconcileOwnFriendChanges(did);
    } catch (error) {
      console.warn('chatmo: could not reconcile friend changes for direct messages:', error);
      restored = await restoreSessionFor(did).catch(() => null);
    }
    if (!restored) {
      return { items: [], errors: [{ message: 'sign-in session unavailable' }] };
    }
    const ownHalf = await readOwnHalf(restored, did);
    const candidates = candidateMutualDids(ownHalf, did);
    const peerChecks = await mapBounded(
      candidates,
      SPACE_READ_CONCURRENCY,
      async (candidate) => {
        try {
          return (await verifyMutual(did, candidate, restored)).mutual ? candidate : null;
        } catch (error) {
          console.warn('chatmo: could not verify mutual for direct messages:', error);
          return null;
        }
      },
    );
    const peers = peerChecks.filter((candidate): candidate is string => candidate !== null);
    if (peers.length === 0) {
      const result = { items: [], errors: [] };
      if (processReadCache) directThreadsCache.set(cacheKey, result, readCacheTtl(5_000));
      return result;
    }
    let ownUris: string[];
    try {
      ownUris = await listOwnDirectSpaceUris(did, restored.lexClient);
    } catch (error) {
      return { items: [], errors: [{ message: toErrorMessage(error) }] };
    }
    const peerByOwnUri = new Map(peers.map((peer) => [directSpaceUriFor(did, peer), peer]));
    const ownOutboxes = [...new Set(ownUris)].filter((uri) => peerByOwnUri.has(uri));
    const ownMessages = new Map<string, DirectMessageItem[]>();
    const peerMessages = new Map<string, DirectMessageItem[]>();
    const ownErrors = new Map<string, ListError[]>();
    const probeErrors = new Map<string, ListError[]>();
    await Promise.all([
      mapBounded(ownOutboxes, SPACE_READ_CONCURRENCY, async (uri) => {
        const peerDid = peerByOwnUri.get(uri) as string;
        const errors: ListError[] = [];
        const items = await readDirectMessages(
          restored.lexClient,
          uri,
          did,
          peerDid,
          errors,
          true,
        );
        ownErrors.set(peerDid, errors);
        ownMessages.set(peerDid, items);
      }),
      mapBounded(peers, SPACE_READ_CONCURRENCY, async (peerDid) => {
        const result = await probePeerDirectOutbox(restored.lexClient, did, peerDid);
        probeErrors.set(peerDid, result.errors);
        peerMessages.set(peerDid, result.items);
      }),
    ]);
    const errors: ListError[] = [];
    const threads: DirectThreadItem[] = [];
    for (const peerDid of peers) {
      errors.push(...(ownErrors.get(peerDid) ?? []), ...(probeErrors.get(peerDid) ?? []));
      const messages = mergeDirectMessages(
        ownMessages.get(peerDid) ?? [],
        peerMessages.get(peerDid) ?? [],
      );
      if (messages.length === 0) continue;
      const lastMessage = messages[messages.length - 1] as DirectMessageItem;
      threads.push({
        peerDid,
        messages,
        lastMessage,
        lastMessageAt: lastMessage.createdAt,
      });
    }
    const result = { items: sortDirectThreads(threads), errors };
    if (processReadCache && errors.length === 0) {
      directThreadsCache.set(cacheKey, result, readCacheTtl(5_000));
    }
    return result;
  }

  async function deleteDirectMessage(
    did: string,
    peerDid: string,
    rkey: string,
  ): Promise<void> {
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    const space = openDirectSpace(restored.lexClient, directSpaceUriFor(did, peerDid));
    try {
      await space.delete(message.$type, { rkey: rkey as never });
    } catch (error) {
      if (!isRecordNotFoundError(error) && !isSpaceMissingError(error)) throw error;
    } finally {
      invalidateDirectThreadPair(did, peerDid);
    }
  }

  async function addMemberInOwnSpace(
    ownerDid: string,
    lexClient: Client,
    friendDid: string,
  ): Promise<void> {
    const opened = await ensureOwnSpaceWith(ownerDid, lexClient);
    const manager = await SpaceManager.open(lexClient.agent, opened.uri as SpaceRefString, {
      policies: [MemberspacePolicyManager],
    });
    if (!(manager instanceof MemberspacePolicyManager)) {
      throw new Error('space memberspace policy is not supported');
    }
    await manager.putMembers([{ did: friendDid as never, read: true, write: true }]);
    let existing = false;
    for await (const r of opened.space.listAll(member.$type, { repo: ownerDid as Did })) {
      if (r.valid && decodeMemberRecord(r.value)?.did === friendDid) {
        existing = true;
        break;
      }
    }
    if (!existing) {
      const record = member.build({
        subject: friendDid as never,
        role: 'friend',
        addedAt: new Date().toISOString() as never,
      });
      // D34 key convention: the friend DID is the record rkey when valid for
      // record-key syntax, making create/delete idempotent. Tolerate legacy
      // TID-keyed records (the existing check above skips a duplicate write).
      if (/^[A-Za-z0-9._:~-]{1,512}$/.test(friendDid)) {
        await opened.space.put(record, { rkey: friendDid as never });
      } else {
        await opened.space.create(record);
      }
    }
    invalidateOwnHalfRequestState(ownerDid, friendDid);
    invalidateViewerReadCaches(ownerDid);
    invalidateViewerReadCaches(friendDid);
    await addFriendToDirectSpace(ownerDid, lexClient, friendDid);
  }

  async function removeMemberFromOwnSpace(
    ownerDid: string,
    lexClient: Client,
    friendDid: string,
  ): Promise<void> {
    const isMissing = (error: unknown) =>
      isRecordNotFoundError(error) || isSpaceMissingError(error);
    try {
      const manager = await SpaceManager.open(
        lexClient.agent,
        personalSpaceUriFor(ownerDid) as SpaceRefString,
        { policies: [MemberspacePolicyManager] },
      );
      if (!(manager instanceof MemberspacePolicyManager)) {
        throw new Error('space memberspace policy is not supported');
      }
      try {
        await manager.removeMembers([friendDid as never]);
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    const space = spaceFromLexClient(lexClient, ownerDid);
    try {
      for await (const r of space.listAll(member.$type, { repo: ownerDid as Did })) {
        if (r.valid && decodeMemberRecord(r.value)?.did === friendDid) {
          try {
            await space.delete(member.$type, { rkey: r.rkey });
          } catch (error) {
            if (!isMissing(error)) throw error;
          }
        }
      }
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    await removeFriendFromDirectSpace(ownerDid, lexClient, friendDid);
    commentsEpoch += 1;
    invalidateOwnHalfRequestState(ownerDid, friendDid);
    invalidateViewerReadCaches(ownerDid);
    invalidateViewerReadCaches(friendDid);
  }

  // Copy the signed-in member's own profile text into the friend's space
  // (best effort, once membership allows). Never uses another user's session;
  // failures never fail a friend action (D18/D34).
  async function syncOwnProfileCopy(
    viewerDid: string,
    restored: { lexClient: Client },
    friendDid: string,
  ): Promise<void> {
    const key = `${viewerDid}\0${friendDid}`;
    if (profileCopySynced.get(key)) return;
    try {
      const copied = await ensureProfileInSpace(
        restored.lexClient,
        viewerDid,
        spaceFromLexClient(restored.lexClient, friendDid),
      );
      if (copied) profileCopySynced.set(key, true, 24 * 60 * 60 * 1000);
      else profileCopySynced.delete(key);
    } catch (error) {
      profileCopySynced.delete(key);
      console.warn('chatmo: could not copy own profile into friend space:', error);
    }
  }

  // D42: refresh the member's profile copy into every verified mutual's space.
  // Best effort: one friend failing warns and clears that pair's cache entry
  // without failing the profile save or the other copies.
  async function fanOutOwnProfileCopy(
    did: string,
    restored: { lexClient: Client },
  ): Promise<void> {
    try {
      const ownHalf = await readOwnHalf(restored, did);
      await mapBounded(
        candidateMutualDids(ownHalf, did),
        SPACE_READ_CONCURRENCY,
        async (friendDid) => {
          const key = `${did}\0${friendDid}`;
          let mutual = false;
          try {
            mutual = (await verifyMutual(did, friendDid, restored)).mutual;
          } catch (error) {
            console.warn('chatmo: could not verify friend for profile copy:', error);
            return;
          }
          if (!mutual) return;
          profileCopySynced.delete(key);
          try {
            const copied = await ensureProfileInSpace(
              restored.lexClient,
              did,
              spaceFromLexClient(restored.lexClient, friendDid),
            );
            if (copied) profileCopySynced.set(key, true, 24 * 60 * 60 * 1000);
            else profileCopySynced.delete(key);
          } catch (error) {
            profileCopySynced.delete(key);
            console.warn('chatmo: could not copy own profile into friend space:', error);
          }
        },
      );
    } catch (error) {
      console.warn('chatmo: could not fan out own profile copy:', error);
    }
  }

  // Apply only the signed-in member's own half (memberspace entry + roster
  // record in their own space). No other member's session is touched.
  async function applyOwnHalf(
    ownerDid: string,
    restored: { lexClient: Client },
    friendDid: string,
    action: 'add' | 'remove',
  ): Promise<void> {
    if (action === 'add') {
      await addMemberInOwnSpace(ownerDid, restored.lexClient, friendDid);
      await syncOwnProfileCopy(ownerDid, restored, friendDid);
    } else {
      await removeMemberFromOwnSpace(ownerDid, restored.lexClient, friendDid);
      profileCopySynced.delete(`${ownerDid}\0${friendDid}`);
    }
    invalidateMutualCache(ownerDid, friendDid);
    invalidateFriendReadCaches(ownerDid, friendDid);
    invalidateViewerReadCaches(ownerDid);
    invalidateViewerReadCaches(friendDid);
  }

  async function ownHalfHas(
    restored: { lexClient: Client },
    viewerDid: string,
    otherDid: string,
    options?: { bypassMemo?: boolean },
  ): Promise<boolean> {
    const own = await readOwnHalf(restored, viewerDid, undefined, options);
    return Boolean(
      own.roster &&
        own.members &&
        rosterHasSubject(own.roster, otherDid) &&
        own.members.includes(otherDid),
    );
  }

  function listAllInvites(did: string, direction: 'incoming' | 'outgoing'): InviteView[] {
    const all: InviteView[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const result = getRendezvous().listInvites({
        did,
        direction,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      all.push(...result.invites);
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    return all;
  }

  function friendActionError(error: unknown): Error {
    if (error instanceof RendezvousError) {
      if (error.code === 'RateLimited') return new Error('rate limit exceeded');
      if (error.code === 'InvalidRequest') return new Error('invalid friend request');
      return new Error('invitation not found or already answered');
    }
    return error instanceof Error ? error : new Error('could not update friend state');
  }

  // Legacy migration (#99): drain the old desired-state membership queue using
  // only the owner's signed-in session.
  async function drainLegacyPendingMembership(
    did: string,
    restored: { lexClient: Client },
  ): Promise<void> {
    for (const change of getLegacyFriends().listPendingMembership(did)) {
      try {
        await applyOwnHalf(did, restored, change.friendDid, change.action);
        if (change.action === 'add') {
          const obs = getFriendState().get(did, change.friendDid);
          if (!obs || (obs.previouslyVerifiedAt === null && obs.pendingHalfExpiresAt === null)) {
            getFriendState().markAcceptedPending(
              did,
              change.friendDid,
              clock() + getRendezvous().ttlMs,
            );
          }
        }
        getLegacyFriends().deletePendingMembership(did, change.friendDid);
      } catch (error) {
        console.warn('chatmo: could not drain legacy friend membership change:', error);
      }
    }
  }

  // Legacy migration (#99): import old pending invite rows into the rendezvous
  // (keeping their original invite TTL), and drop terminal old rows.
  function importLegacyPendingInvites(did: string, nowMs: number): void {
    for (const row of getLegacyFriends().listPendingInvitesFor(did)) {
      if (row.createdAt + getRendezvous().ttlMs <= nowMs) {
        getLegacyFriends().deleteInvite(row.id);
        continue;
      }
      try {
        getRendezvous().createInvite({ inviterDid: row.inviterDid, inviteeDid: row.inviteeDid });
        getLegacyFriends().deleteInvite(row.id);
      } catch (error) {
        if (error instanceof RendezvousError && error.code === 'RateLimited') continue;
        console.warn('chatmo: could not import legacy pending invite:', error);
      }
    }
    for (const id of getLegacyFriends().listTerminalInviteIdsFor(did)) {
      getLegacyFriends().deleteInvite(id);
    }
  }

  // Legacy migration (#99): accepted SQLite rows may have zero, one, or both
  // halves applied. On each involved member's signed-in visit, apply that
  // member's own half once (marker prevents re-adding after a later unfriend).
  async function migrateLegacyAcceptedFriends(
    did: string,
    restored: { lexClient: Client },
    nowMs: number,
  ): Promise<void> {
    for (const row of getLegacyFriends().listAcceptedFor(did)) {
      const otherDid = row.inviterDid === did ? row.inviteeDid : row.inviterDid;
      if (otherDid === did) continue;
      const existing = getFriendState().get(did, otherDid);
      if (existing && existing.legacyMigratedAt !== null) continue;
      try {
        const hadHalf = await ownHalfHas(restored, did, otherDid);
        if (!hadHalf) {
          await applyOwnHalf(did, restored, otherDid, 'add');
        }
        getFriendState().markLegacyMigrated(did, otherDid, nowMs);
        const updated = getFriendState().get(did, otherDid);
        if (
          updated &&
          updated.previouslyVerifiedAt === null &&
          updated.pendingHalfExpiresAt === null
        ) {
          getFriendState().markAcceptedPending(did, otherDid, nowMs + getRendezvous().ttlMs);
        }
        invalidateViewerReadCaches(did);
        invalidateViewerReadCaches(otherDid);
      } catch (error) {
        console.warn('chatmo: could not migrate legacy accepted friend:', error);
      }
    }
  }

  // The inviter learns acceptance from inviteList and applies their own half.
  // Accepted rows are acknowledged only after their own half is written.
  async function processAcceptedOutgoingInvites(
    did: string,
    restored: { lexClient: Client },
  ): Promise<void> {
    for (const invite of listAllInvites(did, 'outgoing')) {
      if (invite.status !== 'accepted' || !invite.inviteeDid) continue;
      if (invite.inviterDid !== did) continue;
      try {
        await applyOwnHalf(did, restored, invite.inviteeDid, 'add');
        getRendezvous().ackInvite({ id: invite.id, did });
      } catch (error) {
        console.warn('chatmo: could not apply accepted outgoing invite:', error);
      }
    }
  }

  // D34 repair pass: complete an interrupted own-half write from the write
  // order. Add order is putMembers then member record, so a member without a
  // valid roster record completes the add; remove order is removeMembers then
  // delete member records, so a roster record without membership completes
  // the removal. Duplicate/legacy TID-keyed records for a friend collapse to
  // the DID-keyed record. Best effort; failures retry on the next sync.
  async function repairOwnHalf(did: string, restored: { lexClient: Client }): Promise<void> {
    let own: OwnHalfEvidence;
    try {
      own = await readOwnHalf(
        restored,
        did,
        undefined,
        (await useProcessReadCaches()) ? { bypassMemo: true } : undefined,
      );
    } catch {
      return;
    }
    if (!own.roster || !own.members) return;
    const rosterFriends = own.roster.filter(isFriendMemberRecord);
    const memberSet = new Set(own.members);
    const rosterSubjects = new Set(rosterFriends.map((record) => record.subject));
    const missingRecords = own.members.filter(
      (memberDid) =>
        memberDid !== did &&
        !rosterSubjects.has(memberDid) &&
        /^did:[a-z][a-z0-9]*:[A-Za-z0-9._:%-]+$/.test(memberDid) &&
        memberDid.length <= 2048,
    );
    const staleSubjects = new Set(
      rosterFriends
        .filter((record) => !memberSet.has(record.subject))
        .map((record) => record.subject),
    );
    const duplicateSubjects = new Set(
      [...rosterSubjects].filter(
        (subject) =>
          memberSet.has(subject) &&
          rosterFriends.filter((record) => record.subject === subject).length > 1,
      ),
    );
    if (missingRecords.length === 0 && staleSubjects.size === 0 && duplicateSubjects.size === 0) {
      return;
    }
    const space = spaceFromLexClient(restored.lexClient, did);
    for (const memberDid of missingRecords) {
      try {
        await space.put(
          member.build({
            subject: memberDid as never,
            role: 'friend',
            addedAt: new Date().toISOString() as never,
          }),
          { rkey: memberDid as never },
        );
        invalidateMutualCache(did, memberDid);
        invalidateViewerReadCaches(did);
        invalidateViewerReadCaches(memberDid);
      } catch (error) {
        console.warn('chatmo: could not repair missing friend roster record:', error);
      }
    }
    if (staleSubjects.size > 0 || duplicateSubjects.size > 0) {
      try {
        const bySubject = new Map<string, { rkey: string; keyedByDid: boolean }[]>();
        for await (const r of space.listAll(member.$type, { repo: did as Did })) {
          if (!r.valid) continue;
          const decoded = decodeMemberRecord(r.value);
          if (!decoded) continue;
          if (!staleSubjects.has(decoded.did) && !duplicateSubjects.has(decoded.did)) continue;
          const entries = bySubject.get(decoded.did) ?? [];
          entries.push({ rkey: r.rkey, keyedByDid: r.rkey === decoded.did });
          bySubject.set(decoded.did, entries);
        }
        for (const [subject, entries] of bySubject) {
          const keep = staleSubjects.has(subject)
            ? null
            : (entries.find((entry) => entry.keyedByDid) ?? entries[0] ?? null);
          for (const entry of entries) {
            if (keep && entry.rkey === keep.rkey) continue;
            await space.delete(member.$type, { rkey: entry.rkey });
          }
          invalidateMutualCache(did, subject);
          invalidateViewerReadCaches(did);
          invalidateViewerReadCaches(subject);
        }
      } catch (error) {
        console.warn('chatmo: could not repair stale friend roster records:', error);
      }
    }
  }

  // Signed-in friend reconciliation: own-half repair, legacy drain, accepted
  // outgoing own-half writes. Never touches another member's session.
  async function reconcileOwnFriendChanges(
    did: string,
    options: { forceRepair?: boolean } = {},
  ): Promise<Awaited<ReturnType<typeof restoreSessionFor>>> {
    const key = options.forceRepair ? 'reconcile:force' : 'reconcile';
    return memoizeRequest(serviceScope, did, key, () =>
      reconcileOwnFriendChangesUncached(did, options),
    );
  }

  async function reconcileOwnFriendChangesUncached(
    did: string,
    options: { forceRepair?: boolean } = {},
  ): Promise<Awaited<ReturnType<typeof restoreSessionFor>>> {
    return perfSpan('friend.reconciliation', async () => {
      perfCounter('friend.reconciliation');
      const nowMs = clock();
      const restored = await restoreSessionFor(did).catch((error: unknown) => {
        console.warn('chatmo: could not restore friend session:', error);
        return null;
      });
      importLegacyPendingInvites(did, nowMs);
      if (restored) {
        if (options.forceRepair || !repairOwnHalfCooldown.get(did)) {
          try {
            await repairOwnHalf(did, restored);
            repairOwnHalfCooldown.set(did, true, 5 * 60 * 1000);
          } catch (error) {
            console.warn('chatmo: could not repair friend half:', error);
          }
        }
        await drainLegacyPendingMembership(did, restored);
        await migrateLegacyAcceptedFriends(did, restored, nowMs);
        await processAcceptedOutgoingInvites(did, restored);
      }
      return restored;
    });
  }

  async function readOtherHalfDetailed(
    restored: { lexClient: Client },
    otherDid: string,
    viewerDid: string,
  ): Promise<{
    readable: boolean;
    roster: MemberRecordView[] | null;
    denialKind: SpaceAccessErrorKind;
  }> {
    try {
      const otherSpace = spaceFromLexClient(restored.lexClient, otherDid);
      const roster = await readAuthorityRoster(otherSpace, otherDid, viewerDid);
      return { readable: true, roster, denialKind: 'definitive-denial' };
    } catch (error) {
      const classification = classifySpaceAccessError(error);
      return { readable: false, roster: null, denialKind: classification.kind };
    }
  }

  function hasAcceptedInviteWith(did: string, otherDid: string): boolean {
    const fromMe = listAllInvites(did, 'outgoing').some(
      (invite) => invite.status === 'accepted' && invite.inviteeDid === otherDid,
    );
    if (fromMe) return true;
    return listAllInvites(did, 'incoming').some(
      (invite) => invite.status === 'accepted' && invite.inviterDid === otherDid,
    );
  }

  // D34 destructive cleanup: only after a previously verified mutual sees a
  // definitive denial across >=2 syncs and >=24h; accepted-but-never-mutual own
  // halves roll back once the invite TTL has passed with no other half. A
  // pending-half marker set at accept time expires with the claim lease unless
  // acceptance was confirmed; an accepted invite keeps the half until its own
  // retention ends.
  async function maybeCleanupOwnHalf(
    did: string,
    otherDid: string,
    restored: { lexClient: Client },
    nowMs: number,
  ): Promise<void> {
    const obs = getFriendState().get(did, otherDid);
    if (!obs) return;
    const hasGraceEvidence = obs.previouslyVerifiedAt !== null;
    const hasPendingEvidence =
      obs.pendingHalfExpiresAt !== null && nowMs >= obs.pendingHalfExpiresAt;
    if (!hasGraceEvidence && !hasPendingEvidence) return;
    if (!hasGraceEvidence && hasAcceptedInviteWith(did, otherDid)) return;
    const probeKey = `${did}\0${otherDid}`;
    if (ownHalfCleanupProbeCooldown.get(probeKey)) return;
    ownHalfCleanupProbeCooldown.set(probeKey, true, 60_000);
    const other = await readOtherHalfDetailed(restored, otherDid, did);
    if (other.readable && rosterHasSubject(other.roster, did)) return;
    const denialKind: SpaceAccessErrorKind = other.readable
      ? 'definitive-denial'
      : other.denialKind;
    if (denialKind !== 'definitive-denial') return;
    let shouldRemove = false;
    if (hasGraceEvidence) {
      const updated = getFriendState().recordDefinitiveDenial(did, otherDid, nowMs);
      const decision = evaluateOwnHalfCleanup({
        previouslyVerified: true,
        denialKind: 'definitive',
        denialSyncs: updated.denialSyncs,
        firstDeniedAtMs: updated.firstDeniedAt ?? nowMs,
        nowMs,
      });
      shouldRemove = decision.remove;
    } else {
      shouldRemove = true;
    }
    if (!shouldRemove) return;
    try {
      await removeMemberFromOwnSpace(did, restored.lexClient, otherDid);
      // The edge is over from this side (or never became mutual); drop any
      // legacy accepted row for the pair so it cannot resurrect a half.
      getLegacyFriends().deleteAcceptedBetween(did, otherDid);
      getFriendState().clearAfterOwnHalfRemoved(did, otherDid);
      profileCopySynced.delete(`${did}\0${otherDid}`);
      invalidateMutualCache(did, otherDid);
      invalidateFriendReadCaches(did, otherDid);
      invalidateViewerReadCaches(did);
      invalidateViewerReadCaches(otherDid);
    } catch (error) {
      console.warn('chatmo: could not clean up stale own membership half:', error);
    }
  }

  async function resolveInviteTarget(did: string, handleOrDid: string): Promise<string> {
    const input = handleOrDid.trim().replace(/^@/, '');
    if (/^did:[a-z]+:[a-zA-Z0-9._:%-]+$/i.test(input)) return input;
    if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/.test(input)) {
      throw new Error('enter a valid handle or DID');
    }
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    const result = (await restored.lexClient.call(resolveHandle, {
      handle: input as `${string}.${string}`,
    })) as { did?: string };
    if (!result.did) throw new Error('could not resolve that handle');
    return result.did;
  }

  async function getFriendsState(did: string): Promise<FriendsState> {
    perfCounter('friends.viewmodel');
    const processReadCache = await useProcessReadCaches();
    const cacheKey = `${did}\0${epochOf(did)}`;
    const cached = processReadCache ? friendsStateCache.get(cacheKey) : undefined;
    if (cached) {
      perfCounter('friends.cache.hit');
      return cached;
    }
    perfCounter('friends.cache.miss');
    const nowMs = clock();
    let restored: Awaited<ReturnType<typeof restoreSessionFor>> = null;
    try {
      restored = await reconcileOwnFriendChanges(did, { forceRepair: true });    } catch (error) {
      console.warn('chatmo: could not reconcile friend changes:', error);
    }
    const incomingAll = listAllInvites(did, 'incoming');
    const outgoingAll = listAllInvites(did, 'outgoing');
    let verifiedFriendDids: string[] = [];
    if (restored) {
      const ownHalf = await readOwnHalf(restored, did);
      const candidates = candidateMutualDids(ownHalf, did);
      const verifiedPairs = await mapBounded(
        candidates,
        SPACE_READ_CONCURRENCY,
        async (otherDid) => {
          let mutual = false;
          try {
            mutual = (await verifyMutual(did, otherDid, restored)).mutual;
          } catch (error) {
            console.warn('chatmo: could not verify mutual roster:', error);
          }
          if (mutual) {
            getLegacyFriends().deleteAcceptedBetween(did, otherDid);
          } else {
            await maybeCleanupOwnHalf(did, otherDid, restored, nowMs).catch((error: unknown) => {
              console.warn('chatmo: could not evaluate unfriend cleanup:', error);
            });
          }
          return { otherDid, mutual };
        },
      );
      verifiedFriendDids = verifiedPairs
        .filter((result) => result.mutual)
        .map((result) => result.otherDid);
    }
    const friendSet = new Set(verifiedFriendDids);
    const incomingRows = incomingAll.filter(
      (invite) =>
        (invite.status === 'pending' || invite.status === 'accepting') &&
        invite.inviteeDid === did &&
        !friendSet.has(invite.inviterDid),
    );
    const outgoingRows = outgoingAll.filter(
      (invite) =>
        invite.inviterDid === did &&
        (invite.status === 'pending' ||
          invite.status === 'accepting' ||
          invite.status === 'declined') &&
        (!invite.inviteeDid || !friendSet.has(invite.inviteeDid)),
    );
    const allDids = [
      ...new Set([
        ...verifiedFriendDids,
        ...incomingRows.map((invite) => invite.inviterDid),
        ...outgoingRows
          .map((invite) => invite.inviteeDid)
          .filter((value): value is string => Boolean(value)),
      ]),
    ];
    const identities = await getPublicProfiles()
      .lookupMany(allDids)
      .catch(() => new Map());
    async function profileFor(otherDid: string): Promise<PublicProfile | undefined> {
      let spaceProfile: PublicProfile | undefined;
      if (restored) {
        try {
          const space = spaceFromLexClient(restored.lexClient, otherDid);
          const p = await readProfile(space, otherDid as Did);
          if (p) spaceProfile = profileToPublicProfile(p);
        } catch {
          /* fall through to the public identity */
        }
      }
      return mergePublicProfile(spaceProfile, identities.get(otherDid));
    }
    function friendFields(merged: PublicProfile | undefined): Partial<FriendInfo> {
      if (!merged) return {};
      return {
        ...(merged.displayName !== undefined ? { displayName: merged.displayName } : {}),
        ...(merged.avatar !== undefined ? { avatar: { ...merged.avatar } } : {}),
        ...(merged.handle !== undefined ? { handle: merged.handle } : {}),
      };
    }
    const friendProfiles = await mapBounded(
      verifiedFriendDids,
      SPACE_READ_CONCURRENCY,
      (friendDid) => profileFor(friendDid),
    );
    const friendList = verifiedFriendDids.map((friendDid, index) => ({
      did: friendDid,
      ...friendFields(friendProfiles[index]),
    }));
    const inviteFields = (otherDid: string): Partial<FriendInviteInfo> =>
      friendFields(mergePublicProfile(undefined, identities.get(otherDid)));
    const incoming: FriendInviteInfo[] = incomingRows.map((invite) => ({
      did: invite.inviterDid,
      id: invite.id,
      status: invite.status === 'accepting' ? 'accepting' : 'pending',
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
      ...inviteFields(invite.inviterDid),
    }));
    const outgoing: FriendInviteInfo[] = outgoingRows.map((invite) => ({
      did: invite.inviteeDid ?? '',
      id: invite.id,
      requiresSecret: invite.requiresSecret,
      status:
        invite.status === 'accepting'
          ? 'accepting'
          : invite.status === 'declined'
            ? 'declined'
            : 'pending',
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
      ...inviteFields(invite.inviteeDid ?? ''),
    }));
    const result = { friends: friendList, incoming, outgoing };
    if (processReadCache && restored && epochOf(did) === Number(cacheKey.split('\0')[1])) {
      friendsStateCache.set(cacheKey, result, readCacheTtl(10_000));
    }
    return result;
  }

  async function inviteFriend(did: string, handleOrDid: string): Promise<InviteResult> {
    const target = await resolveInviteTarget(did, handleOrDid);
    if (target === did) throw new Error('cannot invite yourself');
    const restored = await reconcileOwnFriendChanges(did).catch(() => null);
    if (restored) {
      const existing = await verifyMutual(did, target, restored).catch(() => null);
      if (existing?.mutual) return { status: 'already_mutual', did: target };
    }
    try {
      getRendezvous().createInvite({ inviterDid: did, inviteeDid: target });
      invalidateFriendReadCaches(did, target);
      invalidateViewerReadCaches(did);
      invalidateViewerReadCaches(target);
    } catch (error) {
      throw friendActionError(error);
    }
    return { status: 'pending', did: target };
  }

  async function acceptInvite(
    did: string,
    inviterDid: string,
    options: AcceptInviteOptions = {},
  ): Promise<void> {
    const nowMs = clock();
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    let id = options.inviteId;
    if (!id) {
      if (!inviterDid) throw new Error('invitation not found or already answered');
      const incoming = listAllInvites(did, 'incoming');
      const found = incoming.find(
        (invite) =>
          invite.inviterDid === inviterDid &&
          invite.inviteeDid === did &&
          (invite.status === 'pending' || invite.status === 'accepting'),
      );
      if (!found) throw new Error('invitation not found or already answered');
      id = found.id;
    }
    let view: InviteView;
    try {
      view = getRendezvous().claimInvite({ id, did, secret: options.secret ?? null });
    } catch (error) {
      throw friendActionError(error);
    }
    if (view.inviterDid === did) throw new Error('cannot accept your own invitation');
    if (inviterDid && view.inviterDid !== inviterDid) {
      throw new Error('invitation not found or already answered');
    }
    if (view.status === 'declined') {
      throw new Error('invitation not found or already answered');
    }
    let hadHalf = false;
    let ownWriteStarted = false;
    let confirmed = view.status === 'accepted';
    const inviteExpiresMs = Date.parse(view.expiresAt);
    const acceptedExpiresAt = Number.isFinite(inviteExpiresMs)
      ? inviteExpiresMs
      : nowMs + getRendezvous().ttlMs;
    try {
      hadHalf = await ownHalfHas(restored, did, view.inviterDid, { bypassMemo: true });
      if (!hadHalf) {
        // Record a pending-half marker that expires with the claim lease before
        // writing: a crash before confirm leaves cleanup evidence, and a later
        // sync rolls the unconfirmed half back once the lease has expired.
        getFriendState().markAcceptedPending(
          did,
          view.inviterDid,
          nowMs + getRendezvous().claimLeaseMs,
        );
        ownWriteStarted = true;
        await addMemberInOwnSpace(did, restored.lexClient, view.inviterDid);
        await syncOwnProfileCopy(did, restored, view.inviterDid);
      }
      if (!confirmed) {
        getRendezvous().confirmInvite({ id: view.id, did });
        confirmed = true;
      }
      if (!hadHalf) {
        // Confirmed: keep the half for the full invite TTL while waiting for
        // the inviter's own half.
        getFriendState().markAcceptedPending(did, view.inviterDid, acceptedExpiresAt);
      }
    } catch (error) {
      const acceptedConcurrently = getRendezvous().isAcceptedFor(view.id, did);
      let rolledBack = false;
      if (ownWriteStarted && !acceptedConcurrently) {
        try {
          await removeMemberFromOwnSpace(did, restored.lexClient, view.inviterDid);
          rolledBack = true;
        } catch (cleanupError) {
          console.warn('chatmo: could not roll back own friend half after accept failure:', cleanupError);
        }
      }
      if (rolledBack) {
        getFriendState().clearAfterOwnHalfRemoved(did, view.inviterDid);
      }
      if (!confirmed && !acceptedConcurrently) {
        try {
          getRendezvous().abortInvite({ id: view.id, did, secret: options.secret ?? null });
        } catch {
          /* claim may already have expired or been resolved */
        }
      }
      invalidateMutualCache(did, view.inviterDid);
      invalidateFriendReadCaches(did, view.inviterDid);
      invalidateViewerReadCaches(did);
      invalidateViewerReadCaches(view.inviterDid);
      throw friendActionError(error);
    }
    invalidateMutualCache(did, view.inviterDid);
    invalidateFriendReadCaches(did, view.inviterDid);
    invalidateViewerReadCaches(did);
    invalidateViewerReadCaches(view.inviterDid);
    try {
      const mutualNow = (await verifyMutual(did, view.inviterDid, restored)).mutual;
      if (!mutualNow) {
        const expires = Date.parse(view.expiresAt);
        getFriendState().markAcceptedPending(
          did,
          view.inviterDid,
          Number.isFinite(expires) ? expires : nowMs + getRendezvous().ttlMs,
        );
      }
    } catch (error) {
      console.warn('chatmo: could not record accepted invite state:', error);
    }
  }

  async function declineInvite(
    did: string,
    inviterDid: string,
    inviteId?: string,
  ): Promise<void> {
    let id = inviteId;
    if (!id) {
      const incoming = listAllInvites(did, 'incoming');
      const found = incoming.find(
        (invite) =>
          invite.inviterDid === inviterDid &&
          invite.inviteeDid === did &&
          (invite.status === 'pending' || invite.status === 'accepting'),
      );
      if (!found) throw new Error('invitation not found or already answered');
      id = found.id;
    }
    try {
      getRendezvous().declineInvite({ id, did });
      invalidateFriendReadCaches(did, inviterDid);
      invalidateViewerReadCaches(did);
      invalidateViewerReadCaches(inviterDid);
    } catch (error) {
      throw friendActionError(error);
    }
  }

  async function cancelInvite(
    did: string,
    inviteeDid: string,
    inviteId?: string,
  ): Promise<void> {
    const outgoing = listAllInvites(did, 'outgoing');
    const row = inviteId
      ? outgoing.find((invite) => invite.id === inviteId)
      : outgoing.find(
          (invite) =>
            invite.inviteeDid === inviteeDid &&
            (invite.status === 'pending' ||
              invite.status === 'accepting' ||
              invite.status === 'declined'),
        );
    if (!row || row.inviterDid !== did) {
      throw new Error('invitation not found or already answered');
    }
    try {
      if (row.status === 'declined') {
        getRendezvous().ackInvite({ id: row.id, did });
        invalidateViewerReadCaches(did);
        invalidateViewerReadCaches(row.inviteeDid ?? inviteeDid);
        return;
      }
      getRendezvous().cancelInvite({ id: row.id, did });
      invalidateViewerReadCaches(did);
      invalidateViewerReadCaches(row.inviteeDid ?? inviteeDid);
      } catch (error) {
      throw friendActionError(error);
    }
  }

  async function unfriend(did: string, friendDid: string): Promise<void> {
    if (did === friendDid) throw new Error('not a mutual');
    const restored = await restoreSessionFor(did);
    if (!restored) throw new Error('sign-in session unavailable');
    const own = await readOwnHalf(restored, did, undefined, { bypassMemo: true });
    const hasRoster = Boolean(own.roster && rosterHasSubject(own.roster, friendDid));
    const hasMembership = Boolean(own.members?.includes(friendDid));
    if (!hasRoster && !hasMembership) throw new Error('not a mutual');
    await removeMemberFromOwnSpace(did, restored.lexClient, friendDid);
    invalidateMutualCache(did, friendDid);
    invalidateFriendReadCaches(did, friendDid);
    invalidateViewerReadCaches(did);
    invalidateViewerReadCaches(friendDid);
    spaceCredentialCache.delete(`${did}\0${personalSpaceUriFor(friendDid)}`);
    spaceCredentialCache.delete(`${friendDid}\0${personalSpaceUriFor(did)}`);
    spaceCredentialCache.delete(`${did}\0${directSpaceUriFor(did, friendDid)}`);
    spaceCredentialCache.delete(`${friendDid}\0${directSpaceUriFor(friendDid, did)}`);
    profileCopySynced.delete(`${did}\0${friendDid}`);
    getLegacyFriends().deleteAcceptedBetween(did, friendDid);
    getFriendState().clearAfterOwnHalfRemoved(did, friendDid);
  }

  function clearInviteViewCaches(did: string): void {
    invalidateViewerReadCaches(did);
    invalidateRequest(
      ({ scope, viewer, key }) =>
        scope === serviceScope && viewer === did && key === 'reconcile:force',
    );
  }

  function clearViewerCaches(did: string): void {
    commentsEpoch += 1;
    invalidateVerifiedOAuthSession(did, oauthScope);
    invalidateViewerReadCaches(did);
    for (const key of [...spaceCredentialCache.keys()]) {
      if (key.startsWith(`${did}\0`)) spaceCredentialCache.delete(key);
    }
  }

  return {
    clearViewerCaches,
    clearInviteViewCaches,
    cleanupExpiredFor,
    listFeed,
    createPost,
    createReply,
    listReplies,
    listThread: listReplies,
    listStories,
    createStory,
    createMedia,
    listMedia,
    putProfile,
    getProfile,
    listProfiles,
    getMemberProfile,
    getHome,
    putHome,
    deleteHome,
    resolveActor,
    createCommunitySpace,
    listMembers,
    getBlob,
    getAvatar,
    getStoryFeed,
    deleteStory,
    createOwnStory,
    listStoryComments,
    createStoryComment,
    getFriendsState,
    inviteFriend,
    acceptInvite,
    declineInvite,
    cancelInvite,
    unfriend,
    sendDirectMessage,
    listDirectThread,
    listDirectThreads,
    deleteDirectMessage,
  };
}

let defaultService: ReturnType<typeof createSpaceService> | undefined;
function service() {
  return (defaultService ??= createSpaceService());
}

export function clearViewerCaches(did: string): void {
  invalidateVerifiedOAuthSession(did);
  for (const key of [...spaceCredentialCache.keys()]) {
    if (key.startsWith(`${did}\0`)) spaceCredentialCache.delete(key);
  }
  service().clearViewerCaches(did);
}


export function clearInviteViewCaches(did: string): void {
  service().clearInviteViewCaches(did);
}

export function listFeed(did: string, opts?: ListOptions) {
  return service().listFeed(did, opts);
}

export function createPost(did: string, text: string) {
  return service().createPost(did, text);
}

export function createReply(did: string, text: string, target: ReplyTarget) {
  return service().createReply(did, text, target);
}

export function listReplies(did: string, rootUri: string) {
  return service().listReplies(did, rootUri);
}

export function listThread(did: string, rootUri: string) {
  return service().listThread(did, rootUri);
}

export function createStory(did: string, image: Uint8Array, mime: string, caption?: string) {
  return service().createStory(did, image, mime, caption);
}

export function listStories(did: string, opts?: ListOptions) {
  return service().listStories(did, opts);
}

export function createMedia(
  did: string,
  uploads: MediaUpload[],
  caption?: string,
  alt?: string[],
) {
  return service().createMedia(did, uploads, caption, alt);
}

export function listMedia(did: string, opts?: ListOptions) {
  return service().listMedia(did, opts);
}

export function putProfile(
  did: string,
  displayName: string,
  bio?: string,
  avatar?: ProfileAvatar | null,
) {
  return service().putProfile(did, displayName, bio, avatar);
}

export function getProfile(did: string, subject?: string) {
  return service().getProfile(did, subject);
}

export function listProfiles(did: string) {
  return service().listProfiles(did);
}

export function getHome(viewerDid: string, subjectDid: string) {
  return service().getHome(viewerDid, subjectDid);
}

export function putHome(did: string, input: HomeWriteInput) {
  return service().putHome(did, input);
}

export function deleteHome(did: string) {
  return service().deleteHome(did);
}

export function createCommunitySpace(did: string) {
  return service().createCommunitySpace(did);
}

export function listMembers(did: string) {
  return service().listMembers(did);
}

export function getBlob(did: string, repo: string, cid: string) {
  return service().getBlob(did, repo, cid);
}
export function getAvatar(viewerDid: string, subjectDid: string) {
  return service().getAvatar(viewerDid, subjectDid);
}
export function getStoryFeed(did: string) {
  return service().getStoryFeed(did);
}

export function createOwnStory(
  did: string,
  image: Uint8Array,
  mime: string,
  caption?: string,
  submissionId?: string,
) {
  return service().createOwnStory(did, image, mime, caption, submissionId);
}

export function listStoryComments(did: string, story: StrongRef) {
  return service().listStoryComments(did, story);
}

export function createStoryComment(
  did: string,
  story: StrongRef,
  text: string,
  submissionId?: string,
) {
  return service().createStoryComment(did, story, text, submissionId);
}

export function getFriendsState(did: string) {
  return service().getFriendsState(did);
}

export function inviteFriend(did: string, handleOrDid: string) {
  return service().inviteFriend(did, handleOrDid);
}

export function acceptInvite(did: string, inviterDid: string) {
  return service().acceptInvite(did, inviterDid);
}

export function declineInvite(did: string, inviterDid: string) {
  return service().declineInvite(did, inviterDid);
}

export function cancelInvite(did: string, inviteeDid: string) {
  return service().cancelInvite(did, inviteeDid);
}

export function unfriend(did: string, friendDid: string) {
  return service().unfriend(did, friendDid);
}

export function sendDirectMessage(
  did: string,
  peerDid: string,
  text: string,
  submissionId?: string,
) {
  return service().sendDirectMessage(did, peerDid, text, submissionId);
}

export function listDirectThread(did: string, peerDid: string) {
  return service().listDirectThread(did, peerDid);
}

export function listDirectThreads(did: string) {
  return service().listDirectThreads(did);
}

export function deleteDirectMessage(did: string, peerDid: string, rkey: string) {
  return service().deleteDirectMessage(did, peerDid, rkey);
}
