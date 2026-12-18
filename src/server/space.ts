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
import type { NodeOAuthClient } from '@atproto/oauth-client-node';
import { oauthClient } from './oauth';
import { communitySpace, media, post, profile, story } from './lexicons';
import { loadConfig } from './config';
import { filterActiveStories, sortFeed } from './feed';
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
  type MediaItem,
  type MediaUpload,
  type ProfileAvatar,
  type ProfileItem,
  type ReplyItem,
  type ReplyTarget,
  type SpaceMember,
  type SpaceView,
  type StrongRef,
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
    const session = await client.restore(did as Did);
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

  async function listFeed(did: string, limit = 50) {
    const opened = await openCommunitySpace(did);
    if (!opened) return [];
    const { space } = opened;
    const writers = await collectWriters(space);
    const items: { repo: Did; rkey: string; text: string; createdAt: string }[] = [];
    for (const repo of writers) {
      try {
        for await (const r of space.listAll(post.$type, { repo })) {
          if (!r.valid) continue;
          try {
            const payload = decodePostPayload(r.value.payload);
            items.push({ repo, rkey: r.rkey, text: payload.text, createdAt: r.value.createdAt });
          } catch {
            /* skip records whose payload does not decode */
          }
        }
      } catch { /* a repo without records in this collection */ }
    }
    return sortFeed(items, limit);
  }

  async function createPost(did: string, text: string) {
    const payload = encodePostPayload({ text });
    const opened = await openCommunitySpace(did);
    if (!opened) throw new Error('no community space');
    const { space } = opened;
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
    const opened = await openCommunitySpace(did);
    if (!opened) return [];
    const { space } = opened;
    const writers = await collectWriters(space);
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

  async function listStories(did: string) {
    const opened = await openCommunitySpace(did);
    if (!opened) return [];
    const { space } = opened;
    const writers = await collectWriters(space);
    const now = new Date().toISOString();
    const active: { repo: Did; rkey: string; text?: string; image: BlobRefView; expiresAt: string }[] = [];
    for (const repo of writers) {
      try {
        for await (const r of space.listAll(story.$type, { repo })) {
          if (!r.valid) continue;
          try {
            const payload = decodeStoryPayload(r.value.payload);
            active.push({
              repo,
              rkey: r.rkey,
              text: payload.text,
              image: toBlobRefView(r.value.image),
              expiresAt: r.value.expiresAt,
            });
          } catch {
            /* skip records whose payload does not decode */
          }
        }
      } catch { /* ignore */ }
    }
    return filterActiveStories(active, now);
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

  async function listMedia(did: string, limit = 50): Promise<MediaItem[]> {
    const opened = await openCommunitySpace(did);
    if (!opened) return [];
    const { space } = opened;
    const writers = await collectWriters(space);
    const items: MediaItem[] = [];
    for (const repo of writers) {
      try {
        for await (const r of space.listAll(media.$type, { repo })) {
          if (!r.valid) continue;
          try {
            const decoded = decodeMediaPayload(r.value.payload, r.value.blobs.length);
            items.push({
              repo,
              rkey: r.rkey,
              blobs: r.value.blobs.map(toBlobRefView),
              ...(decoded.caption !== undefined ? { caption: decoded.caption } : {}),
              ...(decoded.alt !== undefined ? { alt: decoded.alt } : {}),
              createdAt: r.value.createdAt,
            });
          } catch {
            /* skip records whose payload does not decode */
          }
        }
      } catch { /* ignore */ }
    }
    return sortFeed(items, limit);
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
    } catch { /* no profile record in this repo */ }
    return null;
  }

  async function getProfile(did: string, subject?: string): Promise<ProfileItem | null> {
    const opened = await openCommunitySpace(did);
    if (!opened) return null;
    return readProfile(opened.space, (subject ?? did) as Did);
  }

  async function listProfiles(did: string): Promise<ProfileItem[]> {
    const opened = await openCommunitySpace(did);
    if (!opened) return [];
    const writers = await collectWriters(opened.space);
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

  // The writer set is readable by any member with a space credential, unlike
  // the authority-only memberspace policy listing. It omits read-only members
  // and cannot tell their grants, so each writer is reported as read+write.
  async function listMembers(did: string): Promise<SpaceMember[]> {
    const opened = await openCommunitySpace(did);
    if (!opened) return [];
    const { space } = opened;
    const members: SpaceMember[] = [];
    for await (const w of space.writers()) {
      if (w.$type === 'com.atproto.space.defs#repoWrite') {
        members.push({ did: w.repo, read: true, write: true });
      }
    }
    members.sort((a, b) => a.did.localeCompare(b.did));
    return members;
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

export function listFeed(did: string, limit = 50) {
  return service().listFeed(did, limit);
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

export function listStories(did: string) {
  return service().listStories(did);
}

export function createMedia(
  did: string,
  uploads: MediaUpload[],
  caption?: string,
  alt?: string[],
) {
  return service().createMedia(did, uploads, caption, alt);
}

export function listMedia(did: string, limit = 50) {
  return service().listMedia(did, limit);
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
