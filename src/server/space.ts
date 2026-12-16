// Server-only space work. All credentials stay in this module's scope: pages
// only receive the data they render.
import { Client } from '@atproto/lex';
import { SpaceClient, listSpaces } from '@atproto/lex-space';
import { createDidResolver } from '@atproto-labs/did-resolver';
import { oauthClient } from './oauth';
import { communitySpace, post, story } from './lexicons';
import { DEV_PLC_URL } from './config';

export type Did = `did:${string}:${string}`;

async function openCommunitySpace(did: string) {
  const client = await oauthClient();
  const session = await client.restore(did as Did);
  const lexClient = new Client(session);
  const { spaces } = await lexClient.call(listSpaces);
  const target = spaces.find((s) => s.space.includes(communitySpace.spaceType));
  if (!target) return null;
  const didResolver = DEV_PLC_URL
    ? createDidResolver({ plcDirectoryUrl: DEV_PLC_URL, allowHttp: true })
    : undefined;
  const space = SpaceClient.openSpace(communitySpace, target.space, {
    agent: lexClient.agent,
    didResolver,
  });
  return { space, lexClient };
}

export async function listFeed(did: string, limit = 50) {
  const opened = await openCommunitySpace(did);
  if (!opened) return [];
  const { space } = opened;
  const writers: Did[] = [];
  for await (const w of space.writers()) {
    if (w.$type === 'com.atproto.space.defs#repoWrite') writers.push(w.repo);
  }
  const items: { repo: Did; rkey: string; text: string; createdAt: string }[] = [];
  for (const repo of writers) {
    try {
      for await (const r of space.listAll(post.$type, { repo })) {
        if (r.valid) items.push({ repo, rkey: r.rkey, text: r.value.text, createdAt: r.value.createdAt });
      }
    } catch { /* a repo without records in this collection */ }
  }
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return items.slice(0, limit);
}

export async function createPost(did: string, text: string) {
  const opened = await openCommunitySpace(did);
  if (!opened) throw new Error('no community space');
  const { space } = opened;
  await space.authorize();
  return space.create(post.build({ text, createdAt: new Date().toISOString() as never }));
}

export async function createStory(did: string, image: Uint8Array, mime: string, caption?: string) {
  const opened = await openCommunitySpace(did);
  if (!opened) throw new Error('no community space');
  const { space, lexClient } = opened;
  await space.authorize();
  const blob = await lexClient.uploadBlob(image, { encoding: mime as `${string}/${string}` });
  const now = new Date();
  const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return space.create(story.build({
    image: blob.body.blob,
    text: caption || undefined,
    createdAt: now.toISOString() as never,
    expiresAt: expires.toISOString() as never,
  }));
}

export async function listStories(did: string) {
  const opened = await openCommunitySpace(did);
  if (!opened) return [];
  const { space } = opened;
  const writers: Did[] = [];
  for await (const w of space.writers()) {
    if (w.$type === 'com.atproto.space.defs#repoWrite') writers.push(w.repo);
  }
  const now = new Date().toISOString();
  const active: { repo: Did; rkey: string; text?: string; image: unknown; expiresAt: string }[] = [];
  for (const repo of writers) {
    try {
      for await (const r of space.listAll(story.$type, { repo })) {
        if (r.valid && r.value.expiresAt > now) {
          active.push({ repo, rkey: r.rkey, text: r.value.text, image: r.value.image, expiresAt: r.value.expiresAt });
        }
      }
    } catch { /* ignore */ }
  }
  return active;
}

export async function createCommunitySpace(did: string) {
  const client = await oauthClient();
  const session = await client.restore(did as Did);
  const lexClient = new Client(session);
  const { spaces } = await lexClient.call(listSpaces);
  const existing = spaces.find((s) => s.space.includes(communitySpace.spaceType));
  if (existing) return existing.space;
  const { memberspace } = await import('@atproto/lex-space');
  const space = await SpaceClient.createSpace(lexClient.agent, communitySpace, {
    policy: memberspace.policy.$build({}),
  });
  return space.uri;
}
