// The confidential OAuth client. Server-only: it holds the client keyset and
// the session store; nothing here may be imported by a browser bundle.
import { NodeOAuthClient, requestLocalLock } from '@atproto/oauth-client-node';
import { createDidResolver, type AtprotoDidResolver } from '@atproto-labs/did-resolver';
import { JoseKey } from '@atproto/jwk-jose';
import {
  CLIENT_KEY_ID,
  loadConfig,
  loadClientJwk,
  saveDevClientJwk,
  type AppConfig,
} from './config';
import { createSqliteSessionStore, sessionStore, stateStore, type Store } from './stores';
import { safeFetch } from './safe-outbound-fetch';
import { SessionCipher } from './session-cipher';
import type { NodeSavedSession, NodeSavedState } from '@atproto/oauth-client-node';

export interface OAuthClientDeps {
  config?: AppConfig;
  keyset?: JoseKey[];
  stateStore?: Store<NodeSavedState>;
  sessionStore?: Store<NodeSavedSession>;
  didResolver?: AtprotoDidResolver;
  fetch?: typeof fetch;
}

let cached: Promise<NodeOAuthClient> | undefined;

async function keyset(config: AppConfig): Promise<JoseKey[]> {
  const kid = CLIENT_KEY_ID;
  let jwk = loadClientJwk(process.env, undefined, config.isDevelopment);
  if (!jwk) {
    if (!config.isDevelopment) {
      throw new Error(
        'CHATMO_CLIENT_KEY is required in production: set it to the confidential client private JWK JSON (value not shown).',
      );
    }
    const key = await JoseKey.generate(['ES256'], kid);
    jwk = key.jwk;
    await saveDevClientJwk(jwk);
  }
  try {
    return [await JoseKey.fromImportable(jwk as never, kid)];
  } catch {
    throw new Error(
      'CHATMO_CLIENT_KEY could not be imported as an ES256 signing key (value not shown).',
    );
  }
}

export async function createOAuthClient(deps: OAuthClientDeps = {}): Promise<NodeOAuthClient> {
  const config = deps.config ?? loadConfig();
  // Production DID resolution (PLC and did:web documents) uses the hardened
  // fetch; the dev fixture keeps its loopback HTTP resolver. The OAuth client's
  // handle resolver already applies safeFetchWrap, and PDS endpoint metadata
  // calls still use the client's own fetch (not part of the public-lookup path).
  const didResolver = deps.didResolver
    ?? (config.isDevelopment
      ? createDidResolver(
          config.devPlcUrl
            ? { plcDirectoryUrl: config.devPlcUrl, allowHttp: true }
            : { allowHttp: true },
        )
      : createDidResolver({ fetch: safeFetch as never, allowHttp: false }));
  return new NodeOAuthClient({
    clientMetadata: {
      client_id: config.clientId,
      client_name: 'chatmo',
      client_uri: config.origin,
      redirect_uris: [config.redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      scope: config.scope,
      response_types: ['code'],
      application_type: 'web',
      token_endpoint_auth_method: 'private_key_jwt',
      token_endpoint_auth_signing_alg: 'ES256',
      dpop_bound_access_tokens: true,
      jwks_uri: `${config.origin}/jwks.json`,
    },
    keyset: deps.keyset ?? await keyset(config),
    stateStore: deps.stateStore ?? stateStore,
    sessionStore: deps.sessionStore ?? (config.sessionCipher
      ? createSqliteSessionStore({ cipher: new SessionCipher(config.sessionCipher) })
      : sessionStore),
    requestLock: requestLocalLock,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
    didResolver,
    ...(config.devPlcUrl
      ? {
          allowHttp: true, // the local PDS fixture speaks plain http
        }
      : {}),
  });
}

export function oauthClient(): Promise<NodeOAuthClient> {
  if (!cached) {
    cached = createOAuthClient().catch((err) => {
      cached = undefined;
      throw err;
    });
  }
  return cached;
}
