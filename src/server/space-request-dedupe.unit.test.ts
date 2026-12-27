import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { MemberspacePolicyManager, SpaceClient, SpaceManager } from '@atproto/lex-space';
import { FriendLocalStateStore } from './friend-local-state';
import { LegacyFriendsStore } from './legacy-friends';
import { runWithRequestContext } from './request-context';
import { RendezvousStore, initializeRendezvousSchema } from './rendezvous';
import { createSpaceService, restoreVerifiedOAuthSession } from './space';

const ALICE = 'did:plc:alice11111111111111111111';
const BOB = 'did:plc:bob2222222222222222222222';
const CAROL = 'did:plc:carol33333333333333333333';

const mockViewer = vi.hoisted(() => ({
  did: 'did:plc:alice11111111111111111111',
  view: undefined as unknown,
}));

vi.mock('./space-view', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./space-view')>()),
  resolveViewer: async () => mockViewer,
}));

import { onRequest } from '../middleware';
import StoriesPage from '../pages/stories.astro';

const openDbs: DatabaseSync[] = [];
const prevEnv = {
  origin: process.env.CHATMO_ORIGIN,
  devPlc: process.env.CHATMO_DEV_PLC_URL,
};

beforeEach(() => {
  process.env.CHATMO_ORIGIN = 'https://chatmo.localtest.me';
  process.env.CHATMO_DEV_PLC_URL = 'https://plc.chatmo.test';
});

afterEach(() => {
  vi.restoreAllMocks();
  while (openDbs.length > 0) openDbs.pop()?.close();
  if (prevEnv.origin === undefined) delete process.env.CHATMO_ORIGIN;
  else process.env.CHATMO_ORIGIN = prevEnv.origin;
  if (prevEnv.devPlc === undefined) delete process.env.CHATMO_DEV_PLC_URL;
  else process.env.CHATMO_DEV_PLC_URL = prevEnv.devPlc;
});

function fakeSession(did: string) {
  return {
    did,
    fetchHandler: async () =>
      new Response(JSON.stringify({ spaces: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  };
}

function setupService() {
  const db = new DatabaseSync(':memory:');
  const rdb = new DatabaseSync(':memory:');
  initializeRendezvousSchema(rdb);
  openDbs.push(db, rdb);

  const membersBySpace = new Map<string, Set<string>>([
    [ALICE, new Set([BOB])],
    [BOB, new Set([ALICE])],
    [CAROL, new Set()],
  ]);
  const rosterBySpace = new Map<string, Set<string>>([
    [ALICE, new Set([BOB])],
    [BOB, new Set([ALICE])],
    [CAROL, new Set()],
  ]);
  const counts = { restores: 0, rosters: 0, members: 0 };
  const ownerOf = (ref: unknown) => /^at:space\/([^/]+)\//.exec(String(ref))?.[1] ?? '';

  vi.spyOn(SpaceClient, 'openSpace').mockImplementation((_schema, ref) => {
    const owner = ownerOf(ref);
    return {
      ref: { toString: () => String(ref) },
      async list() {
        return { records: [] };
      },
      async *listAll(collection: string, params?: { repo?: string }) {
        if (collection === 'space.chatmo.member' && params?.repo === owner) {
          counts.rosters += 1;
          for (const subject of rosterBySpace.get(owner) ?? []) {
            yield {
              valid: true,
              rkey: subject,
              value: { $type: 'space.chatmo.member', subject, role: 'friend', addedAt: '2026-12-25T00:00:00.000Z' },
            };
          }
        }
      },
      async delete(collection: string, params: { rkey: string }) {
        if (collection === 'space.chatmo.member') rosterBySpace.get(owner)?.delete(params.rkey);
      },
    } as never;
  });

  vi.spyOn(SpaceManager, 'open').mockImplementation(async (_agent, ref) => {
    const owner = ownerOf(ref);
    const manager = Object.create(MemberspacePolicyManager.prototype);
    manager.members = async function* () {
      counts.members += 1;
      for (const did of membersBySpace.get(owner) ?? []) yield { did, read: true, write: true };
    };
    manager.removeMembers = async (dids: string[]) => {
      for (const did of dids) membersBySpace.get(owner)?.delete(did);
    };
    return manager;
  });

  const service = createSpaceService({
    getOAuthClient: async () =>
      ({
        restore: async (did: string) => {
          counts.restores += 1;
          return fakeSession(did);
        },
      }) as never,
    rendezvousStore: new RendezvousStore({ db: rdb }),
    friendLocalState: new FriendLocalStateStore({ db }),
    legacyFriends: new LegacyFriendsStore({ db }),
    publicProfiles: { lookupMany: async () => new Map() } as never,
    readCacheTtlMs: 0,
  });

  return { service, counts };
}

describe('space request-local deduplication (Slice 1)', () => {
  it('reduces per-request restore/own-half/roster calls, isolates requests/viewers, and invalidates after unfriend', async () => {
    const { service, counts } = setupService();

    // Outside request context (before): repeated reads repeat restore + own-half work.
    await Promise.all([service.getFriendsState(ALICE), service.listDirectThreads(ALICE)]);
    const uncachedMembers = counts.members;
    expect(uncachedMembers).toBeGreaterThan(1);

    // Inside one request context (after): restore=1, members=1, rosters=2 (Alice own + Bob).
    Object.assign(counts, { restores: 0, rosters: 0, members: 0 });
    await runWithRequestContext(async () => {
      const [friends, inbox, home] = await Promise.all([
        service.getFriendsState(ALICE),
        service.listDirectThreads(ALICE),
        service.getHome(ALICE, BOB),
      ]);
      expect(friends.friends.map((f) => f.did)).toEqual([BOB]);
      expect(inbox.errors).toEqual([]);
      expect(home).toBeNull();
      expect(counts).toEqual({ restores: 1, rosters: 1, members: 1 });

      // Second viewer in the same request cannot reuse Alice's session, half, or mutual status.
      const carolFriends = await service.getFriendsState(CAROL);
      const carolHome = await service.getHome(CAROL, BOB);
      expect(carolFriends.friends).toEqual([]);
      expect(carolHome).toBeNull();
      expect(counts).toEqual({ restores: 2, rosters: 3, members: 2 });

      // Post-write invalidation: unfriend clears Alice's own-half/roster/mutual/reconcile memos.
      await service.unfriend(ALICE, BOB);
      expect((await service.getFriendsState(ALICE)).friends).toEqual([]);
      await expect(service.listDirectThread(ALICE, BOB)).rejects.toThrow('not a mutual');
    });

    // Second request starts fresh rather than reusing request 1.
    const beforeReq2 = counts.restores;
    await runWithRequestContext(async () => {
      await service.getFriendsState(ALICE);
    });
    expect(counts.restores).toBe(beforeReq2 + 1);
  });

  it('propagates middleware AsyncLocalStorage across Astro streaming suspense and isolates separate HTTP requests', async () => {
    const scope = {};
    let restores = 0;
    let resolveFeed!: (value: unknown) => void;
    const delayedFeed = new Promise((resolve) => {
      resolveFeed = resolve;
    });
    const getClient = async () => ({
      restore: async () => {
        restores += 1;
        return fakeSession(ALICE);
      },
    });

    mockViewer.did = ALICE;
    mockViewer.view = {
      getMemberProfile: vi.fn(async () => {
        await restoreVerifiedOAuthSession(ALICE, getClient as never, scope);
        return { displayName: 'Alice', handle: 'alice.test' };
      }),
      getStoryFeed: vi.fn(async () => {
        const feed = await delayedFeed;
        await restoreVerifiedOAuthSession(ALICE, getClient as never, scope);
        return feed;
      }),
      getFriendsState: vi.fn(async () => ({ friends: [], incoming: [], outgoing: [] })),
      listStoryComments: vi.fn(async () => ({ items: [], errors: [] })),
    };

    const container = await AstroContainer.create({ streaming: true });
    const reqContext = (locals: Record<string, unknown>) => ({
      request: new Request('https://chatmo.localtest.me/stories'),
      url: new URL('https://chatmo.localtest.me/stories'),
      locals,
    });

    const res1 = await onRequest(reqContext({}) as never, () =>
      container.renderToResponse(StoriesPage, {
        request: new Request('https://chatmo.localtest.me/stories'),
      }),
    );
    const reader = res1!.body!.getReader();
    const decoder = new TextDecoder();
    let html = '';
    while (!html.includes('stories-skeleton')) {
      const chunk = await reader.read();
      if (chunk.done) break;
      html += decoder.decode(chunk.value, { stream: true });
    }
    resolveFeed({ own: [], mutuals: [], errors: [] });
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      html += decoder.decode(chunk.value, { stream: true });
    }
    expect(html + decoder.decode()).toContain('Your profile');
    expect(restores).toBe(1);

    // Distinct HTTP request gets a fresh AsyncLocalStorage store.
    const delayed2 = Promise.resolve({ own: [], mutuals: [], errors: [] });
    mockViewer.view = { ...mockViewer.view as object, getStoryFeed: vi.fn(async () => {
      const feed = await delayed2;
      await restoreVerifiedOAuthSession(ALICE, getClient as never, scope);
      return feed;
    }) };
    const res2 = await onRequest(reqContext({}) as never, () =>
      container.renderToResponse(StoriesPage, {
        request: new Request('https://chatmo.localtest.me/stories'),
      }),
    );
    await res2!.text();
    expect(restores).toBe(2);
  });
});
