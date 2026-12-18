// Server-only space work. All credentials stay in this module's scope: pages
// only receive the data they render.
import {
  Client,
  getBlobCidString,
  getBlobMime,
  getBlobSize,
  type BlobRef,
} from '@atproto/lex';
import { SpaceClient, listSpaces } from '@atproto/lex-space';
import { createDidResolver, type AtprotoDidResolver } from '@atproto-labs/did-resolver';
import { isExpectedSessionError, type NodeOAuthClient } from '@atproto/oauth-client-node';
import { oauthClient } from './oauth';
import { communitySpace, media, member, post, profile, story } from './lexicons';
import { loadConfig } from './config';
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
  buildProfileMap,
  collectPerRepo,
  decodeCursor,
  mergeTimeline,
  toListResult,
  withAuthor,
} from './list';
import {
  decodeMediaPayload,
  decodePostPayload,
  decodeProfilePayload,
  decodeStoryPayload,
  encodeMediaPayload,
  encodePostPayload,
  encodeProfilePayload,
} from './payload';
import {
  buildReplyRef,
  validateAvatarUpload,
  validateMediaUploads,
  validateStoryUpload,
  type BlobRefView,
  type Did,
  type FeedItem,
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
  type StoryItem,
  type StrongRef,
  type TimelineEntry,
} from './space-view';

export type { Did } from './space-view';

export interface SpaceServiceDeps {
  getOAuthClient?: () => Promise<Pick<NodeOAuthClient, 'restore'>>;
  devPlcUrl?: string;
  didResolver?: AtprotoDidResolver;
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

export function createSpaceService(deps: SpaceServiceDeps = {}): SpaceView {
  const getOAuthClient = deps.getOAuthClient ?? oauthClient;
  let didResolver: AtprotoDidResolver | undefined;
  function getDidResolver(): AtprotoDidResolver | undefined {
    if (deps.didResolver) return deps.didResolver;
    const devPlcUrl = deps.devPlcUrl ?? loadConfig().devPlcUrl;
    if (!devPlcUrl) return undefined;
    didResolver ??= createDidResolver({ plcDirectoryUrl: devPlcUrl, allowHttp: true });
    return didResolver;
  }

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
    const target = spaces.find((s) => s.space.includes(communitySpace.spaceType));
    if (!target) return null;
    const space = SpaceClient.openSpace(communitySpace, target.space, {
      agent: lexClient.agent,
      didResolver: getDidResolver(),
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

  // The roster is the space authority's com.yapchat.member records in the
  // space. Role comes from the record; write capability from the writer set,
  // when readable. A legitimately empty roster is not an error; a failed
  // roster read is reported separately so writes can fail closed.
  async function readRoster(
    space: SpaceClient<typeof communitySpace>,
  ): Promise<RosterReadResult> {
    let writers: Did[] = [];
    try {
      writers = await collectWriters(space);
    } catch {
      /* writer set unavailable; roster entries still list as read-only */
    }
    const records: RosterRecord[] = [];
    try {
      for await (const r of space.listAll(member.$type, { repo: space.ref.spaceDid })) {
        if (!r.valid) continue;
        const decoded = decodeMemberRecord(r.value);
        if (decoded) records.push(decoded);
      }
    } catch (error) {
      console.warn('yapchat: could not read community roster:', error);
      return { roster: [], failed: true };
    }
    return { roster: buildMemberRoster(records, writers), failed: false };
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
  // reading as listProfiles.
  async function loadProfileMap(
    space: SpaceClient<typeof communitySpace>,
    writers: readonly Did[],
    errors: ListError[] = [],
  ): Promise<Map<string, PublicProfile>> {
    const profiles: ProfileItem[] = [];
    for (const repo of writers) {
      const item = await readProfile(space, repo, errors);
      if (item) profiles.push(item);
    }
    return buildProfileMap(profiles);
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
    const client = await getOAuthClient();
    const session = await client.restore(did as Did);
    const lexClient = new Client(session);
    const { spaces } = await lexClient.call(listSpaces, { spaceType: communitySpace.spaceType });
    const existing = spaces.find((s) => s.space.includes(communitySpace.spaceType));
    if (existing) return existing.space;
    const { memberspace } = await import('@atproto/lex-space');
    const space = await SpaceClient.createSpace(lexClient.agent, communitySpace, {
      policy: memberspace.policy.$build({}),
    });
    return space.uri;
  }

  // The roster is read from the authority's com.yapchat.member records. If
  // there is no space or no roster to read, return an empty list.
  async function listMembers(did: string): Promise<SpaceMember[]> {
    const { opened } = await openForList(did);
    if (!opened) return [];
    const { roster } = await readRoster(opened.space);
    return roster;
  }

  async function getBlob(did: string, repo: string, cid: string) {
    const opened = await openCommunitySpace(did);
    if (!opened) return null;
    const { space } = opened;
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
      throw error;
    }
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
