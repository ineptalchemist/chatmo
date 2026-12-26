import type { Client } from '@atproto/lex';
import type { AccountAgent } from '@atproto/lex-space';
import {
  SpacesService,
  ownSpaceUri,
  type ListSpacesParams,
  type ListSpacesResult,
  type SpaceCreateOptions,
  type SpaceGetResult,
  type SpaceListedRecord,
  type SpaceOpenOptions,
  type SpaceReadClient,
  type SpaceStore,
  type SpaceWriteResult,
  type SpacesBackend,
} from '../src/data/spaces';
import type {
  AuthorIdentityLookup,
  MutualDirectory,
  MutualVerifier,
} from '../src/data/stories';
import { FakeSpaceStore, type StoredRecord } from './fake-space-store';

export interface FakeUploadCall {
  body: Uint8Array;
  options?: { encoding?: string; signal?: AbortSignal };
}

export interface FakeUploadClient {
  uploadBlob(
    body: Uint8Array,
    options?: { encoding?: string; signal?: AbortSignal },
  ): Promise<{ body: { blob: unknown } }>;
}

export interface FakeSpaceContext {
  world: FakeStoriesWorld;
  spaceUri: string;
  repo: string;
  collection: string;
}

export interface FakeWorldHooks {
  beforeList?: (ctx: FakeSpaceContext) => void;
  beforeGet?: (ctx: FakeSpaceContext & { rkey: string }) => void;
  beforeCreate?: (
    ctx: FakeSpaceContext & { rkey?: string; record: unknown; store: FakeSpaceStore },
  ) => void;
  beforePut?: (
    ctx: FakeSpaceContext & { rkey: string; record: unknown; store: FakeSpaceStore },
  ) => void;
  beforeDelete?: (ctx: FakeSpaceContext & { rkey: string; store: FakeSpaceStore }) => void;
  afterGet?: (
    ctx: FakeSpaceContext & { rkey: string },
    result: SpaceGetResult,
  ) => SpaceGetResult;
}

function canonicalRecordUri(
  spaceUri: string,
  repo: string,
  collection: string,
  rkey: string,
): string {
  return `${spaceUri}/${repo}/${collection}/${rkey}`;
}

function rkeyFromRecordUri(uri: string): string {
  const parts = uri.split('/');
  const last = parts[parts.length - 1];
  if (!last) throw new Error('invalid record URI');
  return last;
}

function collectionOf(record: unknown): string {
  const value = record as { $type?: unknown } | null;
  return typeof value?.$type === 'string' ? value.$type : '';
}

class BoundSpaceStore implements SpaceStore {
  readonly did: string;
  readonly uri: string;

  constructor(
    private readonly world: FakeStoriesWorld,
    spaceUri: string,
    writerDid: string,
  ) {
    this.uri = spaceUri;
    this.did = writerDid;
  }

  private repo(repo?: string): string {
    return repo ?? this.did;
  }

  async create(
    record: unknown,
    options?: { rkey?: string; validate?: boolean; signal?: AbortSignal },
  ): Promise<SpaceWriteResult> {
    const collection = collectionOf(record);
    const store = this.world.storeFor(this.uri, this.did);
    this.world.hooks.beforeCreate?.({
      world: this.world,
      spaceUri: this.uri,
      repo: this.did,
      collection,
      ...(options?.rkey !== undefined ? { rkey: options.rkey } : {}),
      record,
      store,
    });
    const result = await store.create(record, options);
    const rkey = options?.rkey ?? rkeyFromRecordUri(result.uri);
    return {
      uri: canonicalRecordUri(this.uri, this.did, collection, rkey),
      cid: result.cid,
    };
  }

  async put(
    record: unknown,
    options?: { rkey?: string; validate?: boolean; signal?: AbortSignal },
  ): Promise<SpaceWriteResult> {
    const collection = collectionOf(record);
    const rkey = options?.rkey;
    if (!rkey) throw new TypeError('rkey required');
    const store = this.world.storeFor(this.uri, this.did);
    this.world.hooks.beforePut?.({
      world: this.world,
      spaceUri: this.uri,
      repo: this.did,
      collection,
      rkey,
      record,
      store,
    });
    const result = await store.put(record, options);
    return {
      uri: canonicalRecordUri(this.uri, this.did, collection, rkey),
      cid: result.cid,
    };
  }

  async delete(
    collection: string,
    options?: { rkey?: string; signal?: AbortSignal },
  ): Promise<void> {
    const rkey = options?.rkey;
    if (!rkey) throw new TypeError('rkey required');
    const store = this.world.storeFor(this.uri, this.did);
    this.world.hooks.beforeDelete?.({
      world: this.world,
      spaceUri: this.uri,
      repo: this.did,
      collection,
      rkey,
      store,
    });
    await store.delete(collection, options);
  }

  async get(
    collection: string,
    options?: { rkey?: string; repo?: string; signal?: AbortSignal },
  ): Promise<SpaceGetResult> {
    const rkey = options?.rkey;
    if (!rkey) throw new TypeError('rkey required');
    const repo = this.repo(options?.repo);
    this.world.hooks.beforeGet?.({
      world: this.world,
      spaceUri: this.uri,
      repo,
      collection,
      rkey,
    });
    const store = this.world.storeFor(this.uri, repo);
    const result = await store.get(collection, { ...options, repo });
    const canonical: SpaceGetResult = {
      ...result,
      uri: canonicalRecordUri(this.uri, repo, collection, rkey),
    };
    return (
      this.world.hooks.afterGet?.(
        { world: this.world, spaceUri: this.uri, repo, collection, rkey },
        canonical,
      ) ?? canonical
    );
  }

  async list(
    collection: string,
    options?: { repo?: string; limit?: number; cursor?: string; signal?: AbortSignal },
  ): Promise<{ records: SpaceListedRecord[]; cursor?: string }> {
    const repo = this.repo(options?.repo);
    this.world.hooks.beforeList?.({
      world: this.world,
      spaceUri: this.uri,
      repo,
      collection,
    });
    const store = this.world.storeFor(this.uri, repo);
    return store.list(collection, { ...options, repo });
  }
}

/**
 * Repo-aware space world for slice B tests: wraps FakeSpaceStore per
 * (space URI, repo) so one space can hold the owner's and commenters' records
 * separately, while SpaceStore writes land in the viewing agent's repo and
 * returned URIs use the canonical at:space form.
 */
export class FakeStoriesWorld implements SpacesBackend {
  readonly spaces = new Map<string, Map<string, FakeSpaceStore>>();
  readonly listCalls: ListSpacesParams[] = [];
  readonly createCalls: Array<{
    agent: AccountAgent;
    input: unknown;
    options?: SpaceCreateOptions;
  }> = [];
  readonly openCalls: Array<{ agent: AccountAgent; uri: string; options?: SpaceOpenOptions }> = [];
  hooks: FakeWorldHooks = {};

  ensureSpace(spaceUri: string): Map<string, FakeSpaceStore> {
    let repos = this.spaces.get(spaceUri);
    if (!repos) {
      repos = new Map<string, FakeSpaceStore>();
      this.spaces.set(spaceUri, repos);
    }
    return repos;
  }

  ensurePersonalSpace(did: string): string {
    const uri = ownSpaceUri(did);
    this.ensureSpace(uri);
    return uri;
  }

  storeFor(spaceUri: string, repo: string): FakeSpaceStore {
    const repos = this.ensureSpace(spaceUri);
    let store = repos.get(repo);
    if (!store) {
      store = new FakeSpaceStore(repo, spaceUri);
      repos.set(repo, store);
    }
    return store;
  }

  storedRecord(
    spaceUri: string,
    repo: string,
    collection: string,
    rkey: string,
  ): StoredRecord | undefined {
    return this.storeFor(spaceUri, repo).records.get(`${collection}/${rkey}`);
  }

  async listSpaces(_client: Client, params: ListSpacesParams): Promise<ListSpacesResult> {
    this.listCalls.push(params);
    return { spaces: [...this.spaces.keys()].map((space) => ({ space })) };
  }

  async createSpace(
    agent: AccountAgent,
    input: { spaceType: string; skey: string; policy: unknown },
    options?: SpaceCreateOptions,
  ): Promise<{ space: string }> {
    this.createCalls.push({
      agent,
      input,
      ...(options !== undefined ? { options } : {}),
    });
    const did = (agent as unknown as { did?: unknown }).did;
    if (typeof did !== 'string' || did.length === 0) {
      throw new Error('fake agent has no DID');
    }
    return { space: this.ensurePersonalSpace(did) };
  }

  openSpace(agent: AccountAgent, uri: string, options?: SpaceOpenOptions): SpaceStore {
    this.openCalls.push({ agent, uri, ...(options !== undefined ? { options } : {}) });
    const did = (agent as unknown as { did?: unknown }).did;
    if (typeof did !== 'string' || did.length === 0) {
      throw new Error('fake agent has no DID');
    }
    this.ensureSpace(uri);
    return new BoundSpaceStore(this, uri, did);
  }
}

export interface ViewerKit {
  readonly did: string;
  readonly spaces: SpacesService;
  readonly client: FakeUploadClient;
  readonly uploads: FakeUploadCall[];
  readonly agent: AccountAgent;
}

export function makeViewer(world: FakeStoriesWorld, did: string): ViewerKit {
  const uploads: FakeUploadCall[] = [];
  let blobSeq = 0;
  const client: FakeUploadClient = {
    async uploadBlob(body, options) {
      uploads.push({ body, ...(options !== undefined ? { options } : {}) });
      blobSeq += 1;
      return {
        body: {
          blob: {
            $type: 'blob',
            ref: { $link: `bafyuploaded${blobSeq}` },
            mimeType: options?.encoding ?? 'application/octet-stream',
            size: body.byteLength,
          },
        },
      };
    },
  };
  const agent = { did } as unknown as AccountAgent;
  const spaces = new SpacesService({
    did,
    client: client as unknown as Client,
    agent,
    backend: world,
  });
  return { did, spaces, client, uploads, agent };
}

export function readClient(store: FakeSpaceStore): SpaceReadClient {
  return {
    did: store.did,
    uri: store.uri,
    get: (collection, options) => store.get(collection, options),
    list: (collection, options) => store.list(collection, options),
  };
}

export interface FakeIdentityEntry {
  handle?: string;
  pdsUrl?: string;
  displayName?: string;
  avatarCid?: string;
  avatarMimeType?: string;
  avatarSize?: number;
}

export interface FakeIdentity extends AuthorIdentityLookup {
  documentCalls: string[];
  profileCalls: Array<{ did: string; pdsUrl?: string }>;
}

export function fakeIdentity(entries: Record<string, FakeIdentityEntry> = {}): FakeIdentity {
  const identity: FakeIdentity = {
    documentCalls: [],
    profileCalls: [],
    async resolveDidDocument(did) {
      identity.documentCalls.push(did);
      const entry = entries[did];
      if (!entry) return null;
      return {
        handle: entry.handle ?? null,
        pdsUrl: entry.pdsUrl ?? null,
      };
    },
    async getPublicProfile(did, options) {
      identity.profileCalls.push({
        did,
        ...(options?.pdsUrl ? { pdsUrl: options.pdsUrl } : {}),
      });
      const entry = entries[did];
      if (!entry) return null;
      return {
        displayName: entry.displayName ?? null,
        avatarCid: entry.avatarCid ?? null,
        avatarMimeType: entry.avatarMimeType ?? null,
        avatarSize: entry.avatarSize ?? null,
      };
    },
  };
  return identity;
}

export interface FakeMutuals extends MutualDirectory {
  candidates: string[];
  mutual: Set<string>;
  candidateCalls: string[];
  verifyCalls: Array<{ viewerDid: string; otherDid: string }>;
}

export function fakeMutuals(
  init: { candidates?: string[]; mutual?: string[] } = {},
): FakeMutuals {
  const state: FakeMutuals = {
    candidates: [...(init.candidates ?? [])],
    mutual: new Set(init.mutual ?? []),
    candidateCalls: [],
    verifyCalls: [],
    async candidateMutuals(viewerDid) {
      state.candidateCalls.push(viewerDid);
      return [...state.candidates];
    },
    async verifyMutual(viewerDid, otherDid) {
      state.verifyCalls.push({ viewerDid, otherDid });
      return { mutual: state.mutual.has(otherDid) };
    },
  };
  return state;
}

export function fakeMutualVerifier(mutualDids: string[]): MutualVerifier {
  const allowed = new Set(mutualDids);
  return {
    async verifyMutual(_viewerDid, otherDid) {
      return { mutual: allowed.has(otherDid) };
    },
  };
}
