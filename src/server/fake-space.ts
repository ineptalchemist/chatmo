// In-memory SpaceView backed by fixtures/*.json. Development only: selected
// when YAPCHAT_DATA=fake under `astro dev`; never reachable in a build.
import { readFileSync } from 'node:fs';
import {
  buildReplyRef,
  validateAvatarUpload,
  validateMediaUploads,
  validateStoryUpload,
  type FeedItem,
  type MediaItem,
  type ProfileItem,
  type ReplyItem,
  type ReplyRef,
  type ReplyTarget,
  type SpaceMember,
  type SpaceView,
  type SpaceWriteOutput,
  type StoryItem,
  type StrongRef,
} from './space-view';
import {
  decodeMediaPayload,
  decodePostPayload,
  decodeProfilePayload,
  decodeStoryPayload,
  encodeMediaPayload,
  encodePostPayload,
  encodeProfilePayload,
} from './payload';
import { sortFeed } from './feed';

interface SpaceFixture {
  viewerDid: string;
  communitySpace: string;
}

function readFixture<T>(name: string): T {
  const url = new URL(`../../fixtures/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as T;
}

const spaceFixture = readFixture<SpaceFixture>('space.json');
const feedFixture = readFixture<{ posts: FeedItem[] }>('feed.json');
const storyFixture = readFixture<{ stories: StoryItem[] }>('stories.json');
const memberFixture = readFixture<{ members: SpaceMember[] }>('members.json');
const mediaFixture = readFixture<{ media: MediaItem[] }>('media.json');
const profileFixture = readFixture<{ profiles: ProfileItem[] }>('profiles.json');

export const fakeViewerDid = spaceFixture.viewerDid;

const posts: FeedItem[] = feedFixture.posts.map((p) => ({ ...p }));
const stories: StoryItem[] = storyFixture.stories.map((s) => ({ ...s }));
const members: SpaceMember[] = memberFixture.members.map((m) => ({ ...m }));
const media: MediaItem[] = mediaFixture.media.map((m) => ({ ...m }));
const profiles: ProfileItem[] = profileFixture.profiles.map((p) => ({ ...p }));
let communitySpace = spaceFixture.communitySpace;
let postSeq = 0;
let storySeq = 0;
let mediaSeq = 0;

function fakeWrite(collection: string, did: string, rkey: string): SpaceWriteOutput {
  return {
    uri: `at://${did}/${collection}/${rkey}`,
    cid: `bafybeifake${did.length}${rkey}`,
    validationStatus: 'valid',
  };
}

function fakeCidFor(uri: string): string {
  return `bafybeifake${uri.replace(/[^a-zA-Z0-9]/g, '').slice(-24)}`;
}

function postUri(item: Pick<FeedItem, 'repo' | 'rkey'>): string {
  return `at://${item.repo}/com.yapchat.post/${item.rkey}`;
}

function cloneReply(reply: ReplyRef): ReplyRef {
  return {
    root: { ...reply.root },
    parent: { ...reply.parent },
  };
}

function clonePost(item: FeedItem): FeedItem {
  return item.reply ? { ...item, reply: cloneReply(item.reply) } : { ...item };
}

function cloneProfile(profile: ProfileItem): ProfileItem {
  return { ...profile };
}

function cloneMedia(item: MediaItem): MediaItem {
  return {
    ...item,
    blobs: item.blobs.map((blob) =>
      blob && typeof blob === 'object' ? { ...(blob as Record<string, unknown>) } : blob,
    ),
    ...(item.alt ? { alt: [...item.alt] } : {}),
  };
}

function resolveReplyTarget(target: ReplyTarget): { parent: StrongRef; root: StrongRef } {
  const targetUri = typeof target === 'string' ? target : target.uri;
  const record = posts.find((p) => postUri(p) === targetUri);
  if (!record) throw new Error(`reply target not found: ${targetUri}`);
  const parent: StrongRef =
    typeof target === 'string'
      ? { uri: targetUri, cid: record.cid ?? fakeCidFor(targetUri) }
      : { uri: target.uri, cid: record.cid ?? target.cid };
  const reply = buildReplyRef(parent, record?.reply);
  return { parent: reply.parent, root: reply.root };
}

async function createReply(did: string, text: string, target: ReplyTarget) {
  const payload = encodePostPayload({ text });
  const cleaned = decodePostPayload(payload);
  const { root, parent } = resolveReplyTarget(target);
  const rkey = `fakepost${++postSeq}`;
  const out = fakeWrite('com.yapchat.post', did, rkey);
  posts.push({
    repo: did,
    rkey,
    text: cleaned.text,
    createdAt: new Date().toISOString(),
    cid: out.cid,
    reply: { root, parent },
  });
  return out;
}

async function listReplies(_did: string, rootUri: string): Promise<ReplyItem[]> {
  return posts
    .filter((p): p is ReplyItem => p.reply?.root.uri === rootUri)
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.rkey.localeCompare(b.rkey))
    .map((p) => clonePost(p) as ReplyItem);
}

export const fakeSpaceView: SpaceView = {
  async listFeed(_did, limit = 50) {
    return sortFeed(posts, limit).map(clonePost);
  },

  async createPost(did, text) {
    const cleaned = decodePostPayload(encodePostPayload({ text }));
    const rkey = `fakepost${++postSeq}`;
    const out = fakeWrite('com.yapchat.post', did, rkey);
    posts.push({ repo: did, rkey, text: cleaned.text, createdAt: new Date().toISOString(), cid: out.cid });
    return out;
  },

  createReply,

  listReplies,

  async listThread(did, rootUri) {
    return listReplies(did, rootUri);
  },

  async listStories() {
    const now = new Date().toISOString();
    return stories.filter((s) => s.expiresAt > now).map((s) => ({ ...s }));
  },

  async createStory(did, image, mime, caption) {
    const payload = validateStoryUpload(image, mime, caption);
    const cleaned = decodeStoryPayload(payload);
    const rkey = `fakestory${++storySeq}`;
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    stories.push({
      repo: did,
      rkey,
      text: cleaned.text,
      image: {
        $type: 'blob',
        ref: `bafybeifakestory${storySeq}`,
        mimeType: mime,
        size: image.byteLength,
      },
      expiresAt: expires.toISOString(),
    });
    return fakeWrite('com.yapchat.story', did, rkey);
  },

  async createMedia(did, uploads, caption, alt) {
    validateMediaUploads(uploads);
    const payload = encodeMediaPayload({ caption, alt }, uploads.length);
    const decoded = decodeMediaPayload(payload, uploads.length);
    const rkey = `fakemedia${++mediaSeq}`;
    media.push({
      repo: did,
      rkey,
      blobs: uploads.map((upload, index) => ({
        $type: 'blob',
        ref: `bafybeifakemedia${mediaSeq}${index}`,
        mimeType: upload.mime,
        size: upload.data.byteLength,
      })),
      ...(decoded.caption !== undefined ? { caption: decoded.caption } : {}),
      ...(decoded.alt !== undefined ? { alt: decoded.alt } : {}),
      createdAt: new Date().toISOString(),
    });
    return fakeWrite('com.yapchat.media', did, rkey);
  },

  async listMedia(_did, limit = 50) {
    return sortFeed(media, limit).map(cloneMedia);
  },

  async putProfile(did, displayName, bio, avatar) {
    if (avatar) validateAvatarUpload(avatar);
    const payload = encodeProfilePayload({ displayName, bio });
    const decoded = decodeProfilePayload(payload);
    const profile: ProfileItem = {
      did,
      rkey: 'self',
      displayName: decoded.displayName,
      ...(decoded.bio !== undefined ? { bio: decoded.bio } : {}),
      ...(avatar
        ? {
            avatar: {
              $type: 'blob',
              ref: `bafybeifakeavatar${did.length}`,
              mimeType: avatar.mime,
              size: avatar.data.byteLength,
            },
          }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    const index = profiles.findIndex((p) => p.did === did && p.rkey === 'self');
    if (index >= 0) profiles[index] = profile;
    else profiles.push(profile);
    return fakeWrite('com.yapchat.profile', did, 'self');
  },

  async getProfile(_did, subject) {
    const profile = profiles.find((p) => p.did === (subject ?? _did));
    return profile ? cloneProfile(profile) : null;
  },

  async listProfiles() {
    return profiles
      .slice()
      .sort((a, b) => a.did.localeCompare(b.did))
      .map(cloneProfile);
  },

  async createCommunitySpace(did) {
    if (!communitySpace) {
      communitySpace = `at:space/${did}/com.yapchat.community/self`;
    }
    return communitySpace;
  },

  async listMembers() {
    return members.map((m) => ({ ...m }));
  },
};
