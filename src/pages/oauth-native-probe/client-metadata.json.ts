// TEMPORARY (#98 live service-auth probe, 2026-12-25): public native OAuth client
// metadata for the chatmo rendezvous rpc-scope test. Remove after the probe.
import type { APIRoute } from 'astro';
import { SCOPE } from '../../server/config';
import { CHATMO_SERVICE_AUDIENCE } from '../../server/well-known';

export const PROBE_CLIENT_ID = 'https://chatmo.space/oauth-native-probe/client-metadata.json';
export const PROBE_ENDPOINT_NSID = 'space.chatmo.inviteList';
export const PROBE_RPC_SCOPE = `rpc:${PROBE_ENDPOINT_NSID}?aud=${CHATMO_SERVICE_AUDIENCE.replace('#', '%23')}`;

export const GET: APIRoute = () => {
  const metadata = {
    client_id: PROBE_CLIENT_ID,
    client_name: 'chatmo native probe (temporary)',
    client_uri: 'https://chatmo.space',
    redirect_uris: ['http://127.0.0.1:45179/callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: `${SCOPE} ${PROBE_RPC_SCOPE}`,
    application_type: 'native',
    token_endpoint_auth_method: 'none',
    dpop_bound_access_tokens: true,
  };
  return new Response(JSON.stringify(metadata, null, 2), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
