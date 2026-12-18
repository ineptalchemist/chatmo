// In-memory SpaceView backed by fixtures/*.json. Development only: selected
// when YAPCHAT_DATA=fake under `astro dev`; never reachable in a build.
import { readFileSync } from 'node:fs';
import type { FeedItem, SpaceMember, SpaceView, SpaceWriteOutput, StoryItem } from './space-view';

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

export const fakeViewerDid = spaceFixture.viewerDid;

const posts: FeedItem[] = feedFixture.posts.map((p) => ({ ...p }));
const stories: StoryItem[] = storyFixture.stories.map((s) => ({ ...s }));
const members: SpaceMember[] = memberFixture.members.map((m) => ({ ...m }));
let communitySpace = spaceFixture.communitySpace;
let postSeq = 0;
let storySeq = 0;

function fakeWrite(collection: string, did: string, rkey: string): SpaceWriteOutput {
  return {
    uri: `at://${did}/${collection}/${rkey}`,
    cid: `bafybeifake${did.length}${rkey}`,
    validationStatus: 'valid',
  };
}

export const fakeSpaceView: SpaceView = {
  async listFeed(_did, limit = 50) {
    return posts
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((p) => ({ ...p }));
  },

  async createPost(did, text) {
    const rkey = `fakepost${++postSeq}`;
    posts.push({ repo: did, rkey, text, createdAt: new Date().toISOString() });
    return fakeWrite('com.yapchat.post', did, rkey);
  },

  async listStories() {
    const now = new Date().toISOString();
    return stories.filter((s) => s.expiresAt > now).map((s) => ({ ...s }));
  },

  async createStory(did, image, mime, caption) {
    const rkey = `fakestory${++storySeq}`;
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    stories.push({
      repo: did,
      rkey,
      text: caption || undefined,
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
