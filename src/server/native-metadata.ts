// Stable native public-client metadata (#96, D36). Served at
// https://chatmo.space/native/client-metadata.json, independent of the web
// confidential client's /client-metadata.json. Public and non-secret: no
// client secret, private key, or signing key material belongs here.
import { BASE_SCOPES } from './config';
import { INVITE_NSIDS } from './rendezvous-xrpc';
import { CHATMO_SERVICE_AUDIENCE } from './well-known';

export const NATIVE_CLIENT_ID_PATH = '/native/client-metadata.json';
export const NATIVE_CALLBACK_PATH = '/native/callback';
export const NATIVE_SCHEME_REDIRECT_URI = 'space.chatmo:/callback';
export const NATIVE_CLIENT_NAME = 'chatmo';
export const NATIVE_METADATA_CACHE_CONTROL = 'public, max-age=300';

// The combined audience is URL-encoded in the rpc scope (`#` -> `%23`),
// matching docs/friends.md. The colons stay literal.
export const INVITE_RPC_AUDIENCE = CHATMO_SERVICE_AUDIENCE.replace(/#/g, '%23');

export function inviteRpcScope(nsid: string): string {
  return `rpc:${nsid}?aud=${INVITE_RPC_AUDIENCE}`;
}

// The 8 rendezvous invite endpoints, driven by INVITE_NSIDS so the NSID
// strings cannot drift from the XRPC handler.
export const INVITE_RPC_SCOPES = Object.values(INVITE_NSIDS).map((nsid) => inviteRpcScope(nsid));

// Base web scopes (atproto + 3 blob + 20 space) plus the 8 invite rpc scopes.
export const NATIVE_SCOPES = [...BASE_SCOPES, ...INVITE_RPC_SCOPES];

export interface NativeClientMetadata {
  client_id: string;
  client_name: string;
  client_uri: string;
  tos_uri: string;
  policy_uri: string;
  application_type: 'native';
  token_endpoint_auth_method: 'none';
  dpop_bound_access_tokens: true;
  grant_types: string[];
  response_types: string[];
  redirect_uris: string[];
  scope: string;
}

function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim().replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('native client metadata origin must be an https origin');
  }
  if (url.protocol !== 'https:' || url.origin !== trimmed) {
    throw new Error('native client metadata origin must be an https origin');
  }
  return trimmed;
}

export function nativeClientMetadata(origin: string): NativeClientMetadata {
  const base = normalizeOrigin(origin);
  return {
    client_id: `${base}${NATIVE_CLIENT_ID_PATH}`,
    client_name: NATIVE_CLIENT_NAME,
    client_uri: base,
    tos_uri: `${base}/terms`,
    policy_uri: `${base}/privacy`,
    application_type: 'native',
    token_endpoint_auth_method: 'none',
    dpop_bound_access_tokens: true,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    redirect_uris: [NATIVE_SCHEME_REDIRECT_URI, `${base}${NATIVE_CALLBACK_PATH}`],
    scope: NATIVE_SCOPES.join(' '),
  };
}

// Deterministic, pretty-printed JSON (stable field order) for GET/HEAD; other
// methods get 405 like the did:web document.
export function nativeClientMetadataResponse(origin: string, method = 'GET'): Response {
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('method not allowed', {
      status: 405,
      headers: {
        allow: 'GET, HEAD',
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  }
  const body = JSON.stringify(nativeClientMetadata(origin), null, 2);
  return new Response(method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': NATIVE_METADATA_CACHE_CONTROL,
      // Public metadata is fetched cross-origin from the native WebView
      // (https://localhost) as well as by OAuth servers; no credentials/cookies.
      'access-control-allow-origin': '*',
    },
  });
}
