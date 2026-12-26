import { describe, expect, it, vi } from 'vitest';
import type { AccountAgent } from '@atproto/lex-space';
import {
  SessionSpaceCredentials,
  SpaceCredentialCache,
  bindCredentialsToSession,
  deviceSpaceCredentialFactory,
  type CredentialMint,
  type SpaceCredentialLike,
  type SpaceCredentialFactory,
} from '../src/data/credentials';
import { SessionManager } from '../src/data/session';

const SPACE_A = 'at:space/did:plc:alice/space.chatmo.community/self';
const SPACE_B = 'at:space/did:plc:bob/space.chatmo.community/self';

interface FakeCredential extends SpaceCredentialLike {
  token: string;
  renewAt: number;
  needsRenewal: boolean;
}

function fakeCredential(token: string, needsRenewal = false): FakeCredential {
  return { token, renewAt: 1_800_000_000, needsRenewal };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SpaceCredentialCache', () => {
  it('caches one credential per space URI and reuses it while fresh', async () => {
    const mint = vi.fn(async (space, options) => fakeCredential(`token:${space.toString()}:${options?.renew ? 'renew' : 'new'}`));
    const cache = new SpaceCredentialCache(mint);
    const first = await cache.get(SPACE_A);
    const second = await cache.get(SPACE_A);
    expect(second).toBe(first);
    expect(mint).toHaveBeenCalledTimes(1);
    expect(mint.mock.calls[0]?.[1]?.renew).toBeUndefined();

    const other = await cache.get(SPACE_B);
    expect(other).not.toBe(first);
    expect(mint).toHaveBeenCalledTimes(2);
    expect(cache.size).toBe(2);
  });

  it('re-mints with renew when needsRenewal becomes true', async () => {
    const credentials = [fakeCredential('first'), fakeCredential('second')];
    const mint = vi.fn(async (_space: { toString(): string }, _options?: { signal?: AbortSignal; renew?: boolean }) => credentials.shift() as FakeCredential);
    const cache = new SpaceCredentialCache(mint);
    const first = await cache.get(SPACE_A);
    expect(first.token).toBe('first');
    first.needsRenewal = true;
    const second = await cache.get(SPACE_A);
    expect(second.token).toBe('second');
    expect(mint).toHaveBeenCalledTimes(2);
    expect(mint.mock.calls[1]?.[1]?.renew).toBe(true);
    expect(second.needsRenewal).toBe(false);
    expect(await cache.get(SPACE_A)).toBe(second);
    expect(mint).toHaveBeenCalledTimes(2);
  });

  it('supports an explicit forced renew even while fresh', async () => {
    const mint = vi.fn(async (_space, options) =>
      fakeCredential(options?.renew ? 'renewed' : 'initial'),
    );
    const cache = new SpaceCredentialCache(mint);
    const initial = await cache.get(SPACE_A);
    expect(initial.token).toBe('initial');
    const renewed = await cache.renew(SPACE_A);
    expect(renewed.token).toBe('renewed');
    expect(mint).toHaveBeenCalledTimes(2);
    expect(mint.mock.calls[1]?.[1]?.renew).toBe(true);
    expect(await cache.get(SPACE_A)).toBe(renewed);
  });

  it('single-flights concurrent mints per space', async () => {
    const pending = deferred<FakeCredential>();
    const mint = vi.fn(() => pending.promise);
    const cache = new SpaceCredentialCache(mint);
    const calls = [cache.get(SPACE_A), cache.get(SPACE_A), cache.provider(SPACE_A)];
    await Promise.resolve();
    expect(mint).toHaveBeenCalledTimes(1);
    const credential = fakeCredential('shared');
    pending.resolve(credential);
    const results = await Promise.all(calls);
    expect(results).toEqual([credential, credential, credential]);
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('clears the cache and ignores in-flight mints that resolve afterwards', async () => {
    const pending = deferred<FakeCredential>();
    const mint = vi.fn()
      .mockImplementationOnce(() => pending.promise)
      .mockImplementationOnce(async () => fakeCredential('fresh'));
    const cache = new SpaceCredentialCache(mint);
    const inFlight = cache.get(SPACE_A);
    cache.clear();
    expect(cache.size).toBe(0);
    const late = fakeCredential('late');
    pending.resolve(late);
    expect(await inFlight).toBe(late);
    const fresh = await cache.get(SPACE_A);
    expect(fresh.token).toBe('fresh');
    expect(mint).toHaveBeenCalledTimes(2);
    expect(await cache.get(SPACE_A)).toBe(fresh);
    expect(mint).toHaveBeenCalledTimes(2);
    cache.clear();
    const again = await cache.get(SPACE_A);
    expect(again).not.toBe(fresh);
    expect(mint).toHaveBeenCalledTimes(3);
  });

  it('allows a retry after a failed mint', async () => {
    const mint = vi.fn()
      .mockRejectedValueOnce(new Error('mint failed'))
      .mockResolvedValueOnce(fakeCredential('retry-ok'));
    const cache = new SpaceCredentialCache(mint);
    await expect(cache.get(SPACE_A)).rejects.toThrow('mint failed');
    const recovered = await cache.get(SPACE_A);
    expect(recovered.token).toBe('retry-ok');
    expect(mint).toHaveBeenCalledTimes(2);
  });
});

describe('SessionSpaceCredentials', () => {
  it('builds the provider once per session and shares it across operations', async () => {
    const mint: CredentialMint = vi.fn(async () => fakeCredential('session-credential'));
    const factory: SpaceCredentialFactory = vi.fn(() => mint);
    const agent = { did: 'did:plc:alice' } as unknown as AccountAgent;
    const credentials = new SessionSpaceCredentials({ agent, factory });
    expect(factory).toHaveBeenCalledTimes(1);
    const providerA = credentials.toSpaceCredentialProvider();
    const providerB = credentials.toSpaceCredentialProvider();
    expect(providerA).toBe(providerB);
    const first = await providerA({ toString: () => SPACE_A } as never);
    const second = await providerB({ toString: () => SPACE_A } as never);
    expect(second).toBe(first);
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('clears the credential cache on sign-out through the session clear hook', async () => {
    const mint = vi.fn(async () => fakeCredential(`cred-${mint.mock.calls.length}`));
    const factory: SpaceCredentialFactory = vi.fn(() => mint);
    const agent = { did: 'did:plc:alice' } as unknown as AccountAgent;
    const credentials = new SessionSpaceCredentials({ agent, factory });
    const manager = new SessionManager();
    bindCredentialsToSession(manager, credentials);
    await manager.establish({
      did: 'did:plc:alice',
      fetchHandler: async () => new Response('ok'),
    });
    const space = { toString: () => SPACE_A };
    const first = await credentials.provider(space);
    await manager.clear();
    const second = await credentials.provider(space);
    expect(second).not.toBe(first);
    expect(mint).toHaveBeenCalledTimes(2);
  });

  it('exposes the production SDK factory function', () => {
    expect(typeof deviceSpaceCredentialFactory).toBe('function');
  });
});
