// Server-only space work. All credentials stay in this module's scope: pages
// only receive the data they render.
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
  buildSpaceCredentialProvider,
  delegationTokenProviderFor,
  type SpaceCredential,
  type SpaceCredentialProvider,
} from '@atproto/lex-space';
import { createDidResolver, type AtprotoDidResolver } from '@atproto-labs/did-resolver';
import { isExpectedSessionError, type NodeOAuthClient } from '@atproto/oauth-client-node';
import { oauthClient } from './oauth';
import {
  communitySpace,
  media,
  member,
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
} from './story-cleanup';
import {
  collectPerRepo,
  decodeCursor,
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
import { isStorySubmissionId } from './story-submission';
import {
  candidateMutualDids,
  evaluateMutual,
  isFriendMemberRecord,
  type MemberRecordView,
  type MutualEvaluation,
  type OtherHalfEvidence,
  type OwnHalfEvidence,
} from './mutual-rules';
import {
  decodeMediaPayload,
  decodePostPayload,
  decodeProfilePayload,
  decodeStoryCommentPayload,
  decodeStoryPayload,
  encodeMediaPayload,
  encodePostPayload,
  encodeProfilePayload,
  encodeStoryCommentPayload,
} from './payload';
import { FriendStore, friendStore } from './friends';
import {
  buildReplyRef,
  storyRecordUri,
  validateAvatarUpload,
  validateMediaUploads,
  validateStoryUpload,
  type AvatarResult,
  type BlobRefView,
  type Did,
  type FeedItem,
  type FriendInfo,
  type FriendInviteInfo,
  type FriendsState,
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
  type StoryCommentItem,
  type StoryFeedResult,
  type StoryItem,
  type StrongRef,
  type TimelineEntry,
} from './space-view';

export type { Did } from './space-view';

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
  friendStore?: FriendStore;
  // Test seam: open the legacy shared community space for a non-mutual blob.
  openLegacyBlobSpace?: (
    lexClient: Client,
    viewerDid: string,
  ) => Pick<SpaceClient<typeof communitySpace>, 'getBlob'> | null;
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

export function createSpaceService(deps: SpaceServiceDeps = {}): SpaceView {
  const getOAuthClient = deps.getOAuthClient ?? oauthClient;
  const friends = deps.friendStore ?? friendStore();
  let didResolver: AtprotoDidResolver | undefined;
  function getDidResolver(): AtprotoDidResolver | undefined {
    if (deps.didResolver) return deps.didResolver;
    const devPlcUrl = deps.devPlcUrl ?? loadConfig().devPlcUrl;
    if (!devPlcUrl) return undefined;
    didResolver ??= createDidResolver({ plcDirectoryUrl: devPlcUrl, allowHttp: true });
    return didResolver;
  }

  // Public handle + Bluesky profile lookup (issue #76). Bounded TTL cache in
  // public-profiles.ts; derived from the DID document + public PDS record, no
  // OAuth scopes or space access. Failures degrade to the space profile/short
  // DID and never fail a page render.
  let publicProfiles: PublicProfileService | undefined;
  function getPublicProfiles(): PublicProfileService {
    if (deps.publicProfiles) return deps.publicProfiles;
    if (publicProfiles) return publicProfiles;
    const devPlcUrl = deps.devPlcUrl ?? loadConfig().devPlcUrl;
    const resolver = getDidResolver() ?? (didResolver = createDidResolver());
    publicProfiles = createPublicProfileService({
      resolveDid: (subjectDid, options) => resolver.resolve(subjectDid as never, options),
      allowHttp: Boolean(devPlcUrl),
    });
    return publicProfiles;
  }

  const avatarResultCache = new BoundedTtlCache<AvatarResult>(32, () => Date.now());
  const mutualVerificationCache = new BoundedTtlCache<MutualEvaluation>(512, () => Date.now());

  async function openCommunitySpace(did: string) {
    const client = await getOAuthClient();
    const session = await client.restore(did as Did).catch((error: unknown) => {
      // A revoked/expired grant between resolveViewer and this call reads as
      // signed out (no space) instead of surfacing as a 500.
      if (isExpectedSessionError(error)) return null;
      throw error;
    });
    if (!session) return null;
    const lexClient = new Client(session);
    const { spaces } = await lexClient.call(listSpaces, { spaceType: communitySpace.spaceType });
    const ownPrefix = `at:space/${did}/${communitySpace.spaceType}/`;
    const target =
      spaces.find((s) => s.space.startsWith(ownPrefix)) ??
      spaces.find((s) => s.space.includes(communitySpace.spaceType));
    if (!target) return null;
    const space = SpaceClient.openSpace(communitySpace, target.space, {
      agent: lexClient.agent,
      didResolver: getDidResolver(),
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
    for (const repo of writers) {
      const item = await readProfile(space, repo, errors);
      if (item) spaceProfiles.set(repo, profileToPublicProfile(item));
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
    const errors: ListError[] = [];
    const posts = await collectPosts(space, writers, errors);
    const mediaItems = await collectMedia(space, writers, errors);
    const authors = await loadProfileMap(space, writers, errors);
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

  async function putProfile(
    did: string,
    displayName: string,
    bio?: string,
    avatar?: ProfileAvatar,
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
    }
    const record = profile.build({
      updatedAt: new Date().toISOString() as never,
      payload,
      ...(avatarBlob ? { avatar: avatarBlob } : {}),
    });
    return space.put(record, { rkey: 'self' });
  }

  async function readProfile(
    space: SpaceClient<typeof communitySpace>,
    repo: Did,
    errors?: ListError[],
  ): Promise<ProfileItem | null> {
    try {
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
    } catch (error) {
      // A missing profile just yields no records; surface real read failures.
      if (errors) errors.push({ repo, message: toErrorMessage(error) });
    }
    return null;
  }

  async function getProfile(did: string, subject?: string): Promise<ProfileItem | null> {
    const opened = await openCommunitySpace(did);
    if (!opened) return null;
    return readProfile(opened.space, (subject ?? did) as Did);
  }

  async function listProfiles(did: string): Promise<ProfileItem[]> {
    const { opened } = await openForList(did);
    if (!opened) return [];
    const { writers } = await writersForList(opened.space);
    const profiles: ProfileItem[] = [];
    for (const repo of writers) {
      const item = await readProfile(opened.space, repo);
      if (item) profiles.push(item);
    }
    profiles.sort((a, b) => a.did.localeCompare(b.did));
    return profiles;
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

  // Avatar proxy source (issue #76): prefer the member's public Bluesky avatar
  // (fetched by the public profile service), then fall back to their space
  // profile avatar when the viewer is allowed to read that space (self or
  // mutual). Never bypasses membership for space blobs; returns null on any
  // failure so the avatar route answers 404 and the UI shows the initial chip.
  async function getAvatar(viewerDid: string, subjectDid: string): Promise<AvatarResult | null> {
    if (!/^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/.test(subjectDid)) return null;
    const cacheKey = `${viewerDid}\0${subjectDid}`;
    const cached = avatarResultCache.get(cacheKey);
    if (cached) return { ...cached, data: cached.data };

    let result: AvatarResult | null = null;
    try {
      const pub = await getPublicProfiles().getAvatar(subjectDid);
      if (pub) result = { data: pub.data, mimeType: pub.mimeType, version: pub.version };
    } catch {
      result = null;
    }

    if (!result) {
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
    const client = await getOAuthClient();
    let session: Awaited<ReturnType<typeof client.restore>>;
    try {
      session = await client.restore(did as Did);
    } catch (error) {
      if (isExpectedSessionError(error)) return null;
      throw error;
    }
    if (!(await sessionHasCurrentScope(session))) return null;
    return { session, lexClient: new Client(session as never) };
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
        return entry.credential;
      }
      if (entry.pending) return entry.pending;
      const current = entry;
      const renew = Boolean(options.renew || current.credential?.needsRenewal);
      const mint = buildSpaceCredentialProvider({
        didResolver: getDidResolver(),
        delegationTokenProvider: delegationTokenProviderFor(agent),
      });
      const promise = mint(space, { ...options, renew }).then(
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
        didResolver: getDidResolver(),
        credentialProvider: credentialProviderFor(lexClient.agent),
      },
    );
  }

  function invalidateMutualCache(a: string, b: string): void {
    mutualVerificationCache.delete(`${a}\0${b}`);
    mutualVerificationCache.delete(`${b}\0${a}`);
  }

  async function readAuthorityRoster(
    space: SpaceClient<typeof communitySpace>,
    authorityDid: string,
  ): Promise<MemberRecordView[]> {
    const roster: MemberRecordView[] = [];
    for await (const r of space.listAll(member.$type, { repo: authorityDid as Did })) {
      if (!r.valid) continue;
      const decoded = decodeMemberRecord(r.value);
      if (!decoded) continue;
      roster.push({ subject: decoded.did, role: decoded.role, addedAt: decoded.addedAt });
    }
    return roster;
  }

  async function readOwnHalf(
    restored: { lexClient: Client },
    viewerDid: string,
    opened?: { uri: string; space: SpaceClient<typeof communitySpace> },
  ): Promise<OwnHalfEvidence> {
    let roster: MemberRecordView[] | null = null;
    let members: string[] | null = null;
    try {
      const space = opened?.space ?? spaceFromLexClient(restored.lexClient, viewerDid);
      roster = await readAuthorityRoster(space, viewerDid);
    } catch {
      roster = null;
    }
    try {
      const uri = opened?.uri ?? personalSpaceUriFor(viewerDid);
      const manager = await SpaceManager.open(restored.lexClient.agent, uri as SpaceRefString, {
        policies: [MemberspacePolicyManager],
      });
      if (manager instanceof MemberspacePolicyManager) {
        const list: string[] = [];
        for await (const entry of manager.members()) list.push(entry.did);
        members = list;
      }
    } catch {
      members = null;
    }
    return { roster, members };
  }

  async function readOtherHalf(
    restored: { lexClient: Client },
    otherDid: string,
    space?: SpaceClient<typeof communitySpace>,
  ): Promise<OtherHalfEvidence> {
    try {
      const otherSpace = space ?? spaceFromLexClient(restored.lexClient, otherDid);
      const roster = await readAuthorityRoster(otherSpace, otherDid);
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
    const key = `${viewerDid}\0${otherDid}`;
    const cached = mutualVerificationCache.get(key);
    if (cached) return cached;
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
      const other = await readOtherHalf(restored, otherDid);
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
      { didResolver: getDidResolver(), credentialProvider: credentialProviderFor(lexClient.agent) },
    );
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

  function isAuthUnavailableError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const candidate = error as { status?: unknown; error?: unknown; message?: unknown };
    // PDS ScopeMissingError is an HTTP 403 ("Missing required scope ..."), and
    // 401 covers expired/revoked tokens. Either means the stored session lacks
    // current grants and the change should queue until re-consent.
    if (candidate.status === 401 || candidate.status === 403) return true;
    const code = typeof candidate.error === 'string' ? candidate.error.toLowerCase() : '';
    const message = typeof candidate.message === 'string' ? candidate.message : '';
    return (
      [
        'authenticationrequired',
        'expiredtoken',
        'invalidtoken',
        'tokenrevoked',
        'insufficient_scope',
        'insufficientscope',
        'scopemissing',
        'missing_scope',
        'credentialrevoked',
        'invalidcredential',
      ].includes(code) || /missing required scope|insufficient scope|token .*revoked/i.test(message)
    );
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
    const items: StoryItem[] = [];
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
    return items;
  }

  async function getStoryFeed(did: string): Promise<StoryFeedResult> {
    await processPendingFriendChanges(did).catch((error: unknown) => {
      console.warn('chatmo: could not process pending friend changes:', error);
    });
    const errors: ListError[] = [];
    const restored = await restoreSessionFor(did);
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
        await deleteExpiredStories({
          entries: cleanup,
          viewerDid: did,
          now,
          deleteRecord: ({ rkey }) => ownSpace.delete(story.$type, { rkey }),
          warn: (message) => console.warn(message),
        });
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
    const mutuals: StoryItem[] = [];
    for (const mutualDid of mutualDids) {
      try {
        const space = spaceFromLexClient(restored.lexClient, mutualDid);
        const roster = await readAuthorityRoster(space, mutualDid);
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
        if (!evaluation.mutual) continue;
        const raw = await collectOwnerStories(space, mutualDid, now);
        const authors = await authorsForRepository(space, mutualDid);
        mutuals.push(
          ...filterActiveStories(raw, now).map((item) => withAuthor(item, authors)),
        );
      } catch (error) {
        if (!isMembershipNotReadyError(error)) {
          errors.push({ repo: mutualDid, message: toErrorMessage(error) });
        }
      }
    }
    return { own, mutuals: sortEntries(mutuals), errors };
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
    if (!submissionKey) return opened.space.create(record);
    try {
      return await opened.space.create(record, { rkey: submissionKey as never });
    } catch (error) {
      if (!isRecordAlreadyExistsError(error)) throw error;
      return existingStoryWrite();
    }
  }

  // D18 profile sync: copy the member's own-space profile text into their repo
  // inside the space where they interact. Avatars are omitted in the copy.
  async function ensureProfileInSpace(
    lexClient: Client,
    viewerDid: string,
    targetSpace: SpaceClient<typeof communitySpace>,
  ): Promise<void> {
    try {
      const ownSpace = spaceFromLexClient(lexClient, viewerDid);
      const ownProfile = await readProfile(ownSpace, viewerDid as Did);
      if (!ownProfile) return;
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
    } catch (error) {
      console.warn('chatmo: could not copy profile into space:', error);
    }
  }

  async function listStoryComments(
    did: string,
    storyRef: StrongRef,
  ): Promise<ListResult<StoryCommentItem>> {
    const { owner, rkey } = parseStoryRecordUri(storyRef.uri);
    if (did !== owner && !(await verifyMutual(did, owner)).mutual) {
      throw new Error('not a mutual');
    }
    const restored = await restoreSessionFor(did);
    if (!restored) return { items: [], errors: [{ message: 'sign-in session unavailable' }] };
    const space = spaceFromLexClient(restored.lexClient, owner);
    let target;
    try {
      target = await space.get(story.$type, { repo: owner as Did, rkey });
    } catch (error) {
      if (isMembershipNotReadyError(error)) return { items: [], errors: [] };
      throw error;
    }
    if (target.uri !== storyRef.uri) return { items: [], errors: [] };
    if (storyRef.cid && target.cid !== storyRef.cid) return { items: [], errors: [] };
    const nowMs = Date.now();
    if (!(timeValue(target.value.expiresAt) > nowMs)) return { items: [], errors: [] };

    const errors: ListError[] = [];
    const items: StoryCommentItem[] = [];
    const ownExpired: ExpirableStoryEntry[] = [];
    let ownerRoster: MemberRecordView[] = [];
    try {
      ownerRoster = await readAuthorityRoster(space, owner);
    } catch (error) {
      if (!isMembershipNotReadyError(error)) {
        errors.push({ repo: owner, message: toErrorMessage(error) });
      }
    }
    const commenters = Array.from(
      new Set([owner, ...ownerRoster.filter(isFriendMemberRecord).map((record) => record.subject)]),
    );
    const nowIso = new Date(nowMs).toISOString();
    const storyExpiresAt = timeValue(target.value.expiresAt);
    for (const commenter of commenters) {
      try {
        for await (const r of space.listAll(storyComment.$type, { repo: commenter as Did })) {
          if (!r.valid) continue;
          // Opportunistic cleanup: a commenter removes their own expired
          // comments in this space when they still have membership.
          if (commenter === did && isExpiredStory(r.value.expiresAt, nowIso)) {
            ownExpired.push({ repo: commenter, rkey: r.rkey, expiresAt: r.value.expiresAt });
            continue;
          }
          if (r.value.story.uri !== target.uri || r.value.story.cid !== target.cid) continue;
          const commentExpiresAt = timeValue(r.value.expiresAt);
          if (!(commentExpiresAt > nowMs) || commentExpiresAt > storyExpiresAt) continue;
          try {
            const payload = decodeStoryCommentPayload(r.value.payload);
            items.push({
              repo: commenter,
              rkey: r.rkey,
              storyUri: r.value.story.uri,
              text: payload.text,
              createdAt: r.value.createdAt,
              expiresAt: r.value.expiresAt,
              cid: r.cid,
            });
          } catch {
            /* skip malformed payload */
          }
        }
      } catch (error) {
        if (!isMembershipNotReadyError(error)) {
          errors.push({ repo: commenter, message: toErrorMessage(error) });
        }
      }
    }
    if (ownExpired.length > 0) {
      await deleteExpiredStories({
        entries: ownExpired,
        viewerDid: did,
        now: nowIso,
        deleteRecord: ({ rkey }) => space.delete(storyComment.$type, { rkey }),
        warn: (message) => console.warn(message),
      });
    }
    const allAuthors = new Map<string, PublicProfile>();
    const commentersWithItems = new Set(items.map((item) => item.repo));
    await getPublicProfiles()
      .lookupMany([...commentersWithItems])
      .catch(() => {});
    for (const commenter of commentersWithItems) {
      const authors = await authorsForRepository(space, commenter);
      for (const [key, value] of authors) allAuthors.set(key, value);
    }
    const ordered = items
      .sort(
        (a, b) =>
          timeValue(a.createdAt) - timeValue(b.createdAt) ||
          a.repo.localeCompare(b.repo) ||
          a.rkey.localeCompare(b.rkey),
      )
      .map((item) => withAuthor(item, allAuthors));
    return { items: ordered, errors };
  }

  async function createStoryComment(
    did: string,
    storyRef: StrongRef,
    text: string,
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
    } catch {
      throw new Error('story not found');
    }
    if (target.uri !== storyRef.uri) throw new Error('story reference mismatch');
    if (target.cid !== storyRef.cid) throw new Error('story reference mismatch');
    if (!(timeValue(target.value.expiresAt) > Date.now())) throw new Error('story has expired');
    await ensureProfileInSpace(restored.lexClient, did, space);
    return space.create(
      storyComment.build({
        story: { uri: target.uri, cid: target.cid } as never,
        createdAt: new Date().toISOString() as never,
        expiresAt: target.value.expiresAt as never,
        payload,
      }),
    );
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
  }

  async function removeMemberFromOwnSpace(
    ownerDid: string,
    lexClient: Client,
    friendDid: string,
  ): Promise<void> {
    let manager;
    try {
      manager = await SpaceManager.open(
        lexClient.agent,
        personalSpaceUriFor(ownerDid) as SpaceRefString,
        { policies: [MemberspacePolicyManager] },
      );
    } catch (error) {
      if (isSpaceMissingError(error)) return;
      throw error;
    }
    if (!(manager instanceof MemberspacePolicyManager)) {
      throw new Error('space memberspace policy is not supported');
    }
    try {
      await manager.removeMembers([friendDid as never]);
    } catch (error) {
      if (!isSpaceMissingError(error)) throw error;
    }
    const space = spaceFromLexClient(lexClient, ownerDid);
    try {
      for await (const r of space.listAll(member.$type, { repo: ownerDid as Did })) {
        if (r.valid && decodeMemberRecord(r.value)?.did === friendDid) {
          await space.delete(member.$type, { rkey: r.rkey });
        }
      }
    } catch (error) {
      if (!isSpaceMissingError(error)) throw error;
    }
  }

  // D18: when a mutual connection is applied, make sure each member's current
  // profile/self record exists in their repo inside the other's space (text
  // fields only; avatars are not copied). Failures are best-effort so a
  // missing membership (e.g. the other half is queued) does not fail the add.
  async function syncProfilesForMembership(
    ownerDid: string,
    ownerLexClient: Client,
    friendDid: string,
  ): Promise<void> {
    try {
      await ensureProfileInSpace(
        ownerLexClient,
        ownerDid,
        spaceFromLexClient(ownerLexClient, friendDid),
      );
    } catch (error) {
      console.warn('chatmo: could not sync owner profile into friend space:', error);
    }
    try {
      const friendRestored = await restoreSessionFor(friendDid);
      if (!friendRestored) return;
      await ensureProfileInSpace(
        friendRestored.lexClient,
        friendDid,
        spaceFromLexClient(friendRestored.lexClient, ownerDid),
      );
    } catch (error) {
      console.warn('chatmo: could not sync friend profile into owner space:', error);
    }
  }

  // Apply the desired membership state in `ownerDid`'s personal space: add
  // `friendDid` (putMembers + member roster record) or remove them. Returns
  // 'queued' when the owner's session is unavailable/revoked and the caller
  // allowed queueing; otherwise throws (including unsupported PDS errors).
  async function applyDirection(
    ownerDid: string,
    friendDid: string,
    action: 'add' | 'remove',
    options: { allowQueue: boolean; fromQueue?: boolean },
  ): Promise<'applied' | 'queued'> {
    const queue = (): 'queued' => {
      if (!options.fromQueue) friends.queueMembershipChange(ownerDid, friendDid, action);
      return 'queued';
    };
    let restored: Awaited<ReturnType<typeof restoreSessionFor>>;
    try {
      restored = await restoreSessionFor(ownerDid);
    } catch (error) {
      if (options.allowQueue) return queue();
      throw error;
    }
    if (!restored) {
      if (options.allowQueue) return queue();
      throw new Error('sign-in session unavailable');
    }
    try {
      if (action === 'add') {
        await addMemberInOwnSpace(ownerDid, restored.lexClient, friendDid);
        await syncProfilesForMembership(ownerDid, restored.lexClient, friendDid);
      } else {
        await removeMemberFromOwnSpace(ownerDid, restored.lexClient, friendDid);
      }
      invalidateMutualCache(ownerDid, friendDid);
      friends.clearMembershipChange(ownerDid, friendDid);
      return 'applied';
    } catch (error) {
      if (options.allowQueue && isAuthUnavailableError(error)) return queue();
      throw error;
    }
  }

  async function completeAcceptedPair(inviteeDid: string, inviterDid: string): Promise<void> {
    // Pre-queue both desired membership adds before any write. If the process
    // dies (or a write throws unexpectedly) after the DB transition, the queue
    // still carries the accepted edge's membership work for the next visit.
    friends.queueMembershipChange(inviteeDid, inviterDid, 'add');
    friends.queueMembershipChange(inviterDid, inviteeDid, 'add');
    try {
      // Invitee (acting now) adds inviter to the invitee's personal space;
      // inviter's stored session adds invitee to the inviter's space.
      await applyDirection(inviteeDid, inviterDid, 'add', { allowQueue: true, fromQueue: true });
      await applyDirection(inviterDid, inviteeDid, 'add', { allowQueue: true, fromQueue: true });
    } catch (error) {
      // Best-effort rollback so a friend whose PDS does not support spaces or
      // memberspaces gets a clear error instead of a half-applied handshake.
      // Only thrown errors reach here (unavailable sessions queue and return).
      await applyDirection(inviteeDid, inviterDid, 'remove', { allowQueue: false }).catch(
        (cleanupError: unknown) => {
          console.warn('chatmo: could not roll back invitee membership after accept failure:', cleanupError);
        },
      );
      await applyDirection(inviterDid, inviteeDid, 'remove', { allowQueue: false }).catch(
        (cleanupError: unknown) => {
          console.warn('chatmo: could not roll back inviter membership after accept failure:', cleanupError);
        },
      );
      friends.clearMembershipChange(inviteeDid, inviterDid);
      friends.clearMembershipChange(inviterDid, inviteeDid);
      friends.revertAccept(inviteeDid, inviterDid);
      throw error;
    }
  }

  async function processPendingFriendChanges(ownerDid: string): Promise<void> {
    for (const change of friends.listPendingChanges(ownerDid)) {
      try {
        await applyDirection(ownerDid, change.friendDid, change.action, {
          allowQueue: true,
          fromQueue: true,
        });
      } catch (error) {
        console.warn('chatmo: could not apply queued membership change:', error);
      }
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
    await processPendingFriendChanges(did).catch((error: unknown) => {
      console.warn('chatmo: could not process pending friend changes:', error);
    });
    const rows = friends.listState(did);
    const restored = await restoreSessionFor(did);
    let verifiedFriendDids: string[] = [];
    if (restored) {
      const ownHalf = await readOwnHalf(restored, did);
      const candidates = candidateMutualDids(ownHalf, did);
      const checks = await Promise.all(
        candidates.map(async (otherDid) => {
          try {
            const result = await verifyMutual(did, otherDid, restored);
            return result.mutual ? otherDid : null;
          } catch (error) {
            console.warn('chatmo: could not verify mutual roster:', error);
            return null;
          }
        }),
      );
      verifiedFriendDids = checks.filter((otherDid): otherDid is string => otherDid !== null);
    }
    const allDids = [
      ...new Set([
        ...verifiedFriendDids,
        ...rows.incoming.map((edge) => edge.did),
        ...rows.outgoing.map((edge) => edge.did),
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
    const friendList: FriendInfo[] = [];
    for (const friendDid of verifiedFriendDids) {
      friendList.push({ did: friendDid, ...friendFields(await profileFor(friendDid)) });
    }
    const inviteFields = (otherDid: string): Partial<FriendInviteInfo> =>
      friendFields(mergePublicProfile(undefined, identities.get(otherDid)));
    const incoming: FriendInviteInfo[] = rows.incoming.map((edge) => ({
      did: edge.did,
      createdAt: new Date(edge.createdAt).toISOString(),
      ...inviteFields(edge.did),
    }));
    const outgoing: FriendInviteInfo[] = rows.outgoing.map((edge) => ({
      did: edge.did,
      createdAt: new Date(edge.createdAt).toISOString(),
      ...inviteFields(edge.did),
    }));
    return { friends: friendList, incoming, outgoing };
  }

  async function inviteFriend(did: string, handleOrDid: string): Promise<InviteResult> {
    const target = await resolveInviteTarget(did, handleOrDid);
    if (target === did) throw new Error('cannot invite yourself');
    const status = friends.invite(did, target);
    if (status === 'accepted') {
      // Cross-invite collapse: the existing pending invite was from `target`
      // to `did`, now accepted by both sides agreeing.
      await completeAcceptedPair(did, target);
      return { status: 'accepted', did: target };
    }
    return { status, did: target };
  }

  async function acceptInvite(did: string, inviterDid: string): Promise<void> {
    if (did === inviterDid) throw new Error('cannot accept your own invitation');
    const accepted = friends.accept(did, inviterDid);
    if (!accepted) throw new Error('invitation not found or already answered');
    await completeAcceptedPair(did, inviterDid);
  }

  async function declineInvite(did: string, inviterDid: string): Promise<void> {
    if (!friends.decline(did, inviterDid)) {
      throw new Error('invitation not found or already answered');
    }
  }

  async function cancelInvite(did: string, inviteeDid: string): Promise<void> {
    if (!friends.cancel(did, inviteeDid)) {
      throw new Error('invitation not found or already answered');
    }
  }

  async function unfriend(did: string, friendDid: string): Promise<void> {
    const removed = friends.removeFriend(did, friendDid);
    if (!removed) throw new Error('not a mutual');
    invalidateMutualCache(did, friendDid);
    // Desired-state queue rows are written before either attempt, so a
    // failure/crash on the first side cannot lose the second removal.
    friends.queueMembershipChange(did, friendDid, 'remove');
    friends.queueMembershipChange(friendDid, did, 'remove');
    let firstError: unknown;
    for (const [ownerDid, otherDid] of [
      [did, friendDid],
      [friendDid, did],
    ] as const) {
      try {
        await applyDirection(ownerDid, otherDid, 'remove', {
          allowQueue: true,
          fromQueue: true,
        });
      } catch (error) {
        if (firstError === undefined) firstError = error;
        console.warn('chatmo: membership removal queued after unfriend error:', error);
      }
    }
    if (firstError !== undefined) throw firstError;
  }

  return {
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
    createCommunitySpace,
    listMembers,
    getBlob,
    getAvatar,
    getStoryFeed,
    createOwnStory,
    listStoryComments,
    createStoryComment,
    getFriendsState,
    inviteFriend,
    acceptInvite,
    declineInvite,
    cancelInvite,
    unfriend,
  };
}

let defaultService: ReturnType<typeof createSpaceService> | undefined;
function service() {
  return (defaultService ??= createSpaceService());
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
  avatar?: ProfileAvatar,
) {
  return service().putProfile(did, displayName, bio, avatar);
}

export function getProfile(did: string, subject?: string) {
  return service().getProfile(did, subject);
}

export function listProfiles(did: string) {
  return service().listProfiles(did);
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

export function createStoryComment(did: string, story: StrongRef, text: string) {
  return service().createStoryComment(did, story, text);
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
