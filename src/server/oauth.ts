// The confidential OAuth client. Server-only: it holds the client keyset and
// the session store; nothing here may be imported by a browser bundle.
import { NodeOAuthClient } from '@atproto/oauth-client-node';
import { createDidResolver } from '@atproto-labs/did-resolver';
import { JoseKey } from '@atproto/jwk-jose';
import { CLIENT_ID, DEV_PLC_URL, ORIGIN, REDIRECT_URI, SCOPE, loadClientJwk, saveDevClientJwk } from './config';
import { sessionStore, stateStore } from './stores';

let cached: Promise<NodeOAuthClient> | undefined;

async function keyset(): Promise<JoseKey[]> {
  const kid = 'yapchat-client-key-1';
  let jwk = loadClientJwk();
  if (!jwk) {
    const key = await JoseKey.generate(['ES256'], kid);
    jwk = key.jwk;
    saveDevClientJwk(jwk);
  }
  return [await JoseKey.fromImportable(jwk as never, kid)];
}

export function oauthClient(): Promise<NodeOAuthClient> {
  cached ??= (async () => new NodeOAuthClient({
    clientMetadata: {
      client_id: CLIENT_ID,
      client_name: 'yapchat',
      client_uri: ORIGIN,
      redirect_uris: [REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      scope: SCOPE,
      response_types: ['code'],
      application_type: 'web',
      token_endpoint_auth_method: 'private_key_jwt',
      token_endpoint_auth_signing_alg: 'ES256',
      dpop_bound_access_tokens: true,
      jwks_uri: `${ORIGIN}/jwks.json`,
    },
    keyset: await keyset(),
    stateStore,
    sessionStore,
    ...(DEV_PLC_URL
      ? {
          didResolver: createDidResolver({ plcDirectoryUrl: DEV_PLC_URL, allowHttp: true }),
          allowHttp: true, // the local PDS fixture speaks plain http
        }
      : {}),
  }))();
  return cached;
}
