// Native spaces service (D38): the member's personal community space is
// `at:space/<did>/space.chatmo.community/self`; it is found with listSpaces and
// lazily created with the memberspace policy when absent. Other spaces are
// opened read-only (no write methods exposed). Pure typed wrappers, no feature
// rules. Tests: native/test/data-spaces.test.ts.
import type { AccountAgent, Client } from '@atproto/lex';
import {
  SpaceClient,
  listSpaces,
  memberspace,
  type BuildSpaceCredentialProviderOptions,
  type SpaceCredentialProvider,
} from '@atproto/lex-space';
import { main as communitySpace } from '../../../src/lexicons/space/chatmo/community';
import type { FetchLike } from '../handle-resolver';

export const COMMUNITY_SPACE_TYPE = communitySpace.spaceType as string;
export const PERSONAL_SPACE_KEY = 'self';

export function ownSpaceUri(did: string): string {
  if (typeof did !== 'string' || did.length === 0) throw new TypeError('A DID is required');
  return `at:space/${did}/${COMMUNITY_SPACE_TYPE}/${PERSONAL_SPACE_KEY}`;
}

export interface SpaceListedRecord<T = unknown> {
  collection: string;
  rkey: string;
  cid: string;
  valid: boolean;
  value?: T;
}

export interface SpaceGetResult<T = unknown> {
  uri: string;
  cid: string;
  value: T;
}

export interface SpaceWriteResult {
  uri: string;
  cid: string;
}

export interface SpaceReadOptions {
  repo?: string;
  signal?: AbortSignal;
}

export interface SpaceListOptions extends SpaceReadOptions {
  limit?: number;
  cursor?: string;
}

export interface SpaceWriteOptions {
  rkey?: string;
  validate?: boolean;
  signal?: AbortSignal;
}

/** Read-only slice of @atproto/lex-space SpaceClient/SpaceReader. */
export interface SpaceReadClient {
  readonly did?: string;
  readonly uri?: string;
  get(
    collection: string,
    options?: { rkey?: string; repo?: string; signal?: AbortSignal },
  ): Promise<SpaceGetResult>;
  list(
    collection: string,
    options?: { repo?: string; limit?: number; cursor?: string; signal?: AbortSignal },
  ): Promise<{ records: SpaceListedRecord[]; cursor?: string }>;
}

/** Writable slice of SpaceClient used by records.ts. */
export interface SpaceStore extends SpaceReadClient {
  create(record: unknown, options?: SpaceWriteOptions): Promise<SpaceWriteResult>;
  put(record: unknown, options?: SpaceWriteOptions): Promise<SpaceWriteResult>;
  delete(collection: string, options?: { rkey?: string; signal?: AbortSignal }): Promise<void>;
}

class ReadOnlySpaceClient implements SpaceReadClient {
  constructor(private readonly inner: SpaceReadClient) {}

  get did(): string | undefined {
    return this.inner.did;
  }

  get uri(): string | undefined {
    return this.inner.uri;
  }

  get(
    collection: string,
    options?: { rkey?: string; repo?: string; signal?: AbortSignal },
  ): Promise<SpaceGetResult> {
    return this.inner.get(collection, options);
  }

  list(
    collection: string,
    options?: { repo?: string; limit?: number; cursor?: string; signal?: AbortSignal },
  ): Promise<{ records: SpaceListedRecord[]; cursor?: string }> {
    return this.inner.list(collection, options);
  }
}

export function openReadOnlySpace(space: SpaceReadClient): SpaceReadClient {
  return new ReadOnlySpaceClient(space);
}

export function memberspacePolicy(): unknown {
  return memberspace.policy.$build({});
}

export interface SpaceEntry {
  space: string;
}

export interface ListSpacesParams {
  spaceType: string;
  cursor?: string;
  limit?: number;
  signal?: AbortSignal;
}

export interface ListSpacesResult {
  spaces: readonly SpaceEntry[];
  cursor?: string;
}

export interface SpaceOpenOptions {
  fetch?: FetchLike;
  didResolver?: BuildSpaceCredentialProviderOptions['didResolver'];
  credentialProvider?: SpaceCredentialProvider;
}

export interface SpaceCreateOptions extends SpaceOpenOptions {
  signal?: AbortSignal;
}

/** Injectable operations behind spaces.ts so tests never touch the network. */
export interface SpacesBackend {
  listSpaces(client: Client, params: ListSpacesParams): Promise<ListSpacesResult>;
  createSpace(
    agent: AccountAgent,
    input: { spaceType: string; skey: string; policy: unknown },
    options?: SpaceCreateOptions,
  ): Promise<SpaceEntry>;
  openSpace(agent: AccountAgent, uri: string, options?: SpaceOpenOptions): SpaceStore;
}

export const deviceSpacesBackend: SpacesBackend = {
  listSpaces(client, params) {
    const { signal, ...rest } = params;
    return listSpaces(
      client,
      rest as Parameters<typeof listSpaces>[1],
      signal ? { signal } : undefined,
    );
  },
  async createSpace(agent, input, options = {}) {
    if (input.spaceType !== COMMUNITY_SPACE_TYPE) {
      throw new TypeError('Unsupported space type');
    }
    if (input.skey !== PERSONAL_SPACE_KEY) {
      throw new TypeError('Unsupported personal space key');
    }
    const createSpace = SpaceClient.createSpace as unknown as (
      agent: AccountAgent,
      ns: unknown,
      input: { policy: unknown },
      options?: unknown,
    ) => Promise<{ uri: string }>;
    const created = await createSpace(agent, communitySpace, { policy: input.policy }, options);
    return { space: created.uri };
  },
  openSpace(agent, uri, options = {}) {
    const openSpace = SpaceClient.openSpace as unknown as (
      ns: unknown,
      space: string,
      options?: unknown,
    ) => SpaceStore;
    return openSpace(communitySpace, uri, { ...options, agent });
  },
};

export interface SpacesServiceOptions {
  did: string;
  client: Client;
  agent: AccountAgent;
  backend?: SpacesBackend;
  openOptions?: SpaceOpenOptions;
}

export interface OwnSpaceHandle {
  readonly uri: string;
  readonly space: SpaceStore;
  readonly readOnly: false;
}

export interface EnsuredOwnSpaceHandle extends OwnSpaceHandle {
  readonly created: boolean;
}

export interface ReadOnlySpaceHandle {
  readonly uri: string;
  readonly space: SpaceReadClient;
  readonly readOnly: true;
}

export class SpacesService {
  readonly did: string;
  readonly client: Client;
  readonly agent: AccountAgent;
  readonly backend: SpacesBackend;
  readonly openOptions: SpaceOpenOptions;

  constructor(options: SpacesServiceOptions) {
    if (typeof options.did !== 'string' || options.did.length === 0) {
      throw new TypeError('A DID is required');
    }
    this.did = options.did;
    this.client = options.client;
    this.agent = options.agent;
    this.backend = options.backend ?? deviceSpacesBackend;
    this.openOptions = options.openOptions ?? {};
  }

  ownSpaceUri(did: string = this.did): string {
    return ownSpaceUri(did);
  }

  /** Paginate listSpaces looking for this DID's personal community space. */
  async findOwnSpaceUri(options: { signal?: AbortSignal } = {}): Promise<string | null> {
    const target = this.ownSpaceUri();
    let cursor: string | undefined;
    const seenCursors = new Set<string>();
    for (;;) {
      const page = await this.backend.listSpaces(this.client, {
        spaceType: COMMUNITY_SPACE_TYPE,
        ...(cursor ? { cursor } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
      });
      const match = page.spaces.find((entry) => entry.space === target);
      if (match) return match.space;
      cursor = page.cursor;
      if (!cursor || seenCursors.has(cursor)) return null;
      seenCursors.add(cursor);
    }
  }

  /** Find the personal space, or create it lazily with the memberspace policy. */
  async ensureOwnSpace(options: { signal?: AbortSignal } = {}): Promise<EnsuredOwnSpaceHandle> {
    let uri = await this.findOwnSpaceUri(options);
    let created = false;
    if (!uri) {
      const entry = await this.backend.createSpace(
        this.agent,
        { spaceType: COMMUNITY_SPACE_TYPE, skey: PERSONAL_SPACE_KEY, policy: memberspacePolicy() },
        {
          ...this.openOptions,
          ...(options.signal ? { signal: options.signal } : {}),
        },
      );
      uri = entry.space;
      created = true;
    }
    return { uri, space: this.openOwnSpace(uri).space, readOnly: false, created };
  }

  /** Open the DID's own personal space (writable). */
  openOwnSpace(uri: string = this.ownSpaceUri()): OwnSpaceHandle {
    const space = this.backend.openSpace(this.agent, uri, this.openOptions);
    return { uri, space, readOnly: false };
  }

  /** Open another member's space read-only: reads only, no write methods. */
  openOtherSpace(uri: string): ReadOnlySpaceHandle {
    if (typeof uri !== 'string' || uri.length === 0) {
      throw new TypeError('A space URI is required');
    }
    const space = openReadOnlySpace(this.backend.openSpace(this.agent, uri, this.openOptions));
    return { uri, space, readOnly: true };
  }
}
