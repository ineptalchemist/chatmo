import { describe, expect, it } from 'vitest';
import type { Key, Session, TokenSet } from '@atproto/oauth-client';
import { JoseKey } from '@atproto/jwk-jose';
import {
  ACTIVE_SUB_KEY,
  METADATA_URL_KEY,
  OAuthSecureStores,
  PENDING_STATES_KEY,
  sessionKey,
} from '../src/oauth-store';
import { joseDpopKeyCodec } from '../src/runtime';
import { SecretStoreError } from '../src/secret-store';
import { FakeSecretStore } from './fake-secret-store';

const DID = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const NOW = 1_800_000_000_000;

async function makeKey(kid = 'key-1'): Promise<Key> {
  const key = await JoseKey.generate(['ES256']);
  return JoseKey.fromJWK({ ...key.jwk, kid });
}

function tokenSet(overrides: Partial<TokenSet> = {}): TokenSet {
  return {
    iss: 'https://bsky.social',
    sub: DID,
    aud: 'https://bsky.social',
    scope: 'atproto',
    refresh_token: 'refresh-token-value',
    access_token: 'access-token-value',
    token_type: 'DPoP',
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    ...overrides,
  };
}

function makeSession(key: Key, overrides: Partial<TokenSet> = {}): Session {
  return {
    dpopKey: key,
    authMethod: { method: 'none' },
    tokenSet: tokenSet(overrides),
  };
}

describe('OAuthSecureStores pending auth state', () => {
  it('persists pending state across a simulated process restart', async () => {
    const map = new Map<string, string>();
    const now = () => NOW;
    const store1 = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now });
    const key = await makeKey();
    await store1.stateStore.set('state-1', {
      iss: 'https://bsky.social',
      dpopKey: key,
      authMethod: { method: 'none' },
      verifier: 'pkce-verifier-value',
      appState: 'app-state',
    });

    // A new instance reading the same map represents a cold start.
    const store2 = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now });
    const restored = await store2.stateStore.get('state-1');
    expect(restored).toBeDefined();
    expect(restored?.iss).toBe('https://bsky.social');
    expect(restored?.verifier).toBe('pkce-verifier-value');
    expect(restored?.appState).toBe('app-state');
    expect(restored?.authMethod).toEqual({ method: 'none' });
    expect(restored?.dpopKey.kid).toBe(key.kid);
    expect(restored?.dpopKey.isPrivate).toBe(true);

    await store2.stateStore.del('state-1');
    const store3 = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now });
    expect(await store3.stateStore.get('state-1')).toBeUndefined();
  });

  it('expires and prunes stale pending state records', async () => {
    const map = new Map<string, string>();
    let now = NOW;
    const store = new OAuthSecureStores({
      secretStore: new FakeSecretStore(map),
      now: () => now,
      pendingTtlMs: 60_000,
    });
    const key = await makeKey();
    await store.stateStore.set('stale', {
      iss: 'https://bsky.social',
      dpopKey: key,
      authMethod: { method: 'none' },
      verifier: 'v',
    });
    await store.stateStore.set('fresh', {
      iss: 'https://bsky.social',
      dpopKey: key,
      authMethod: { method: 'none' },
      verifier: 'v2',
    });
    now += 60_001;
    await store.stateStore.set('fresh-reset', {
      iss: 'https://bsky.social',
      dpopKey: key,
      authMethod: { method: 'none' },
      verifier: 'v3',
    });
    // stale was pruned on the later set; refresh its timestamp test directly:
    expect(await store.stateStore.get('stale')).toBeUndefined();
    const raw = map.get(PENDING_STATES_KEY);
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('stale');
    expect(raw).toContain('fresh-reset');
  });

  it('returns undefined and clears corrupt pending blobs and corrupt DPoP keys', async () => {
    for (const corrupt of [
      'not json',
      '{"v":2,"states":{}}',
      JSON.stringify({ v: 1, states: { s: { v: 1, iss: 'x', verifier: 'v', dpopKey: 'not-a-jwk', authMethod: { method: 'none' }, createdAt: NOW } } }),
    ]) {
      const map = new Map<string, string>([[PENDING_STATES_KEY, corrupt]]);
      const store = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
      await expect(store.stateStore.get('s')).resolves.toBeUndefined();
      const raw = map.get(PENDING_STATES_KEY);
      if (raw !== undefined) {
        expect(raw).not.toContain('not-a-jwk');
      }
    }
    const map = new Map<string, string>([[PENDING_STATES_KEY, '{broken']]);
    const store = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
    await expect(store.stateStore.get('missing')).resolves.toBeUndefined();
    expect(map.has(PENDING_STATES_KEY)).toBe(false);
  });

  it('fails closed when the encrypted pending blob cannot be read', async () => {
    const map = new Map<string, string>([[PENDING_STATES_KEY, 'ciphertext']]);
    const fake = new FakeSecretStore(map);
    fake.failGet.add(PENDING_STATES_KEY);
    const store = new OAuthSecureStores({ secretStore: fake, now: () => NOW });
    await expect(store.stateStore.get('any')).resolves.toBeUndefined();
    expect(map.has(PENDING_STATES_KEY)).toBe(false);
  });

  it('propagates write failures so pending auth is never considered durable', async () => {
    const map = new Map<string, string>();
    const fake = new FakeSecretStore(map);
    fake.failSet.add(PENDING_STATES_KEY);
    const store = new OAuthSecureStores({ secretStore: fake, now: () => NOW });
    const key = await makeKey();
    await expect(
      store.stateStore.set('s', {
        iss: 'https://bsky.social',
        dpopKey: key,
        authMethod: { method: 'none' },
        verifier: 'v',
      }),
    ).rejects.toBeInstanceOf(SecretStoreError);
    expect(map.has(PENDING_STATES_KEY)).toBe(false);
  });
});

describe('OAuthSecureStores session store', () => {
  it('persists session JSON, DPoP key and active DID across restart', async () => {
    const map = new Map<string, string>();
    const store1 = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
    const key = await makeKey();
    await store1.sessionStore.set(DID, makeSession(key));
    expect(await store1.getActiveSub()).toBe(DID);

    const store2 = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
    expect(await store2.getActiveSub()).toBe(DID);
    const restored = await store2.sessionStore.get(DID);
    expect(restored).toBeDefined();
    expect(restored?.tokenSet.access_token).toBe('access-token-value');
    expect(restored?.tokenSet.refresh_token).toBe('refresh-token-value');
    expect(restored?.authMethod).toEqual({ method: 'none' });
    expect(restored?.dpopKey.kid).toBe(key.kid);
    // Key codec round-trips to a usable private key.
    const jwt = await restored?.dpopKey.createJwt({ alg: 'ES256' }, { sub: 'test' });
    expect(typeof jwt).toBe('string');
  });

  it('rejects mismatched subjects and wipes the active marker on delete', async () => {
    const map = new Map<string, string>();
    const store = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
    const key = await makeKey();
    await expect(store.sessionStore.set(DID, makeSession(key))).resolves.toBeUndefined();
    await expect(
      store.sessionStore.set('did:plc:different', makeSession(key)),
    ).rejects.toThrow('Session subject mismatch');
    await store.sessionStore.del(DID);
    expect(await store.getActiveSub()).toBeNull();
    expect(map.has(sessionKey(DID))).toBe(false);
    expect(map.has(ACTIVE_SUB_KEY)).toBe(false);
  });

  it('handles corrupt or missing session blobs without using them', async () => {
    const key = await makeKey();
    const good = {
      v: 1,
      dpopKey: joseDpopKeyCodec.serialize(key),
      authMethod: { method: 'none' },
      tokenSet: tokenSet(),
    };
    const corruptions = [
      'not-json',
      JSON.stringify({ ...good, v: 2 }),
      JSON.stringify({ ...good, dpopKey: 'not-a-jwk' }),
      JSON.stringify({ ...good, tokenSet: { ...good.tokenSet, token_type: 'Bearer' } }),
      JSON.stringify({ ...good, tokenSet: { ...good.tokenSet, access_token: '' } }),
      JSON.stringify({ ...good, authMethod: { method: 'client_secret', secret: 'x' } }),
    ];
    for (const corrupted of corruptions) {
      const map = new Map<string, string>([
        [sessionKey(DID), corrupted],
        [ACTIVE_SUB_KEY, DID],
      ]);
      const store = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
      await expect(store.sessionStore.get(DID)).resolves.toBeUndefined();
      expect(map.has(sessionKey(DID))).toBe(false);
      expect(map.has(ACTIVE_SUB_KEY)).toBe(false);
    }

    // Missing session with a lingering active marker clears the marker.
    const map = new Map<string, string>([[ACTIVE_SUB_KEY, DID]]);
    const store = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
    await expect(store.sessionStore.get(DID)).resolves.toBeUndefined();
    expect(map.has(ACTIVE_SUB_KEY)).toBe(false);
  });

  it('fails closed on decrypt errors for session and active marker', async () => {
    const map = new Map<string, string>([
      [sessionKey(DID), 'ciphertext'],
      [ACTIVE_SUB_KEY, DID],
    ]);
    const fake = new FakeSecretStore(map);
    fake.failGet.add(sessionKey(DID));
    const store = new OAuthSecureStores({ secretStore: fake, now: () => NOW });
    expect(await store.getActiveSub()).toBe(DID);
    await expect(store.sessionStore.get(DID)).resolves.toBeUndefined();
    expect(map.has(sessionKey(DID))).toBe(false);
    expect(map.has(ACTIVE_SUB_KEY)).toBe(false);

    const map2 = new Map<string, string>([[ACTIVE_SUB_KEY, DID]]);
    const fake2 = new FakeSecretStore(map2);
    fake2.failGet.add(ACTIVE_SUB_KEY);
    const store2 = new OAuthSecureStores({ secretStore: fake2, now: () => NOW });
    await expect(store2.getActiveSub()).resolves.toBeNull();
    expect(map2.has(ACTIVE_SUB_KEY)).toBe(false);
  });

  it('clears every secret entry and metadata URL on clearAll', async () => {
    const map = new Map<string, string>();
    const store = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
    const key = await makeKey();
    await store.saveMetadataUrl('https://chatmo.space/native/client-metadata.json');
    await store.sessionStore.set(DID, makeSession(key));
    await store.stateStore.set('pending', {
      iss: 'https://bsky.social',
      dpopKey: key,
      authMethod: { method: 'none' },
      verifier: 'v',
    });
    expect(await store.readMetadataUrl()).toBe('https://chatmo.space/native/client-metadata.json');
    await store.clearAll();
    expect(map.size).toBe(0);
    expect(await store.getActiveSub()).toBeNull();
    expect(await store.readMetadataUrl()).toBeNull();
    expect(await store.sessionStore.get(DID)).toBeUndefined();
    expect(await store.stateStore.get('pending')).toBeUndefined();
  });

  it('rejects non-https metadata URLs when reading them back', async () => {
    const map = new Map<string, string>([[METADATA_URL_KEY, 'http://chatmo.space/native/client-metadata.json']]);
    const store = new OAuthSecureStores({ secretStore: new FakeSecretStore(map), now: () => NOW });
    expect(await store.readMetadataUrl()).toBeNull();
    expect(map.has(METADATA_URL_KEY)).toBe(false);
  });
});
