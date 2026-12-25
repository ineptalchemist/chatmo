import {
  OAuthClient,
  isExpectedSessionError,
  type Key,
  type OAuthClientMetadataInput,
  type OAuthClientOptions,
  type OAuthSession,
  type RuntimeImplementation,
} from '@atproto/oauth-client';
import {
  createDeviceHandleResolver,
  normalizeHandle,
  InvalidHandleError,
  type DeviceHandleResolver,
  type FetchLike,
} from './handle-resolver';
import { OAuthSecureStores } from './oauth-store';
import { joseDpopKeyCodec, createRuntimeImplementation, type DpopKeyCodec } from './runtime';
import type { SecretStore } from './secret-store';

export const CALLBACK_SCHEME = 'space.chatmo';
export const CALLBACK_PATH = '/callback';
export const REDIRECT_URI = 'space.chatmo:/callback';

export type AuthErrorCode =
  | 'invalid_handle'
  | 'client_unconfigured'
  | 'client_metadata_url_invalid'
  | 'client_metadata_fetch_failed'
  | 'client_metadata_invalid'
  | 'handle_resolution_failed'
  | 'sign_in_failed'
  | 'callback_url_invalid'
  | 'callback_failed'
  | 'session_restore_failed'
  | 'sign_out_failed'
  | 'secret_store_unavailable';

/** User-safe auth error: codes only, never callback URLs, codes or tokens. */
export class AuthError extends Error {
  readonly code: AuthErrorCode;
  constructor(code: AuthErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AuthError';
    this.code = code;
  }
}

export function parseCallbackUrl(rawUrl: string): URL | null {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${CALLBACK_SCHEME}:`) return null;
  if (url.hostname !== '' || url.username !== '' || url.password !== '') return null;
  if (url.pathname !== CALLBACK_PATH) return null;
  return url;
}

export function isClientMetadataUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    return false;
  }
}

/**
 * Load the public OAuth client metadata document. The metadata URL is the
 * client_id; production hosting (#96) will serve /native/client-metadata.json
 * from chatmo.space, and nothing here bakes in a placeholder production route.
 */
export async function loadClientMetadata(
  metadataUrl: string,
  options: { fetch?: FetchLike } = {},
): Promise<{ metadata: OAuthClientMetadataInput; canonicalUrl: string }> {
  if (!isClientMetadataUrl(metadataUrl)) {
    throw new AuthError('client_metadata_url_invalid', 'Client metadata URL must be https');
  }
  const canonicalUrl = new URL(metadataUrl).href;
  const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike);
  let metadata: OAuthClientMetadataInput;
  try {
    metadata = await OAuthClient.fetchMetadata({
      clientId: canonicalUrl as Parameters<typeof OAuthClient.fetchMetadata>[0]['clientId'],
      safeFetch: fetchFn as never,
    });
  } catch (err) {
    throw new AuthError('client_metadata_fetch_failed', 'Client metadata could not be loaded', {
      cause: err,
    });
  }
  if (metadata.client_id !== canonicalUrl) {
    throw new AuthError('client_metadata_invalid', 'Client metadata client_id mismatch');
  }
  if (!metadata.redirect_uris.includes(REDIRECT_URI)) {
    throw new AuthError('client_metadata_invalid', 'Client metadata redirect_uris missing callback');
  }
  if (metadata.application_type !== 'native') {
    throw new AuthError('client_metadata_invalid', 'Client metadata must be a native client');
  }
  if (metadata.token_endpoint_auth_method !== 'none') {
    throw new AuthError('client_metadata_invalid', 'Client metadata must be a public client');
  }
  if (metadata.dpop_bound_access_tokens === false) {
    throw new AuthError('client_metadata_invalid', 'DPoP-bound tokens are required');
  }
  return { metadata, canonicalUrl };
}

export interface OAuthServiceOptions {
  secretStore: SecretStore;
  metadataUrl?: string;
  /** Preloaded metadata, mainly for tests; when set the URL is still used as client_id. */
  clientMetadata?: OAuthClientMetadataInput;
  metadataUrlForClient?: string;
  fetch?: FetchLike;
  oauthFetch?: FetchLike;
  handleResolver?: DeviceHandleResolver;
  identityResolver?: OAuthClientOptions['identityResolver'];
  dohEndpoint?: string;
  now?: () => number;
  pendingTtlMs?: number;
  keyCodec?: DpopKeyCodec;
  runtimeImplementation?: RuntimeImplementation;
  createKey?: (algs: string[]) => Promise<Key>;
  resolveWellKnownOutside?: boolean;
}

export class NativeOAuthService {
  readonly stores: OAuthSecureStores;
  private readonly metadataUrl: string | undefined;
  private readonly preloadedMetadata: OAuthClientMetadataInput | undefined;
  private readonly fetchFn: FetchLike;
  private readonly oauthFetch: FetchLike | undefined;
  private readonly handleResolver: DeviceHandleResolver;
  private readonly identityResolver: OAuthClientOptions['identityResolver'];
  private readonly runtime: RuntimeImplementation;
  private clientPromise: Promise<OAuthClient> | null = null;

  constructor(options: OAuthServiceOptions) {
    this.stores = new OAuthSecureStores({
      secretStore: options.secretStore,
      keyCodec: options.keyCodec ?? joseDpopKeyCodec,
      pendingTtlMs: options.pendingTtlMs,
      now: options.now,
    });
    this.metadataUrl = options.metadataUrl;
    this.preloadedMetadata = options.clientMetadata;
    this.fetchFn = options.fetch ?? (globalThis.fetch as FetchLike);
    this.oauthFetch = options.oauthFetch;
    this.identityResolver = options.identityResolver;
    this.handleResolver =
      options.handleResolver ??
      createDeviceHandleResolver({
        fetch: options.fetch,
        dohEndpoint: options.dohEndpoint,
        now: options.now,
      });
    this.runtime =
      options.runtimeImplementation ??
      createRuntimeImplementation({
        ...(options.createKey ? { createKey: options.createKey } : {}),
      });
  }

  /** Sign in starts only after the pending state is durably persisted. */
  async startSignIn(handleInput: string): Promise<string> {
    let handle: string;
    try {
      handle = normalizeHandle(handleInput);
    } catch (err) {
      if (err instanceof InvalidHandleError) {
        throw new AuthError('invalid_handle', 'Enter a valid handle (for example alice.bsky.social)');
      }
      throw new AuthError('invalid_handle', 'Enter a valid handle');
    }
    const client = await this.ensureClient();
    if (this.metadataUrl) {
      try {
        await this.stores.saveMetadataUrl(this.clientMetadataUrl);
      } catch (err) {
        throw new AuthError('secret_store_unavailable', 'Auth configuration could not be stored', {
          cause: err,
        });
      }
    }
    try {
      const url = await client.authorize(handle, { redirect_uri: REDIRECT_URI });
      return url.href;
    } catch (err) {
      throw new AuthError('sign_in_failed', 'Sign-in could not be started', { cause: err });
    }
  }

  async handleCallback(rawUrl: string): Promise<OAuthSession> {
    const url = parseCallbackUrl(rawUrl);
    if (!url) {
      throw new AuthError('callback_url_invalid', 'Callback URL is not a chatmo auth callback');
    }
    let client: OAuthClient;
    try {
      client = await this.ensureClient();
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError('client_unconfigured', 'OAuth client is not configured');
    }
    try {
      const { session } = await client.callback(url.searchParams, {
        redirect_uri: REDIRECT_URI,
      });
      return session;
    } catch (err) {
      throw new AuthError('callback_failed', 'Sign-in could not be completed', { cause: err });
    }
  }

  async restoreSession(): Promise<OAuthSession | null> {
    const sub = await this.stores.getActiveSub();
    if (!sub) return null;
    let client: OAuthClient;
    try {
      client = await this.ensureClient();
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError('client_unconfigured', 'OAuth client is not configured');
    }
    try {
      return await client.restore(sub, 'auto');
    } catch (err) {
      if (isExpectedSessionError(err)) {
        await this.stores.forgetSession(sub);
        return null;
      }
      throw new AuthError('session_restore_failed', 'Stored session could not be restored', {
        cause: err,
      });
    }
  }

  /**
   * Revoke at the PDS when possible, then wipe every local secret entry even if
   * the network revocation fails.
   */
  async signOut(): Promise<{ revoked: boolean }> {
    const sub = await this.stores.getActiveSub();
    let revoked = false;
    if (sub) {
      try {
        const client = await this.ensureClient();
        await client.revoke(sub);
        revoked = true;
      } catch {
        revoked = false;
      }
    }
    try {
      await this.stores.clearAll();
    } catch (err) {
      throw new AuthError('sign_out_failed', 'Local credentials could not be cleared', {
        cause: err,
      });
    }
    return { revoked };
  }

  async describeSession(
    session: OAuthSession,
  ): Promise<{ did: string; scope: string; expiresAt: string | null; expired: boolean }> {
    const info = await session.getTokenInfo(false);
    return {
      did: info.sub,
      scope: info.scope,
      expiresAt: info.expiresAt ? info.expiresAt.toISOString() : null,
      expired: Boolean(info.expired),
    };
  }

  private get clientMetadataUrl(): string {
    if (this.metadataUrl) return this.metadataUrl;
    if (this.preloadedMetadata?.client_id) return this.preloadedMetadata.client_id;
    throw new AuthError('client_unconfigured', 'Client metadata URL is not configured');
  }

  private ensureClient(): Promise<OAuthClient> {
    if (!this.clientPromise) {
      this.clientPromise = this.buildClient().catch((err) => {
        this.clientPromise = null;
        throw err;
      });
    }
    return this.clientPromise;
  }

  private async buildClient(): Promise<OAuthClient> {
    let metadata: OAuthClientMetadataInput;
    if (this.preloadedMetadata) {
      metadata = this.preloadedMetadata;
    } else {
      const loaded = await loadClientMetadata(this.clientMetadataUrl, { fetch: this.fetchFn });
      metadata = loaded.metadata;
    }
    const options: OAuthClientOptions = {
      clientMetadata: metadata,
      responseMode: 'query',
      stateStore: this.stores.stateStore,
      sessionStore: this.stores.sessionStore,
      runtimeImplementation: this.runtime,
      ...(this.identityResolver
        ? { identityResolver: this.identityResolver }
        : { handleResolver: this.handleResolver as never }),
      ...(this.oauthFetch
        ? { fetch: this.oauthFetch as never, safeFetch: this.oauthFetch as never }
        : {}),
    };
    return new OAuthClient(options);
  }
}
