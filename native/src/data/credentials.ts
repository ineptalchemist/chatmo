// Native session-scoped space credential provider (D38). One cache per space
// URI reuses the credential until the SDK's `needsRenewal`, single-flights
// concurrent mints, supports an explicit renew and is cleared on sign-out.
// The SDK's credential provider is built once per session through an
// injectable factory so tests use fakes; never one provider per operation.
// Tests: native/test/data-credentials.test.ts.
import {
  buildSpaceCredentialProvider,
  delegationTokenProviderFor,
  type AccountAgent,
  type BuildSpaceCredentialProviderOptions,
  type SpaceCredentialProvider,
  type SpaceRef,
} from '@atproto/lex-space';
import type { FetchLike } from '../handle-resolver';
import type { SessionManager } from './session';

export interface SpaceCredentialLike {
  readonly token: string;
  readonly renewAt: number;
  readonly needsRenewal: boolean;
}

export interface SpaceKey {
  toString(): string;
}

export interface SpaceCredentialOptions {
  signal?: AbortSignal;
  renew?: boolean;
}

export type CredentialMint<C extends SpaceCredentialLike = SpaceCredentialLike> = (
  space: SpaceKey,
  options?: SpaceCredentialOptions,
) => Promise<C>;

interface CacheEntry<C extends SpaceCredentialLike> {
  credential?: C;
  pending?: Promise<C>;
  generation: number;
}

function spaceKey(space: SpaceKey): string {
  const key = space.toString();
  if (typeof key !== 'string' || key.length === 0) throw new TypeError('Space key is required');
  return key;
}

export class SpaceCredentialCache<C extends SpaceCredentialLike = SpaceCredentialLike> {
  readonly provider: CredentialMint<C>;
  private readonly entries = new Map<string, CacheEntry<C>>();
  private readonly mint: CredentialMint<C>;

  constructor(mint: CredentialMint<C>) {
    if (typeof mint !== 'function') throw new TypeError('A credential mint function is required');
    this.mint = mint;
    this.provider = (space, options) => this.get(space, options);
  }

  async get(space: SpaceKey, options: SpaceCredentialOptions = {}): Promise<C> {
    const key = spaceKey(space);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { generation: 0 };
      this.entries.set(key, entry);
    }
    const current = entry.credential;
    if (!options.renew && current && !current.needsRenewal) return current;
    if (entry.pending) return entry.pending;
    const generation = entry.generation;
    const mintOptions: SpaceCredentialOptions = {};
    if (options.signal) mintOptions.signal = options.signal;
    if (options.renew || current?.needsRenewal) mintOptions.renew = true;
    let pending: Promise<C>;
    pending = Promise.resolve()
      .then(() => this.mint(space, mintOptions))
      .then(
        (credential) => {
          if (this.entries.get(key) === entry && entry.generation === generation) {
            entry.credential = credential;
          }
          if (entry.pending === pending) entry.pending = undefined;
          return credential;
        },
        (error: unknown) => {
          if (entry.pending === pending) entry.pending = undefined;
          throw error;
        },
      );
    entry.pending = pending;
    return pending;
  }

  renew(space: SpaceKey, options: SpaceCredentialOptions = {}): Promise<C> {
    return this.get(space, { ...options, renew: true });
  }

  invalidate(space: SpaceKey): void {
    const key = spaceKey(space);
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.generation += 1;
    this.entries.delete(key);
  }

  /** Clears every cached credential; in-flight mints are not stored afterwards. */
  clear(): void {
    for (const entry of this.entries.values()) {
      entry.generation += 1;
      entry.credential = undefined;
      entry.pending = undefined;
    }
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export interface SpaceCredentialFactoryOptions {
  agent: AccountAgent;
  fetch?: FetchLike;
  didResolver?: BuildSpaceCredentialProviderOptions['didResolver'];
}

export type SpaceCredentialFactory<C extends SpaceCredentialLike = SpaceCredentialLike> = (
  options: SpaceCredentialFactoryOptions,
) => CredentialMint<C>;

/** Production factory: one SDK provider per session, wrapping the DPoP agent. */
export const deviceSpaceCredentialFactory: SpaceCredentialFactory = ({
  agent,
  fetch,
  didResolver,
}) => {
  const provider = buildSpaceCredentialProvider({
    ...(didResolver ? { didResolver } : {}),
    ...(fetch ? { fetch: fetch as typeof globalThis.fetch } : {}),
    delegationTokenProvider: delegationTokenProviderFor(agent),
  });
  return (space, options) => provider(space as unknown as SpaceRef, options);
};

export interface SessionSpaceCredentialsOptions<C extends SpaceCredentialLike = SpaceCredentialLike> {
  agent: AccountAgent;
  fetch?: FetchLike;
  didResolver?: BuildSpaceCredentialProviderOptions['didResolver'];
  /** Test seam replacing the @atproto/lex-space provider factory. */
  factory?: SpaceCredentialFactory<C>;
}

/** Session-scoped credential provider: built once, shared by every space client. */
export class SessionSpaceCredentials<C extends SpaceCredentialLike = SpaceCredentialLike> {
  readonly cache: SpaceCredentialCache<C>;
  readonly provider: CredentialMint<C>;

  constructor(options: SessionSpaceCredentialsOptions<C>) {
    const factory =
      options.factory ??
      (deviceSpaceCredentialFactory as unknown as SpaceCredentialFactory<C>);
    const mint = factory({
      agent: options.agent,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.didResolver ? { didResolver: options.didResolver } : {}),
    });
    this.cache = new SpaceCredentialCache<C>(mint);
    this.provider = this.cache.provider;
  }

  renew(space: SpaceKey, options: SpaceCredentialOptions = {}): Promise<C> {
    return this.cache.renew(space, options);
  }

  clear(): void {
    this.cache.clear();
  }

  /** Set the session clear hook so sign-out drops every credential cache. */
  bindSession(session: SessionManager): () => void {
    return bindCredentialsToSession(session, this);
  }

  /** Pass this single provider to every SpaceClient for the session. */
  toSpaceCredentialProvider(): SpaceCredentialProvider {
    return this.provider as unknown as SpaceCredentialProvider;
  }
}

export function bindCredentialsToSession(
  session: SessionManager,
  credentials: { clear(): void },
): () => void {
  return session.onClear(() => {
    credentials.clear();
  });
}
