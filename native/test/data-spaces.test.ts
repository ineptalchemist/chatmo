import { describe, expect, it, vi } from 'vitest';
import type { Client } from '@atproto/lex';
import type { AccountAgent } from '@atproto/lex-space';
import { memberspacePolicy } from '../src/data/spaces';
import {
  COMMUNITY_SPACE_TYPE,
  SpacesService,
  ownSpaceUri,
  openReadOnlySpace,
  type ListSpacesParams,
  type ListSpacesResult,
  type SpaceCreateOptions,
  type SpaceOpenOptions,
  type SpacesBackend,
  type SpaceStore,
} from '../src/data/spaces';
import { FakeSpaceStore, fakeReadClient } from './fake-space-store';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const ALICE_SPACE = 'at:space/did:plc:alice/space.chatmo.community/self';
const BOB_SPACE = 'at:space/did:plc:bob/space.chatmo.community/self';

const client = {} as Client;
const agent = { did: ALICE, fetchHandler: async () => new Response('{}') } as unknown as AccountAgent;

interface FakeBackend extends SpacesBackend {
  listCalls: ListSpacesParams[];
  createCalls: Array<{ agent: AccountAgent; input: unknown; options?: SpaceCreateOptions }>;
  openCalls: Array<{ agent: AccountAgent; uri: string; options?: SpaceOpenOptions }>;
  spaces: Map<string, FakeSpaceStore>;
}

function makeBackend(
  pages: ListSpacesResult | ListSpacesResult[] | ((params: ListSpacesParams) => ListSpacesResult),
  options: { createUri?: string } = {},
): FakeBackend {
  const listCalls: ListSpacesParams[] = [];
  const createCalls: Array<{ agent: AccountAgent; input: unknown; options?: SpaceCreateOptions }> = [];
  const openCalls: Array<{ agent: AccountAgent; uri: string; options?: SpaceOpenOptions }> = [];
  const spaces = new Map<string, FakeSpaceStore>();
  const backend: FakeBackend = {
    listCalls,
    createCalls,
    openCalls,
    spaces,
    async listSpaces(_client, params) {
      listCalls.push(params);
      if (typeof pages === 'function') return pages(params);
      if (Array.isArray(pages)) return pages[Number(params.cursor ?? 0)] ?? { spaces: [] };
      return pages;
    },
    async createSpace(createAgent, input, createOptions) {
      createCalls.push({ agent: createAgent, input, options: createOptions });
      const space = options.createUri ?? ALICE_SPACE;
      spaces.set(space, new FakeSpaceStore(ALICE, space));
      return { space };
    },
    openSpace(openAgent, uri, openOptions) {
      openCalls.push({ agent: openAgent, uri, options: openOptions });
      let store = spaces.get(uri);
      if (!store) {
        store = new FakeSpaceStore(uri.includes(BOB) ? BOB : ALICE, uri);
        spaces.set(uri, store);
      }
      return store;
    },
  };
  return backend;
}

describe('spaces service (D38)', () => {
  it('derives the personal community space URI', () => {
    expect(COMMUNITY_SPACE_TYPE).toBe('space.chatmo.community');
    expect(ownSpaceUri(ALICE)).toBe(ALICE_SPACE);
    expect(() => ownSpaceUri('')).toThrow(TypeError);
  });

  it('finds the own personal space across listSpaces pages', async () => {
    const backend = makeBackend([
      { spaces: [{ space: BOB_SPACE }], cursor: '1' },
      { spaces: [{ space: ALICE_SPACE }] },
    ]);
    const service = new SpacesService({ did: ALICE, client, agent, backend });
    await expect(service.findOwnSpaceUri()).resolves.toBe(ALICE_SPACE);
    expect(backend.listCalls).toHaveLength(2);
    expect(backend.listCalls[0]).toMatchObject({ spaceType: COMMUNITY_SPACE_TYPE });
    expect(backend.listCalls[1]).toMatchObject({ spaceType: COMMUNITY_SPACE_TYPE, cursor: '1' });
    expect(backend.createCalls).toHaveLength(0);
  });

  it('stops paginating on a repeated cursor and returns null when absent', async () => {
    const backend = makeBackend({ spaces: [{ space: BOB_SPACE }], cursor: 'same' });
    const service = new SpacesService({ did: ALICE, client, agent, backend });
    await expect(service.findOwnSpaceUri()).resolves.toBeNull();
    expect(backend.listCalls).toHaveLength(2);
  });

  it('returns the existing own space without creating it', async () => {
    const backend = makeBackend([{ spaces: [{ space: ALICE_SPACE }] }]);
    const credentials = { isFake: true } as never;
    const service = new SpacesService({
      did: ALICE,
      client,
      agent,
      backend,
      openOptions: { credentialProvider: credentials },
    });
    const handle = await service.ensureOwnSpace();
    expect(handle.uri).toBe(ALICE_SPACE);
    expect(handle.created).toBe(false);
    expect(handle.readOnly).toBe(false);
    expect(handle.space.did).toBe(ALICE);
    expect(backend.createCalls).toHaveLength(0);
    expect(backend.openCalls).toHaveLength(1);
    expect(backend.openCalls[0]).toMatchObject({
      agent,
      uri: ALICE_SPACE,
      options: { credentialProvider: credentials },
    });
  });

  it('lazily creates the own personal space with the memberspace policy', async () => {
    const backend = makeBackend([{ spaces: [] }]);
    const service = new SpacesService({ did: ALICE, client, agent, backend });
    const handle = await service.ensureOwnSpace();
    expect(handle.uri).toBe(ALICE_SPACE);
    expect(handle.created).toBe(true);
    expect(handle.readOnly).toBe(false);
    expect(handle.space.did).toBe(ALICE);
    expect(backend.createCalls).toHaveLength(1);
    const created = backend.createCalls[0];
    expect(created?.agent).toBe(agent);
    expect(created?.input).toMatchObject({
      spaceType: COMMUNITY_SPACE_TYPE,
      skey: 'self',
      policy: memberspacePolicy(),
    });
    expect((created?.input as { policy: { $type?: string } }).policy.$type).toBe(
      'com.atproto.memberspace.policy',
    );
    expect(backend.openCalls[0]?.uri).toBe(ALICE_SPACE);
  });

  it('opens other spaces read-only with no write methods exposed', async () => {
    const backend = makeBackend([{ spaces: [] }]);
    const service = new SpacesService({ did: ALICE, client, agent, backend });
    const handle = service.openOtherSpace(BOB_SPACE);
    expect(handle.readOnly).toBe(true);
    expect(handle.uri).toBe(BOB_SPACE);
    expect(typeof handle.space.get).toBe('function');
    expect(typeof handle.space.list).toBe('function');
    expect('create' in handle.space).toBe(false);
    expect('put' in handle.space).toBe(false);
    expect('delete' in handle.space).toBe(false);

    const inner = new FakeSpaceStore(BOB, BOB_SPACE);
    inner.putStored({
      collection: 'space.chatmo.story',
      rkey: 'abc',
      cid: 'cid1',
      value: { $type: 'space.chatmo.story' },
    });
    const readOnly = openReadOnlySpace(fakeReadClient(inner));
    const page = await readOnly.list('space.chatmo.story');
    expect(page.records).toHaveLength(1);
    const got = await readOnly.get('space.chatmo.story', { rkey: 'abc' });
    expect(got.cid).toBe('cid1');
    expect('put' in readOnly).toBe(false);
  });

  it('requires a DID and rejects empty other-space URIs', () => {
    const backend = makeBackend([{ spaces: [] }]);
    expect(() => new SpacesService({ did: '', client, agent, backend })).toThrow(TypeError);
    const service = new SpacesService({ did: ALICE, client, agent, backend });
    expect(() => service.openOtherSpace('')).toThrow(TypeError);
  });
});
