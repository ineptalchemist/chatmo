import { describe, expect, it } from 'vitest';
import { SCOPE } from './config';
import { INVITE_NSIDS } from './rendezvous-xrpc';
import {
  INVITE_RPC_AUDIENCE,
  INVITE_RPC_SCOPES,
  NATIVE_METADATA_CACHE_CONTROL,
  NATIVE_SCOPES,
  nativeClientMetadata,
  nativeClientMetadataResponse,
} from './native-metadata';

const ORIGIN = 'https://chatmo.space';

const EXPECTED_RPC_SCOPES = [
  'rpc:space.chatmo.inviteCreate?aud=did:web:chatmo.space%23chatmo',
  'rpc:space.chatmo.inviteList?aud=did:web:chatmo.space%23chatmo',
  'rpc:space.chatmo.inviteClaim?aud=did:web:chatmo.space%23chatmo',
  'rpc:space.chatmo.inviteConfirm?aud=did:web:chatmo.space%23chatmo',
  'rpc:space.chatmo.inviteAbort?aud=did:web:chatmo.space%23chatmo',
  'rpc:space.chatmo.inviteDecline?aud=did:web:chatmo.space%23chatmo',
  'rpc:space.chatmo.inviteCancel?aud=did:web:chatmo.space%23chatmo',
  'rpc:space.chatmo.inviteAck?aud=did:web:chatmo.space%23chatmo',
];

describe('native public-client metadata (#96)', () => {
  it('publishes the stable public native client document', () => {
    const metadata = nativeClientMetadata(ORIGIN);
    expect(metadata).toEqual({
      client_id: 'https://chatmo.space/native/client-metadata.json',
      client_name: 'chatmo',
      client_uri: 'https://chatmo.space',
      tos_uri: 'https://chatmo.space/terms',
      policy_uri: 'https://chatmo.space/privacy',
      application_type: 'native',
      token_endpoint_auth_method: 'none',
      dpop_bound_access_tokens: true,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      redirect_uris: ['space.chatmo:/callback', 'https://chatmo.space/native/callback'],
      scope: metadata.scope,
    });
    // Exact key set and order: no secret, jwks or confidential-client fields.
    expect(Object.keys(metadata)).toEqual([
      'client_id',
      'client_name',
      'client_uri',
      'tos_uri',
      'policy_uri',
      'application_type',
      'token_endpoint_auth_method',
      'dpop_bound_access_tokens',
      'grant_types',
      'response_types',
      'redirect_uris',
      'scope',
    ]);
  });

  it('requests the base web scopes plus the 8 invite rendezvous rpc permissions', () => {
    expect(INVITE_RPC_AUDIENCE).toBe('did:web:chatmo.space%23chatmo');
    expect(INVITE_RPC_SCOPES).toEqual(EXPECTED_RPC_SCOPES);
    expect(Object.keys(INVITE_NSIDS)).toHaveLength(8);
    for (const [index, nsid] of Object.values(INVITE_NSIDS).entries()) {
      expect(EXPECTED_RPC_SCOPES[index]).toBe(`rpc:${nsid}?aud=did:web:chatmo.space%23chatmo`);
    }

    const base = SCOPE.split(' ');
    expect(base).toHaveLength(24);
    expect(NATIVE_SCOPES).toEqual([...base, ...EXPECTED_RPC_SCOPES]);

    const tokens = nativeClientMetadata(ORIGIN).scope.split(' ');
    expect(tokens).toHaveLength(32);
    expect(tokens).toEqual([...base, ...EXPECTED_RPC_SCOPES]);
    expect(new Set(tokens).size).toBe(tokens.length);
    expect(tokens[0]).toBe('atproto');
    expect(tokens.filter((token) => token.startsWith('rpc:'))).toEqual(EXPECTED_RPC_SCOPES);
  });

  it('contains no secret or confidential-client material', () => {
    const json = JSON.stringify(nativeClientMetadata(ORIGIN));
    expect(json).not.toMatch(/client_secret|private_key|jwks_uri|"d"\s*:|refresh_token_secret/);
    expect(json).not.toContain('private_key_jwt');
    expect(nativeClientMetadata(ORIGIN)).not.toHaveProperty('client_secret');
    expect(nativeClientMetadata(ORIGIN)).not.toHaveProperty('jwks_uri');
  });

  it('normalizes a trailing slash and rejects non-https origins', () => {
    expect(nativeClientMetadata('https://chatmo.space/')).toEqual(nativeClientMetadata(ORIGIN));
    expect(nativeClientMetadata('https://chatmo.localtest.me').client_id).toBe(
      'https://chatmo.localtest.me/native/client-metadata.json',
    );
    expect(() => nativeClientMetadata('http://chatmo.space')).toThrow(/https origin/);
    expect(() => nativeClientMetadata('https://chatmo.space/path')).toThrow(/https origin/);
  });

  it('serves deterministic JSON with a bounded public cache header', async () => {
    const first = nativeClientMetadataResponse(ORIGIN, 'GET');
    const second = nativeClientMetadataResponse(ORIGIN, 'GET');
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(first.headers.get('cache-control')).toBe(NATIVE_METADATA_CACHE_CONTROL);
    expect(first.headers.get('cache-control')).toBe('public, max-age=300');
    expect(first.headers.get('access-control-allow-origin')).toBe('*');
    const text = await first.text();
    expect(text).toBe(await second.text());
    expect(text).toBe(JSON.stringify(nativeClientMetadata(ORIGIN), null, 2));
    expect(JSON.parse(text)).toEqual(nativeClientMetadata(ORIGIN));

    const head = nativeClientMetadataResponse(ORIGIN, 'HEAD');
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    expect(head.headers.get('cache-control')).toBe(NATIVE_METADATA_CACHE_CONTROL);

    const post = nativeClientMetadataResponse(ORIGIN, 'POST');
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
  });
});
