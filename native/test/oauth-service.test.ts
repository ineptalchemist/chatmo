import { describe, expect, it } from 'vitest';
import type { OAuthClientOptions } from '@atproto/oauth-client';
import {
  ACTIVE_SUB_KEY,
  METADATA_URL_KEY,
  PENDING_STATES_KEY,
  sessionKey,
} from '../src/oauth-store';
import {
  AuthError,
  NativeOAuthService,
  isClientMetadataUrl,
  loadClientMetadata,
  parseCallbackUrl,
  REDIRECT_URI,
} from '../src/oauth-client';
import type { FetchLike } from '../src/handle-resolver';
import { FakeSecretStore } from './fake-secret-store';

const METADATA_URL = 'https://metadata.example/native/client-metadata.json';
const ISSUER = 'https://pds.example';
const DID = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const HANDLE = 'alice.bsky.social';

const clientMetadata = {
  client_id: METADATA_URL,
  client_name: 'chatmo',
  client_uri: 'https://chatmo.space',
  redirect_uris: [REDIRECT_URI],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  scope: 'atproto',
  token_endpoint_auth_method: 'none',
  application_type: 'native',
  dpop_bound_access_tokens: true,
};

const asMetadata = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/oauth/authorize`,
  token_endpoint: `${ISSUER}/oauth/token`,
  revocation_endpoint: `${ISSUER}/oauth/revoke`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
  dpop_signing_alg_values_supported: ['ES256'],
  code_challenge_methods_supported: ['S256'],
  scopes_supported: ['atproto'],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
};

const didDoc = {
  '@context': ['https://www.w3.org/ns/did/v1'],
  id: DID,
  alsoKnownAs: [`at://${HANDLE}`],
  verificationMethod: [
    {
      id: `${DID}#atproto`,
      type: 'Multikey',
      controller: DID,
      publicKeyMultibase: 'zQ3shokFTS3brHcDQrn82RUDfCZESWL1ZdCEJwekUDPQiYBme',
    },
  ],
  service: [
    {
      id: `${DID}#atproto_pds`,
      type: 'AtprotoPersonalDataServer',
      serviceEndpoint: ISSUER,
    },
  ],
};

type FetchCall = { url: string; method: string; headers: Record<string, string>; body: string };
type FetchHandler = (call: FetchCall) => Response | Promise<Response>;

function makeFetch(handler: FetchHandler): { fetch: FetchLike; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetch: FetchLike = async (input, init) => {
    const request = input instanceof Request ? input : null;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : request!.url;
    const method = init?.method ?? request?.method ?? 'GET';
    const headers = new Headers(init?.headers ?? request?.headers ?? {});
    let body = typeof init?.body === 'string' ? init.body : '';
    if (!body && request && method !== 'GET' && method !== 'HEAD') {
      body = await request.clone().text();
    }
    const call: FetchCall = {
      url,
      method,
      headers: Object.fromEntries(headers.entries()),
      body,
    };
    calls.push(call);
    return await handler(call);
  };
  return { fetch, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function happyHandler(overrides: Partial<Record<string, () => Response>> = {}): FetchHandler {
  return (call) => {
    const path = new URL(call.url).pathname;
    const key = `${call.method} ${path}`;
    const override = overrides[key];
    if (override) return override();
    if (call.url === METADATA_URL) return json(clientMetadata);
    if (path === '/.well-known/oauth-protected-resource') {
      return json({ resource: ISSUER, authorization_servers: [ISSUER] });
    }
    if (path === '/.well-known/oauth-authorization-server') return json(asMetadata);
    if (path === '/oauth/token') {
      return json({
        access_token: 'test-access-token',
        refresh_token: 'test-refresh-token',
        token_type: 'DPoP',
        scope: 'atproto',
        sub: DID,
        expires_in: 3600,
      });
    }
    if (path === '/oauth/revoke') return json({});
    throw new Error(`Unexpected fetch ${call.method} ${call.url}`);
  };
}

function identityResolver(): NonNullable<OAuthClientOptions['identityResolver']> {
  return {
    async resolve(input: string) {
      if (input !== HANDLE && input !== DID && input !== `@${HANDLE}`) {
        throw new Error('unknown identity');
      }
      return { did: DID, didDoc, handle: HANDLE };
    },
  } as unknown as NonNullable<OAuthClientOptions['identityResolver']>;
}

function makeService(
  secretStore: FakeSecretStore,
  options: { fetch: FetchLike; now?: () => number; pendingTtlMs?: number; metadataUrl?: string | null } = { fetch: happyHandler() as unknown as FetchLike },
) {
  const fetch = options.fetch;
  return new NativeOAuthService({
    secretStore,
    metadataUrl: options.metadataUrl === null ? undefined : (options.metadataUrl ?? METADATA_URL),
    fetch,
    oauthFetch: fetch,
    identityResolver: identityResolver(),
    pendingTtlMs: options.pendingTtlMs,
    now: options.now,
  });
}

describe('callback URL parsing', () => {
  it('accepts only the exact space.chatmo:/callback redirect URI', () => {
    expect(parseCallbackUrl('space.chatmo:/callback?code=x&state=y')?.searchParams.get('code')).toBe('x');
    expect(parseCallbackUrl('space.chatmo:/callback?error=access_denied')?.searchParams.get('error')).toBe('access_denied');
    for (const bad of [
      'space.chatmo:/callback/extra',
      'space.chatmo:/other?code=x',
      'space.chatmo://callback?code=x',
      'space.chatmo:callback?code=x',
      'https://space.chatmo/callback?code=x',
      'space.chatmo.spike:/callback?code=x',
      'not a url',
      '',
    ]) {
      expect(parseCallbackUrl(bad), bad).toBeNull();
    }
  });
});

describe('client metadata loading', () => {
  it('accepts an https discoverable metadata document for the native public client', async () => {
    const { fetch } = makeFetch(happyHandler());
    const loaded = await loadClientMetadata(METADATA_URL, { fetch });
    expect(loaded.canonicalUrl).toBe(METADATA_URL);
    expect(loaded.metadata.client_id).toBe(METADATA_URL);
    expect(loaded.metadata.redirect_uris).toEqual([REDIRECT_URI]);
  });

  it('rejects invalid URLs and invalid metadata documents', async () => {
    expect(isClientMetadataUrl(METADATA_URL)).toBe(true);
    expect(isClientMetadataUrl('http://metadata.example/client.json')).toBe(false);
    expect(isClientMetadataUrl('https://user:pass@metadata.example/client.json')).toBe(false);
    expect(isClientMetadataUrl('https://metadata.example/client.json?x=1')).toBe(false);

    await expect(loadClientMetadata('http://metadata.example/client.json')).rejects.toMatchObject({
      code: 'client_metadata_url_invalid',
    });

    const badDocs: Array<Record<string, unknown>> = [
      { ...clientMetadata, client_id: 'https://metadata.example/other.json' },
      { ...clientMetadata, redirect_uris: ['space.chatmo:/other'] },
      { ...clientMetadata, application_type: 'web' },
      { ...clientMetadata, token_endpoint_auth_method: 'client_secret_basic' },
      { ...clientMetadata, dpop_bound_access_tokens: false },
    ];
    for (const doc of badDocs) {
      const { fetch } = makeFetch(() => json(doc));
      await expect(loadClientMetadata(METADATA_URL, { fetch })).rejects.toBeInstanceOf(AuthError);
    }

    const failing = makeFetch(() => new Response('nope', { status: 500 }));
    await expect(loadClientMetadata(METADATA_URL, { fetch: failing.fetch })).rejects.toMatchObject({
      code: 'client_metadata_fetch_failed',
    });
  });
});

describe('native OAuth lifecycle across simulated process restarts', () => {
  it('persists pending auth before browser open, completes cold-start callback, restores session, and wipes on sign-out', async () => {
    const map = new Map<string, string>();
    const handler = happyHandler();
    const { fetch, calls } = makeFetch(handler);

    // Process 1: start sign-in.
    const service1 = makeService(new FakeSecretStore(map), { fetch });
    const authUrl = await service1.startSignIn('  @Alice.Bsky.Social ');
    const parsed = new URL(authUrl);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(`${ISSUER}/oauth/authorize`);
    expect(parsed.searchParams.get('client_id')).toBe(METADATA_URL);
    expect(parsed.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('response_mode')).toBe('query');
    expect(parsed.searchParams.get('login_hint')).toBe(HANDLE);
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('code_challenge')).toBeTruthy();
    const state = parsed.searchParams.get('state');
    expect(state).toBeTruthy();
    // Pending state (including PKCE verifier + DPoP key) is on disk before the
    // browser is opened, and no session exists yet.
    expect(map.has(PENDING_STATES_KEY)).toBe(true);
    const pending = JSON.parse(map.get(PENDING_STATES_KEY) as string);
    const pendingRecord = pending.states[state as string];
    expect(pendingRecord.verifier).toBeTruthy();
    expect(pendingRecord.iss).toBe(ISSUER);
    expect(JSON.parse(pendingRecord.dpopKey).kty).toBe('EC');
    expect(map.has(ACTIVE_SUB_KEY)).toBe(false);
    expect(map.get(METADATA_URL_KEY)).toBe(METADATA_URL);

    // Process 2: cold start from the callback deep link.
    const savedMetadataUrl = await service1.stores.readMetadataUrl();
    expect(savedMetadataUrl).toBe(METADATA_URL);
    const service2 = makeService(new FakeSecretStore(map), { fetch, metadataUrl: savedMetadataUrl });
    const callbackUrl =
      `space.chatmo:/callback?code=test-code&state=${encodeURIComponent(state as string)}` +
      `&iss=${encodeURIComponent(ISSUER)}`;
    const session = await service2.handleCallback(callbackUrl);
    expect(session.did).toBe(DID);
    expect(map.has(sessionKey(DID))).toBe(true);
    expect(map.get(ACTIVE_SUB_KEY)).toBe(DID);
    // Pending state was consumed and removed.
    const pendingRaw = map.get(PENDING_STATES_KEY);
    if (pendingRaw !== undefined) {
      expect(pendingRaw).not.toContain(state as string);
      expect(JSON.parse(pendingRaw).states).toEqual({});
    }
    // The token exchange used the persisted PKCE verifier and DPoP key.
    const tokenCall = calls.find((c) => c.url.endsWith('/oauth/token'));
    expect(tokenCall).toBeDefined();
    expect(tokenCall?.headers.dpop).toBeTruthy();
    const body = new URLSearchParams(tokenCall?.body ?? '');
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('test-code');
    expect(body.get('code_verifier')).toBeTruthy();
    expect(body.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(body.get('client_id')).toBe(METADATA_URL);
    expect(tokenCall?.body).not.toContain('client_secret');

    // Process 3: session restore after another force-stop.
    const service3 = makeService(new FakeSecretStore(map), { fetch, metadataUrl: savedMetadataUrl });
    const restored = await service3.restoreSession();
    expect(restored?.did).toBe(DID);
    const info = await restored!.getTokenInfo(false);
    expect(info.sub).toBe(DID);
    expect(info.scope).toBe('atproto');
    expect(info.expired).toBe(false);

    // Sign out revokes the token at the PDS and wipes local secrets.
    const result = await service3.signOut();
    expect(result.revoked).toBe(true);
    const revokeCall = calls.find((c) => c.url.endsWith('/oauth/revoke'));
    expect(revokeCall).toBeDefined();
    expect(revokeCall?.headers.dpop).toBeTruthy();
    expect(revokeCall?.body).toContain('token=test-access-token');
    expect(map.size).toBe(0);

    // Process 4: nothing left to restore.
    const service4 = makeService(new FakeSecretStore(map), { fetch, metadataUrl: savedMetadataUrl });
    await expect(service4.restoreSession()).resolves.toBeNull();
  });

  it('does not open the browser path when pending state cannot be persisted', async () => {
    const map = new Map<string, string>();
    const fake = new FakeSecretStore(map);
    fake.failSet.add(PENDING_STATES_KEY);
    const { fetch } = makeFetch(happyHandler());
    const service = makeService(fake, { fetch });
    await expect(service.startSignIn(HANDLE)).rejects.toMatchObject({ code: 'sign_in_failed' });
    expect(map.has(PENDING_STATES_KEY)).toBe(false);
  });

  it('rejects callbacks when pending state is missing, corrupt or expired', async () => {
    const { fetch } = makeFetch(happyHandler());

    // Missing state.
    const mapMissing = new Map<string, string>([[METADATA_URL_KEY, METADATA_URL]]);
    const missing = makeService(new FakeSecretStore(mapMissing), { fetch });
    await expect(
      missing.handleCallback(`space.chatmo:/callback?code=c&state=unknown&iss=${encodeURIComponent(ISSUER)}`),
    ).rejects.toMatchObject({ code: 'callback_failed' });
    expect(mapMissing.has(sessionKey(DID))).toBe(false);

    // Corrupt pending blob.
    const mapCorrupt = new Map<string, string>([
      [METADATA_URL_KEY, METADATA_URL],
      [PENDING_STATES_KEY, '{broken'],
    ]);
    const corrupt = makeService(new FakeSecretStore(mapCorrupt), { fetch });
    await expect(
      corrupt.handleCallback(`space.chatmo:/callback?code=c&state=any&iss=${encodeURIComponent(ISSUER)}`),
    ).rejects.toMatchObject({ code: 'callback_failed' });
    expect(mapCorrupt.has(PENDING_STATES_KEY)).toBe(false);
    expect(mapCorrupt.has(sessionKey(DID))).toBe(false);

    // Expired state.
    let now = 1_000_000;
    const mapExpired = new Map<string, string>();
    const expired = makeService(new FakeSecretStore(mapExpired), {
      fetch,
      now: () => now,
      pendingTtlMs: 1_000,
    });
    const authUrl = await expired.startSignIn(HANDLE);
    const state = new URL(authUrl).searchParams.get('state') as string;
    now += 1_001;
    const expiredAgain = makeService(new FakeSecretStore(mapExpired), {
      fetch,
      now: () => now,
      pendingTtlMs: 1_000,
    });
    await expect(
      expiredAgain.handleCallback(
        `space.chatmo:/callback?code=c&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(ISSUER)}`,
      ),
    ).rejects.toMatchObject({ code: 'callback_failed' });
    expect(mapExpired.has(sessionKey(DID))).toBe(false);
  });

  it('handles corrupt or unreadable stored session blobs by failing closed', async () => {
    const { fetch } = makeFetch(happyHandler());
    const runFlow = async (map: Map<string, string>) => {
      const service = makeService(new FakeSecretStore(map), { fetch });
      const authUrl = await service.startSignIn(HANDLE);
      const state = new URL(authUrl).searchParams.get('state') as string;
      await service.handleCallback(
        `space.chatmo:/callback?code=c&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(ISSUER)}`,
      );
    };

    // Corrupt JSON session record.
    const map1 = new Map<string, string>();
    await runFlow(map1);
    map1.set(sessionKey(DID), '{not-json');
    const restore1 = makeService(new FakeSecretStore(map1), { fetch });
    await expect(restore1.restoreSession()).resolves.toBeNull();
    expect(map1.has(sessionKey(DID))).toBe(false);
    expect(map1.has(ACTIVE_SUB_KEY)).toBe(false);

    // Native decrypt failure on the session blob.
    const map2 = new Map<string, string>();
    await runFlow(map2);
    const fake2 = new FakeSecretStore(map2);
    fake2.failGet.add(sessionKey(DID));
    const restore2 = makeService(fake2, { fetch });
    await expect(restore2.restoreSession()).resolves.toBeNull();
    expect(map2.has(sessionKey(DID))).toBe(false);
    expect(map2.has(ACTIVE_SUB_KEY)).toBe(false);
  });

  it('wipes local secrets on sign-out even when revocation fails', async () => {
    const map = new Map<string, string>();
    const handler = happyHandler({
      'POST /oauth/revoke': () => new Response('failure', { status: 500 }),
    });
    const { fetch } = makeFetch(handler);
    const service = makeService(new FakeSecretStore(map), { fetch });
    const authUrl = await service.startSignIn(HANDLE);
    const state = new URL(authUrl).searchParams.get('state') as string;
    await service.handleCallback(
      `space.chatmo:/callback?code=c&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(ISSUER)}`,
    );
    expect(map.size).toBeGreaterThan(0);
    const result = await service.signOut();
    expect(result.revoked).toBe(true);
    expect(map.size).toBe(0);
  });

  it('still clears local secrets when the client cannot be configured for sign-out', async () => {
    const map = new Map<string, string>();
    map.set(ACTIVE_SUB_KEY, DID);
    map.set(sessionKey(DID), 'ciphertext');
    const service = new NativeOAuthService({
      secretStore: new FakeSecretStore(map),
      metadataUrl: undefined,
      fetch: makeFetch(happyHandler()).fetch,
    });
    const result = await service.signOut();
    expect(result.revoked).toBe(false);
    expect(map.size).toBe(0);
  });

  it('validates handles and configuration before touching the network', async () => {
    const { fetch, calls } = makeFetch(happyHandler());
    const configured = makeService(new FakeSecretStore(new Map()), { fetch });
    await expect(configured.startSignIn('not a handle')).rejects.toMatchObject({
      code: 'invalid_handle',
    });
    expect(calls).toHaveLength(0);

    const unconfigured = new NativeOAuthService({
      secretStore: new FakeSecretStore(new Map()),
      metadataUrl: undefined,
      fetch,
    });
    await expect(unconfigured.startSignIn(HANDLE)).rejects.toMatchObject({
      code: 'client_unconfigured',
    });
    await expect(
      unconfigured.handleCallback(`space.chatmo:/callback?code=c&state=s&iss=${encodeURIComponent(ISSUER)}`),
    ).rejects.toMatchObject({ code: 'client_unconfigured' });
  });
});
