// Server-only space work. All credentials stay in this module's scope: pages
// only receive the data they render.
import { Client } from '@atproto/lex';
import { SpaceClient, listSpaces } from '@atproto/lex-space';
import { createDidResolver, type AtprotoDidResolver } from '@atproto-labs/did-resolver';
import type { NodeOAuthClient } from '@atproto/oauth-client-node';
import { oauthClient } from './oauth';
import { communitySpace, post, story } from './lexicons';
import { loadConfig } from './config';
import {
  decodePostPayload,
  decodeStoryPayload,
  encodePostPayload,
  encodeStoryPayload,
} from './payload';
import type { Did, SpaceMember, SpaceView } from './space-view';

export type { Did } from './space-view';

export interface SpaceServiceDeps {
  getOAuthClient?: () => Promise<Pick<NodeOAuthClient, 'restore'>>;
  devPlcUrl?: string;
  didResolver?: AtprotoDidResolver;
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
    const { spaces } = await lexClient.call(listSpaces);
    const target = spaces.find((s) => s.space.includes(communitySpace.spaceType));
    if (!target) return null;
    const space = SpaceClient.openSpace(communitySpace, target.space, {
      agent: lexClient.agent,
      didResolver: getDidResolver(),
    });
    return { space, lexClient };
  }

  async function listFeed(did: string, limit = 50) {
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
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items.slice(0, limit);
  }

  async function createPost(did: string, text: string) {
    const opened = await openCommunitySpace(did);
    if (!opened) throw new Error('no community space');
    const { space } = opened;
    await space.authorize();
    return space.create(post.build({
      payload: encodePostPayload({ text }),
      createdAt: new Date().toISOString() as never,
    }));
  }

  async function createStory(did: string, image: Uint8Array, mime: string, caption?: string) {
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
      payload: encodeStoryPayload({ text: caption }),
    }));
  }

  async function listStories(did: string) {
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
          if (!r.valid || r.value.expiresAt <= now) continue;
          try {
            const payload = decodeStoryPayload(r.value.payload);
            active.push({
              repo,
              rkey: r.rkey,
              text: payload.text,
              image: r.value.image,
              expiresAt: r.value.expiresAt,
            });
          } catch {
            /* skip records whose payload does not decode */
          }
        }
      } catch { /* ignore */ }
    }
    return active;
  }

  async function createCommunitySpace(did: string) {
    const client = await getOAuthClient();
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

  return { listFeed, createPost, createStory, listStories, createCommunitySpace, listMembers };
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

export function createStory(did: string, image: Uint8Array, mime: string, caption?: string) {
  return service().createStory(did, image, mime, caption);
}

export function listStories(did: string) {
  return service().listStories(did);
}

export function createCommunitySpace(did: string) {
  return service().createCommunitySpace(did);
}

export function listMembers(did: string) {
  return service().listMembers(did);
}
