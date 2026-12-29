// In-memory SpaceView backed by fixtures/*.json. Development only: selected
// when CHATMO_DATA=fake under `astro dev`; never reachable in a build.
// Tests: fake-viewer.unit.test.ts, fake-social.unit.test.ts, fake-home.unit.test.ts, stories.unit.test.ts, timeline.unit.test.ts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cidForRawHash } from '@atproto/lex';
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
  type BlobRefView,
  type DirectMessageItem,
  type DirectThreadItem,
  type FeedItem,
  type FriendInfo,
  type FriendInviteInfo,
  type HomeItem,
  type HomeWriteInput,
  type MediaItem,
  type ProfileItem,
  type PublicProfile,
  type ReplyItem,
  type ReplyRef,
  type ReplyTarget,
  type SpaceMember,
  type SpaceView,
  type SpaceWriteOutput,
  type StoryCommentItem,
  type StoryItem,
  type StrongRef,
  type TimelineEntry,
} from './space-view';
import {
  directSpaceUriFor,
  directMessageUriFor,
  mergeDirectMessages,
  sortDirectThreads,
} from './space';
import { fakeBlobStore, ownFakeBlob, storeFakeBlob } from './fake-blobs';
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
  type HomePayload,
} from './payload';
import { mergeTimeline, toListResult, withAuthor } from './list';
import { assertAllowlisted } from './members';
import { filterActiveStories } from './feed';
import { deleteExpiredStories } from './story-cleanup';
import { isStorySubmissionId, isSubmissionId } from './story-submission';

interface SpaceFixture {
  viewerDid: string;
  communitySpace: string;
}

function readFixture<T>(name: string): T {
  const url = new URL(`../../fixtures/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as T;
}

// Dev-only fixture-relative timing: a story or comment may carry
// `createdMinutesAgo` / `expiresInMinutes` (or a comment's
// `createdMinutesAgo`) instead of absolute ISO timestamps. fake-space.ts
// resolves them once at module load against this process's clock, so fixture
// stories always start active with varied realistic time-left pills and
// fixture comments always look recent; no fixture date goes stale. Absolute
// `createdAt` / `expiresAt` still work for fixed fixtures.
interface FixtureStory {
  repo: string;
  rkey: string;
  text?: string;
  image: StoryItem['image'];
  createdAt?: string;
  expiresAt?: string;
  createdMinutesAgo?: number;
  expiresInMinutes?: number;
  cid?: string;
}
interface FixtureComment {
  repo: string;
  rkey: string;
  storyRepo: string;
  storyRkey: string;
  text: string;
  createdAt?: string;
  createdMinutesAgo?: number;
}
interface CommentsFixture {
  comments: FixtureComment[];
}
interface FixtureDirectMessage {
  repo: string;
  peer: string;
  rkey: string;
  text: string;
  createdAt?: string;
  createdMinutesAgo?: number;
}
interface MessagesFixture {
  messages: FixtureDirectMessage[];
}

const fixtureNowMs = Date.now();
function fixtureMinutesFromNow(minutes: number): string {
  return new Date(fixtureNowMs + minutes * 60_000).toISOString();
}

const spaceFixture = readFixture<SpaceFixture>('space.json');
const feedFixture = readFixture<{ posts: FeedItem[] }>('feed.json');
const storyFixture = readFixture<{ stories: FixtureStory[] }>('stories.json');
const memberFixture = readFixture<{ members: SpaceMember[] }>('members.json');
const mediaFixture = readFixture<{ media: MediaItem[] }>('media.json');
const profileFixture = readFixture<{ profiles: FixtureProfile[] }>('profiles.json');
interface FixtureProfile extends ProfileItem {
  handle?: string;
}
interface FriendsFixture {
  friends: string[];
  incoming: { did: string; createdAt: string }[];
  outgoing: { did: string; createdAt: string }[];
}
const friendsFixture = readFixture<FriendsFixture>('friends.json');
const commentsFixture = readFixture<CommentsFixture>('comments.json');
const messagesFixture = readFixture<MessagesFixture>('messages.json');
interface FixtureHome {
  did: string;
  rkey: string;
  updatedAt: string;
  payload: HomePayload;
  banner?: BlobRefView;
  photos?: BlobRefView[];
}
const homeFixture = readFixture<{ homes: FixtureHome[] }>('homes.json');

export const fakeViewerDid = spaceFixture.viewerDid;
const fakeAuthorityDid =
  /^at:space\/([^/]+)\//.exec(spaceFixture.communitySpace)?.[1] ?? spaceFixture.viewerDid;

const posts: FeedItem[] = feedFixture.posts.map((p) => ({
  ...p,
  kind: 'post',
  ...(p.cid !== undefined ? {} : { cid: fakeCidFor(postUri(p)) }),
}));
const stories: StoryItem[] = storyFixture.stories.map((s) => {
  const createdAt =
    typeof s.createdMinutesAgo === 'number' ? fixtureMinutesFromNow(-s.createdMinutesAgo) : s.createdAt;
  const expiresAt =
    typeof s.expiresInMinutes === 'number' ? fixtureMinutesFromNow(s.expiresInMinutes) : s.expiresAt;
  if (!createdAt || !expiresAt) {
    throw new Error(`fixture story ${s.repo}/${s.rkey} needs times`);
  }
  return {
    repo: s.repo,
    rkey: s.rkey,
    ...(s.text !== undefined ? { text: s.text } : {}),
    image: s.image,
    createdAt,
    expiresAt,
    uri: storyRecordUri(s.repo, s.rkey),
    cid: s.cid ?? fakeCidFor(storyRecordUri(s.repo, s.rkey)),
  };
});
const members: SpaceMember[] = memberFixture.members.map((m) => ({ ...m }));
const media: MediaItem[] = mediaFixture.media.map((m) => ({
  ...m,
  kind: 'media',
  ...(m.cid !== undefined ? {} : { cid: fakeCidFor(mediaUri(m)) }),
}));
const profiles: FixtureProfile[] = profileFixture.profiles.map((p) => ({ ...p }));
// D42: one fixture home record per member in their own repo (rkey `self`).
const homes = new Map<string, HomeItem>();
for (const item of homeFixture.homes) {
  const payload = decodeHomePayload(encodeHomePayload(item.payload));
  homes.set(item.did, {
    did: item.did,
    rkey: item.rkey,
    updatedAt: item.updatedAt,
    payload,
    ...(item.banner ? { banner: cloneBlob(item.banner) } : {}),
    ...(item.photos ? { photos: item.photos.map(cloneBlob) } : {}),
  });
}

// Fixture blob refs point at the deterministic fake blob store; register each
// fixture repo as an owner so getBlob(repo, cid) resolves its own blobs only.
for (const item of stories) ownFakeBlob(item.repo, item.image.cid);
for (const item of media) for (const blob of item.blobs) ownFakeBlob(item.repo, blob.cid);
for (const item of profiles) if (item.avatar) ownFakeBlob(item.did, item.avatar.cid);
for (const item of homes.values()) {
  if (item.banner) ownFakeBlob(item.did, item.banner.cid);
  for (const blob of item.photos ?? []) ownFakeBlob(item.did, blob.cid);
}

let communitySpace = spaceFixture.communitySpace;
let postSeq = 0;
let storySeq = 0;
let mediaSeq = 0;
let commentSeq = 0;
let directMessageSeq = 0;

interface FakeDirectOutbox {
  authorDid: string;
  peerDid: string;
  /** Memberspace membership: the peer is read-only while this is true. */
  peerRead: boolean;
  messages: DirectMessageItem[];
}

// D39 per-author direct outboxes keyed by the deterministic computed space URI
// (`at:space/<author>/space.chatmo.direct/<pair-key>`).
const directOutboxes = new Map<string, FakeDirectOutbox>();

function ensureDirectOutbox(
  authorDid: string,
  peerDid: string,
  peerRead = true,
): FakeDirectOutbox {
  const key = directSpaceUriFor(authorDid, peerDid);
  let outbox = directOutboxes.get(key);
  if (!outbox) {
    outbox = { authorDid, peerDid, peerRead, messages: [] };
    directOutboxes.set(key, outbox);
  } else if (peerRead) {
    outbox.peerRead = true;
  }
  return outbox;
}

// Memberspace write: only the author writes in their own outbox; a peer write
// is refused.
function writeDirectOutbox(writerDid: string, authorDid: string, peerDid: string): FakeDirectOutbox {
  if (writerDid !== authorDid) throw new Error('direct outbox is read-only for peers');
  return ensureDirectOutbox(authorDid, peerDid);
}

// Memberspace read: the author reads/writes; the peer reads only while a
// member. Missing outbox or missing membership reads as absent (`null`).
function readDirectOutbox(
  viewerDid: string,
  authorDid: string,
  peerDid: string,
): FakeDirectOutbox | null {
  const outbox = directOutboxes.get(directSpaceUriFor(authorDid, peerDid));
  if (!outbox) return null;
  if (viewerDid === authorDid) return outbox;
  if (viewerDid === peerDid && outbox.peerRead) return outbox;
  return null;
}

function repairDirectPeerRead(authorDid: string, peerDid: string): void {
  const outbox = directOutboxes.get(directSpaceUriFor(authorDid, peerDid));
  if (outbox) outbox.peerRead = true;
}

function removeDirectPeer(authorDid: string, peerDid: string): void {
  const outbox = directOutboxes.get(directSpaceUriFor(authorDid, peerDid));
  if (outbox) outbox.peerRead = false;
}

for (const fixtureMessage of messagesFixture.messages) {
  const createdAt =
    typeof fixtureMessage.createdMinutesAgo === 'number'
      ? fixtureMinutesFromNow(-fixtureMessage.createdMinutesAgo)
      : fixtureMessage.createdAt;
  if (!createdAt) {
    throw new Error(`fixture message ${fixtureMessage.repo}/${fixtureMessage.rkey} needs a time`);
  }
  const outbox = ensureDirectOutbox(fixtureMessage.repo, fixtureMessage.peer);
  const uri = directMessageUriFor(fixtureMessage.repo, fixtureMessage.peer, fixtureMessage.rkey);
  outbox.messages.push({
    repo: fixtureMessage.repo,
    rkey: fixtureMessage.rkey,
    text: fixtureMessage.text,
    createdAt,
    uri,
    cid: fakeCidFor(uri),
  });
}

function cloneDirectMessage(item: DirectMessageItem): DirectMessageItem {
  return { ...item };
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

/** Accepted mutual pairs keyed by normalized unordered pair. */
const fakeAcceptedPairs = new Set<string>();
for (const friendDid of friendsFixture.friends) {
  fakeAcceptedPairs.add(pairKey(spaceFixture.viewerDid, friendDid));
}
interface FakePendingInvite {
  inviterDid: string;
  inviteeDid: string;
  createdAt: string;
}
const fakePendingInvites: FakePendingInvite[] = [
  ...friendsFixture.incoming.map((i) => ({
    inviterDid: i.did,
    inviteeDid: spaceFixture.viewerDid,
    createdAt: i.createdAt,
  })),
  ...friendsFixture.outgoing.map((o) => ({
    inviterDid: spaceFixture.viewerDid,
    inviteeDid: o.did,
    createdAt: o.createdAt,
  })),
];

const storyCommentItems: (StoryCommentItem & { ownerDid: string })[] = [];
for (const c of commentsFixture.comments) {
  const target = stories.find((s) => s.repo === c.storyRepo && s.rkey === c.storyRkey);
  if (!target) continue;
  const createdAt =
    typeof c.createdMinutesAgo === 'number'
      ? fixtureMinutesFromNow(-c.createdMinutesAgo)
      : c.createdAt;
  if (!createdAt) throw new Error(`fixture comment ${c.rkey} needs a time`);
  const uri = storyRecordUri(c.storyRepo, c.storyRkey);
  storyCommentItems.push({
    ownerDid: c.storyRepo,
    repo: c.repo,
    rkey: c.rkey,
    storyUri: uri,
    text: c.text,
    createdAt,
    expiresAt: target.expiresAt,
    cid: fakeCidFor(uri + '/comment/' + c.rkey),
  });
}

function cloneComment(item: StoryCommentItem): StoryCommentItem {
  return { ...item };
}

function fakeAcceptedMutuals(did: string): string[] {
  const out: string[] = [];
  for (const key of fakeAcceptedPairs) {
    const [a, b] = key.split('\0');
    if (a === did) out.push(b);
    else if (b === did) out.push(a);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function fakeIsMutual(a: string, b: string): boolean {
  return fakeAcceptedPairs.has(pairKey(a, b));
}

const fakeHandles = new Map<string, string>();
for (const profile of profiles) {
  const handle = profile.handle?.trim().toLowerCase();
  if (handle) {
    fakeHandles.set(handle, profile.did);
    continue;
  }
  const base = profile.displayName?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (base) fakeHandles.set(`${base}.test`, profile.did);
}

// Fake writes get monotonically increasing timestamps so content created during
// a session always sorts newest-first in the merged timeline, even if two
// writes land in the same millisecond or the clock is behind fixture data.
const fixtureTimes = [
  ...posts.map((item) => item.createdAt),
  ...media.map((item) => item.createdAt),
  ...[...directOutboxes.values()].flatMap((outbox) => outbox.messages.map((m) => m.createdAt)),
]
  .map((value) => Date.parse(value))
  .filter((value) => Number.isFinite(value));
let lastWriteMs = fixtureTimes.length > 0 ? Math.max(...fixtureTimes) : 0;

function nextTimestamp(): string {
  const now = Date.now();
  const ms = now > lastWriteMs ? now : lastWriteMs + 1;
  lastWriteMs = ms;
  return new Date(ms).toISOString();
}

function fakeWrite(collection: string, did: string, rkey: string): SpaceWriteOutput {
  return {
    uri: `at://${did}/${collection}/${rkey}`,
    cid: fakeCidFor(`at://${did}/${collection}/${rkey}`),
    validationStatus: 'valid',
  };
}

// Fake records still need valid CIDv1 strings: the same-origin comments API
// validates the strong-ref CID with validateCidString. A shorter/arbitrary
// placeholder makes every lazy comment read fail with 400 in fake mode.
function fakeCidFor(uri: string): string {
  const digest = createHash('sha256').update(uri).digest();
  return cidForRawHash(digest).toString();
}

function postUri(item: Pick<FeedItem, 'repo' | 'rkey'>): string {
  return `at://${item.repo}/space.chatmo.post/${item.rkey}`;
}

function mediaUri(item: Pick<MediaItem, 'repo' | 'rkey'>): string {
  return `at://${item.repo}/space.chatmo.media/${item.rkey}`;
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

function cloneBlob(blob: BlobRefView): BlobRefView {
  return { ...blob };
}

function cloneStory(item: StoryItem): StoryItem {
  return { ...item, image: cloneBlob(item.image) };
}

function cloneProfile(profile: FixtureProfile): FixtureProfile {
  return profile.avatar ? { ...profile, avatar: cloneBlob(profile.avatar) } : { ...profile };
}

function cloneHome(home: HomeItem): HomeItem {
  return {
    ...home,
    payload: {
      ...home.payload,
      ...(home.payload.links ? { links: home.payload.links.map((link) => ({ ...link })) } : {}),
      ...(home.payload.photosAlt ? { photosAlt: [...home.payload.photosAlt] } : {}),
    },
    ...(home.banner ? { banner: cloneBlob(home.banner) } : {}),
    ...(home.photos ? { photos: home.photos.map(cloneBlob) } : {}),
  };
}

function cloneMedia(item: MediaItem): MediaItem {
  return {
    ...item,
    blobs: item.blobs.map(cloneBlob),
    ...(item.alt ? { alt: [...item.alt] } : {}),
  };
}

function publicProfileFor(profile: FixtureProfile | undefined): PublicProfile | undefined {
  if (!profile) return undefined;
  const out: PublicProfile = {
    ...(profile.displayName !== undefined ? { displayName: profile.displayName } : {}),
    ...(profile.bio !== undefined ? { bio: profile.bio } : {}),
    ...(profile.avatar !== undefined ? { avatar: { ...profile.avatar } } : {}),
    ...(profile.handle !== undefined ? { handle: profile.handle } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

function authorMap(): Map<string, PublicProfile> {
  const map = new Map<string, PublicProfile>();
  for (const profile of profiles) {
    const publicProfile = publicProfileFor(profile);
    if (publicProfile) map.set(profile.did, publicProfile);
  }
  return map;
}

function friendFieldsFor(did: string): Partial<FriendInfo> {
  const profile = publicProfileFor(profiles.find((p) => p.did === did));
  if (!profile) return {};
  return {
    ...(profile.displayName !== undefined ? { displayName: profile.displayName } : {}),
    ...(profile.avatar !== undefined ? { avatar: { ...profile.avatar } } : {}),
    ...(profile.handle !== undefined ? { handle: profile.handle } : {}),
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
  assertAllowlisted(members, did, fakeAuthorityDid);
  const { root, parent } = resolveReplyTarget(target);
  const rkey = `fakepost${++postSeq}`;
  const out = fakeWrite('space.chatmo.post', did, rkey);
  posts.push({
    kind: 'post',
    repo: did,
    rkey,
    text: cleaned.text,
    createdAt: nextTimestamp(),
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


function fakeResolveTarget(input: string): string {
  const trimmed = input.trim().replace(/^@/, '');
  if (/^did:[a-z]+:[a-zA-Z0-9._:%-]+$/i.test(trimmed)) return trimmed;
  const resolved = fakeHandles.get(trimmed.toLowerCase());
  if (!resolved) throw new Error('enter a valid handle or DID');
  return resolved;
}

function fakeFindStory(ownerOrUri: string, rkey?: string): StoryItem | undefined {
  if (rkey === undefined) {
    return stories.find((s) => storyRecordUri(s.repo, s.rkey) === ownerOrUri);
  }
  return stories.find((s) => s.repo === ownerOrUri && s.rkey === rkey);
}

function fakeSortStories(items: StoryItem[]): StoryItem[] {
  return items.slice().sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    const va = Number.isNaN(ta) ? -Infinity : ta;
    const vb = Number.isNaN(tb) ? -Infinity : tb;
    if (va !== vb) return vb - va;
    return a.repo.localeCompare(b.repo) || a.rkey.localeCompare(b.rkey);
  });
}

export const fakeSpaceView: SpaceView = {
  async cleanupExpiredFor() {
    const zero = { deleted: 0, failed: 0, errors: [] };
    return { stories: { ...zero }, comments: { ...zero } };
  },
  async listFeed(_did, opts = {}) {
    const authors = authorMap();
    const timeline = mergeTimeline<TimelineEntry>(
      posts.map((p) => withAuthor(clonePost(p), authors)),
      media.map((m) => withAuthor(cloneMedia(m), authors)),
    );
    return toListResult(timeline, opts, []);
  },

  async createPost(did, text) {
    const cleaned = decodePostPayload(encodePostPayload({ text }));
    assertAllowlisted(members, did, fakeAuthorityDid);
    const rkey = `fakepost${++postSeq}`;
    const out = fakeWrite('space.chatmo.post', did, rkey);
    posts.push({
      kind: 'post',
      repo: did,
      rkey,
      text: cleaned.text,
      createdAt: nextTimestamp(),
      cid: out.cid,
    });
    return out;
  },

  createReply,

  listReplies,

  async listThread(did, rootUri) {
    return listReplies(did, rootUri);
  },

  async listStories(did, opts = {}) {
    const now = new Date().toISOString();
    // Same opportunistic cleanup as the real service: expired stories owned by
    // the listing viewer are removed; other repos and active stories remain.
    await deleteExpiredStories({
      entries: stories.slice(),
      viewerDid: did,
      now,
      deleteRecord: ({ repo, rkey }) => {
        const index = stories.findIndex((s) => s.repo === repo && s.rkey === rkey);
        if (index >= 0) stories.splice(index, 1);
      },
      warn: (message) => console.warn(message),
    });
    const authors = authorMap();
    const active = filterActiveStories(stories, now).map((s) =>
      withAuthor(cloneStory(s), authors),
    );
    return toListResult(active, opts, []);
  },

  async createStory(did, image, mime, caption) {
    const payload = validateStoryUpload(image, mime, caption);
    const cleaned = decodeStoryPayload(payload);
    assertAllowlisted(members, did, fakeAuthorityDid);
    const imageRef = await storeFakeBlob(did, image, mime);
    const rkey = `fakestory${++storySeq}`;
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const uri = storyRecordUri(did, rkey);
    const out = fakeWrite('space.chatmo.story', did, rkey);
    stories.push({
      repo: did,
      rkey,
      text: cleaned.text,
      image: imageRef,
      expiresAt: expires.toISOString(),
      createdAt: now.toISOString(),
      cid: out.cid,
      uri,
    });
    return out;
  },

  async createMedia(did, uploads, caption, alt) {
    validateMediaUploads(uploads);
    const payload = encodeMediaPayload({ caption, alt }, uploads.length);
    const decoded = decodeMediaPayload(payload, uploads.length);
    assertAllowlisted(members, did, fakeAuthorityDid);
    const blobs: BlobRefView[] = [];
    for (const upload of uploads) {
      blobs.push(await storeFakeBlob(did, upload.data, upload.mime));
    }
    const rkey = `fakemedia${++mediaSeq}`;
    const out = fakeWrite('space.chatmo.media', did, rkey);
    media.push({
      kind: 'media',
      repo: did,
      rkey,
      blobs,
      ...(decoded.caption !== undefined ? { caption: decoded.caption } : {}),
      ...(decoded.alt !== undefined ? { alt: decoded.alt } : {}),
      createdAt: nextTimestamp(),
      cid: out.cid,
    });
    return out;
  },

  async listMedia(_did, opts = {}) {
    const authors = authorMap();
    const items = media.map((m) => withAuthor(cloneMedia(m), authors));
    return toListResult(items, opts, []);
  },

  async putProfile(did, displayName, bio, avatar) {
    if (avatar) validateAvatarUpload(avatar);
    const payload = encodeProfilePayload({ displayName, bio });
    const decoded = decodeProfilePayload(payload);
    assertAllowlisted(members, did, fakeAuthorityDid);
    const existing = profiles.find((p) => p.did === did && p.rkey === 'self');
    // D42 avatar intent: undefined keeps the current avatar ref, null removes
    // it, an upload replaces it.
    const avatarRef =
      avatar === null
        ? undefined
        : avatar
          ? await storeFakeBlob(did, avatar.data, avatar.mime)
          : existing?.avatar;
    const profile: FixtureProfile = {
      did,
      rkey: 'self',
      displayName: decoded.displayName,
      ...(existing?.handle !== undefined ? { handle: existing.handle } : {}),
      ...(decoded.bio !== undefined ? { bio: decoded.bio } : {}),
      ...(avatarRef ? { avatar: avatarRef } : {}),
      updatedAt: new Date().toISOString(),
    };
    const index = profiles.findIndex((p) => p.did === did && p.rkey === 'self');
    if (index >= 0) profiles[index] = profile;
    else profiles.push(profile);
    return fakeWrite('space.chatmo.profile', did, 'self');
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

  async getMemberProfile(_did, subject) {
    const profile = profiles.find((p) => p.did === (subject ?? _did));
    return publicProfileFor(profile) ?? null;
  },

  async getHome(viewerDid, subjectDid) {
    if (viewerDid !== subjectDid && !fakeIsMutual(viewerDid, subjectDid)) return null;
    const home = homes.get(subjectDid);
    return home && home.rkey === 'self' ? cloneHome(home) : null;
  },

  async putHome(did, input: HomeWriteInput) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new PayloadError('home payload input must be an object');
    }
    const payload = encodeHomePayload(input);
    validateHomeUploads(input);
    const cleaned = decodeHomePayload(payload);
    assertAllowlisted(members, did, fakeAuthorityDid);
    const existing = homes.get(did);
    const existingPhotos = existing?.photos ?? [];
    const photoPlan: ({ keep: BlobRefView } | { upload: { data: Uint8Array; mime: string } })[] = [];
    if (input.photos !== undefined) {
      input.photos.forEach((entry, index) => {
        if (isHomeKeepPhoto(entry)) {
          if (entry.keep >= existingPhotos.length) {
            throw new HomeUploadError(
              'invalid',
              `home photos[${index}].keep index ${entry.keep} is out of range`,
            );
          }
          photoPlan.push({ keep: existingPhotos[entry.keep] as BlobRefView });
        } else {
          photoPlan.push({ upload: entry as { data: Uint8Array; mime: string } });
        }
      });
    }
    const finalPhotoCount =
      input.photos === undefined ? existingPhotos.length : input.photos.length;
    if (cleaned.photosAlt !== undefined && cleaned.photosAlt.length !== finalPhotoCount) {
      throw new PayloadError(
        `payload.home.photosAlt must have one alt string per photo (expected ${finalPhotoCount}, got ${cleaned.photosAlt.length})`,
      );
    }
    let banner = existing?.banner;
    if (input.banner === null) {
      banner = undefined;
    } else if (input.banner !== undefined) {
      banner = await storeFakeBlob(did, input.banner.data, input.banner.mime);
    }
    let photos = existing?.photos;
    if (input.photos !== undefined) {
      const resolved: BlobRefView[] = [];
      for (const item of photoPlan) {
        if ('keep' in item) resolved.push(item.keep);
        else resolved.push(await storeFakeBlob(did, item.upload.data, item.upload.mime));
      }
      photos = resolved;
    }
    homes.set(did, {
      did,
      rkey: 'self',
      updatedAt: nextTimestamp(),
      payload: cleaned,
      ...(banner ? { banner } : {}),
      ...(photos && photos.length > 0 ? { photos } : {}),
    });
    return fakeWrite('space.chatmo.home', did, 'self');
  },

  async deleteHome(did) {
    homes.delete(did);
  },

  async resolveActor(_viewerDid, handleOrDid) {
    const input = String(handleOrDid ?? '')
      .trim()
      .replace(/^@/, '');
    if (/^did:[a-z]+:[a-zA-Z0-9._:%-]+$/i.test(input)) return input;
    if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/.test(input)) return null;
    return fakeHandles.get(input.toLowerCase()) ?? null;
  },

  async createCommunitySpace(did) {
    if (!communitySpace) {
      communitySpace = `at:space/${did}/space.chatmo.community/self`;
    }
    return communitySpace;
  },

  async listMembers() {
    return members.map((m) => ({ ...m }));
  },

  async listStoryComments(did, storyRef) {
    const story = fakeFindStory(storyRef.uri);
    if (!story) return { items: [], errors: [] };
    if (did !== story.repo && !fakeIsMutual(did, story.repo)) throw new Error('not a mutual');
    if (story.uri !== storyRef.uri) return { items: [], errors: [] };
    if (storyRef.cid && story.cid !== storyRef.cid) return { items: [], errors: [] };
    const now = Date.now();
    if (!(Date.parse(story.expiresAt) > now)) return { items: [], errors: [] };
    // Opportunistic cleanup of the viewer's own expired comments in this space.
    for (let i = storyCommentItems.length - 1; i >= 0; i -= 1) {
      const c = storyCommentItems[i];
      if (
        c.ownerDid === story.repo &&
        c.repo === did &&
        !(Date.parse(c.expiresAt) > now)
      ) {
        storyCommentItems.splice(i, 1);
      }
    }
    const authors = authorMap();
    const items = storyCommentItems
      .filter((c) => c.storyUri === storyRef.uri && c.ownerDid === story.repo)
      .filter((c) => c.repo === story.repo || fakeIsMutual(story.repo, c.repo))
      .filter((c) => Date.parse(c.expiresAt) > now)
      .slice()
      .sort(
        (a, b) =>
          Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
          a.repo.localeCompare(b.repo) ||
          a.rkey.localeCompare(b.rkey),
      )
      .map((c) => withAuthor(cloneComment(c), authors));
    return { items, errors: [] };
  },

  async createStoryComment(did, storyRef, text, submissionId) {
    const payload = encodeStoryCommentPayload({ text });
    const cleaned = decodeStoryCommentPayload(payload);
    const story = fakeFindStory(storyRef.uri);
    if (!story) throw new Error('story not found');
    if (story.repo !== did && !fakeIsMutual(did, story.repo)) {
      throw new Error('only mutuals can comment on this story');
    }
    if (storyRef.cid !== story.cid) throw new Error('story reference mismatch');
    if (!(Date.parse(story.expiresAt) > Date.now())) throw new Error('story has expired');
    const submissionKey = isSubmissionId(submissionId) ? submissionId : undefined;
    if (submissionKey) {
      const existing = storyCommentItems.find((item) => item.repo === did && item.rkey === submissionKey);
      if (existing) {
        if (existing.storyUri !== storyRef.uri) throw new MutationConflictError();
        const existingStory = fakeFindStory(existing.storyUri);
        if (existingStory?.cid !== storyRef.cid) throw new MutationConflictError();
        const uri = `at:space/${existing.ownerDid}/space.chatmo.community/self/${did}/space.chatmo.storyComment/${existing.rkey}`;
        return {
          repo: existing.repo,
          rkey: existing.rkey,
          storyUri: existing.storyUri,
          text: existing.text,
          createdAt: existing.createdAt,
          expiresAt: existing.expiresAt,
          uri,
          cid: existing.cid as string,
          replayed: true,
          validationStatus: 'valid',
        };
      }
    }
    const rkey = submissionKey ?? `fakecomment${++commentSeq}`;
    const out = {
      uri: `at:space/${story.repo}/space.chatmo.community/self/${did}/space.chatmo.storyComment/${rkey}`,
      cid: fakeCidFor(`${did}/${rkey}/${Date.now()}`),
      validationStatus: 'valid',
    };
    const item = {
      ownerDid: story.repo,
      repo: did,
      rkey,
      storyUri: story.uri ?? storyRef.uri,
      text: cleaned.text,
      createdAt: nextTimestamp(),
      expiresAt: story.expiresAt,
      cid: out.cid,
    };
    storyCommentItems.push(item);
    return {
      repo: item.repo,
      rkey: item.rkey,
      storyUri: item.storyUri,
      text: item.text,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt,
      uri: out.uri,
      cid: out.cid,
      replayed: false,
      validationStatus: 'valid',
    };
  },

  async getStoryFeed(did) {
    const now = new Date().toISOString();
    await deleteExpiredStories({
      entries: stories.filter((s) => s.repo === did),
      viewerDid: did,
      now,
      deleteRecord: ({ repo, rkey }) => {
        const index = stories.findIndex((s) => s.repo === repo && s.rkey === rkey);
        if (index >= 0) stories.splice(index, 1);
      },
      warn: (message) => console.warn(message),
    });
    const authors = authorMap();
    const active = filterActiveStories(stories, now);
    const own = fakeSortStories(
      active
        .filter((s) => s.repo === did)
        .map((s) => withAuthor(cloneStory(s), authors)),
    );
    const mutualDids = new Set(fakeAcceptedMutuals(did));
    const mutuals = fakeSortStories(
      active
        .filter((s) => s.repo !== did && mutualDids.has(s.repo))
        .map((s) => withAuthor(cloneStory(s), authors)),
    );
    return { own, mutuals, errors: [] };
  },

  async deleteStory(did, rkey) {
    if (typeof rkey !== 'string' || rkey === '.' || rkey === '..' || !/^[A-Za-z0-9._:~-]{1,512}$/.test(rkey)) {
      throw new Error('story rkey is required');
    }
    const storyUri = storyRecordUri(did, rkey);
    for (let i = stories.length - 1; i >= 0; i -= 1) {
      if (stories[i]?.repo === did && stories[i]?.rkey === rkey) stories.splice(i, 1);
    }
    for (let i = storyCommentItems.length - 1; i >= 0; i -= 1) {
      const comment = storyCommentItems[i];
      if (comment?.repo === did && comment.storyUri === storyUri) storyCommentItems.splice(i, 1);
    }
  },

  async createOwnStory(did, image, mime, caption, submissionId) {
    const payload = validateStoryUpload(image, mime, caption);
    const cleaned = decodeStoryPayload(payload);
    const submissionKey = isStorySubmissionId(submissionId) ? submissionId : undefined;
    if (submissionKey) {
      const existing = stories.find((s) => s.repo === did && s.rkey === submissionKey);
      if (existing) {
        const uri = existing.uri ?? storyRecordUri(did, submissionKey);
        return {
          uri,
          cid: existing.cid ?? fakeCidFor(uri),
          validationStatus: 'valid' as const,
        };
      }
    }
    const imageRef = await storeFakeBlob(did, image, mime);
    const rkey = submissionKey ?? `fakestory${++storySeq}`;
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const uri = storyRecordUri(did, rkey);
    const out = { uri, cid: fakeCidFor(uri), validationStatus: 'valid' };
    stories.push({
      repo: did,
      rkey,
      text: cleaned.text,
      image: imageRef,
      expiresAt: expires.toISOString(),
      createdAt: now.toISOString(),
      cid: out.cid,
      uri,
    });
    return out;
  },

  async getFriendsState(did) {
    const friends: FriendInfo[] = fakeAcceptedMutuals(did).map((friendDid) => ({
      did: friendDid,
      ...friendFieldsFor(friendDid),
    }));
    const pendingFields = (otherDid: string): Partial<FriendInviteInfo> =>
      friendFieldsFor(otherDid);
    const incoming: FriendInviteInfo[] = fakePendingInvites
      .filter((i) => i.inviteeDid === did)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.inviterDid.localeCompare(b.inviterDid))
      .map((i) => ({ did: i.inviterDid, createdAt: i.createdAt, ...pendingFields(i.inviterDid) }));
    const outgoing: FriendInviteInfo[] = fakePendingInvites
      .filter((i) => i.inviterDid === did)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.inviteeDid.localeCompare(b.inviteeDid))
      .map((i) => ({ did: i.inviteeDid, createdAt: i.createdAt, ...pendingFields(i.inviteeDid) }));
    return { friends, incoming, outgoing };
  },

  async inviteFriend(did, handleOrDid) {
    const target = fakeResolveTarget(handleOrDid);
    if (target === did) throw new Error('cannot invite yourself');
    if (fakeIsMutual(did, target)) return { status: 'already_mutual', did: target };
    const reverseIndex = fakePendingInvites.findIndex(
      (i) => i.inviterDid === target && i.inviteeDid === did,
    );
    if (reverseIndex >= 0) {
      fakePendingInvites.splice(reverseIndex, 1);
      fakeAcceptedPairs.add(pairKey(did, target));
      repairDirectPeerRead(did, target);
      repairDirectPeerRead(target, did);
      return { status: 'accepted', did: target };
    }
    const existing = fakePendingInvites.find(
      (i) => i.inviterDid === did && i.inviteeDid === target,
    );
    if (existing) return { status: 'pending', did: target };
    fakePendingInvites.push({ inviterDid: did, inviteeDid: target, createdAt: new Date().toISOString() });
    return { status: 'pending', did: target };
  },

  async acceptInvite(did, inviterDid) {
    const index = fakePendingInvites.findIndex(
      (i) => i.inviterDid === inviterDid && i.inviteeDid === did,
    );
    if (index < 0) throw new Error('invitation not found or already answered');
    fakePendingInvites.splice(index, 1);
    fakeAcceptedPairs.add(pairKey(did, inviterDid));
    // Re-friending restores read-only membership on both existing outboxes.
    repairDirectPeerRead(did, inviterDid);
    repairDirectPeerRead(inviterDid, did);
  },

  async declineInvite(did, inviterDid) {
    const index = fakePendingInvites.findIndex(
      (i) => i.inviterDid === inviterDid && i.inviteeDid === did,
    );
    if (index < 0) throw new Error('invitation not found or already answered');
    fakePendingInvites.splice(index, 1);
  },

  async cancelInvite(did, inviteeDid) {
    const index = fakePendingInvites.findIndex(
      (i) => i.inviterDid === did && i.inviteeDid === inviteeDid,
    );
    if (index < 0) throw new Error('invitation not found or already answered');
    fakePendingInvites.splice(index, 1);
  },

  async unfriend(did, friendDid) {
    const key = pairKey(did, friendDid);
    if (!fakeAcceptedPairs.has(key)) throw new Error('not a mutual');
    fakeAcceptedPairs.delete(key);
    // D39 hook: remove the peer from the actor's own direct outbox. The
    // counterpart's outbox keeps its membership until their grace cleanup.
    removeDirectPeer(did, friendDid);
  },

  async sendDirectMessage(did, peerDid, text, submissionId) {
    const payload = encodeMessagePayload({ text });
    const cleaned = decodeMessagePayload(payload);
    if (!fakeIsMutual(did, peerDid)) throw new Error('not a mutual');
    const outbox = writeDirectOutbox(did, did, peerDid);
    const submissionKey = isSubmissionId(submissionId) ? submissionId : undefined;
    if (submissionKey) {
      const existing = outbox.messages.find((item) => item.rkey === submissionKey);
      if (existing) {
        return { ...cloneDirectMessage(existing), cid: existing.cid as string, replayed: true, validationStatus: 'valid' };
      }
    }
    const rkey = submissionKey ?? `fakemessage${++directMessageSeq}`;
    const uri = directMessageUriFor(did, peerDid, rkey);
    const item: DirectMessageItem = {
      repo: did,
      rkey,
      text: cleaned.text,
      createdAt: nextTimestamp(),
      uri,
      cid: fakeCidFor(uri),
    };
    outbox.messages.push(item);
    return { ...cloneDirectMessage(item), cid: item.cid as string, replayed: false, validationStatus: 'valid' };
  },

  async listDirectThread(did, peerDid) {
    if (!fakeIsMutual(did, peerDid)) throw new Error('not a mutual');
    // Re-friend path: opening a thread repairs the viewer's own outbox
    // membership for the peer (best effort, missing-outbox tolerant).
    repairDirectPeerRead(did, peerDid);
    const own = readDirectOutbox(did, did, peerDid);
    const peer = readDirectOutbox(did, peerDid, did);
    return {
      items: mergeDirectMessages(own?.messages ?? [], peer?.messages ?? []).map(
        cloneDirectMessage,
      ),
      errors: [],
    };
  },

  async listDirectThreads(did) {
    const threads: DirectThreadItem[] = [];
    for (const peerDid of fakeAcceptedMutuals(did)) {
      const own = readDirectOutbox(did, did, peerDid);
      const peer = readDirectOutbox(did, peerDid, did);
      const messages = mergeDirectMessages(own?.messages ?? [], peer?.messages ?? []).map(
        cloneDirectMessage,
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
    return { items: sortDirectThreads(threads), errors: [] };
  },

  async deleteDirectMessage(did, peerDid, rkey) {
    // Only the author's own outbox is addressed; deleting a missing or peer
    // rkey is an idempotent no-op, like the real space record delete.
    const outbox = readDirectOutbox(did, did, peerDid);
    if (!outbox) return;
    const index = outbox.messages.findIndex((message) => message.rkey === rkey);
    if (index >= 0) outbox.messages.splice(index, 1);
  },

  async getBlob(_did, repo, cid) {
    const entry = fakeBlobStore.get(cid);
    if (!entry || !entry.repos.has(repo)) return null;
    return { data: entry.bytes, mimeType: entry.mimeType };
  },

  async getAvatar(_viewerDid, subjectDid) {
    const profile = profiles.find((p) => p.did === subjectDid);
    if (!profile?.avatar) return null;
    const entry = fakeBlobStore.get(profile.avatar.cid);
    if (!entry || !entry.repos.has(subjectDid)) return null;
    return {
      data: entry.bytes,
      mimeType: entry.mimeType,
      version: profile.avatar.cid,
    };
  },
};
