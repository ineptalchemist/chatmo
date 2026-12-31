import { describe, expect, it } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CLIENT_KEY_ALG,
  CLIENT_KEY_ID,
  SCOPE,
  SPACE_SCOPES,
  isDevelopmentMode,
  loadClientJwk,
  loadConfig,
  scopeCoversConfig,
  sessionHasCurrentScope,
} from './config';
import { ACCEPTED_MEDIA_MIME_TYPES } from './space-view';

function validEs256Jwk(): Record<string, unknown> {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return privateKey.export({ format: 'jwk' }) as unknown as Record<string, unknown>;
}

describe('OAuth scopes', () => {
  it('does not request the wildcard space type or transition:generic', () => {
    expect(SCOPE).not.toContain('space:*');
    expect(SCOPE).not.toContain('transition:generic');
  });

  it('names the community and direct space types with every used grant', () => {
    expect(SCOPE).toContain('atproto');
    const communityScopes = [
      'space:space.chatmo.community?authority=*&action=read',
      'space:space.chatmo.community?authority=self&action=read_self&manage=create',
      'space:space.chatmo.community?authority=self&action=read_self&manage=update',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=create',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=delete',
      'space:space.chatmo.community?authority=*&collection=space.chatmo.profile&action=create',
      'space:space.chatmo.community?authority=*&collection=space.chatmo.profile&action=update',
      'space:space.chatmo.community?authority=*&collection=space.chatmo.storyComment&action=create',
      'space:space.chatmo.community?authority=*&collection=space.chatmo.storyComment&action=delete',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=create',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=update',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=delete',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=create',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=update',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=delete',
    ];
    const directScopes = [
      'space:space.chatmo.direct?authority=self&action=read_self&manage=create',
      'space:space.chatmo.direct?authority=self&action=read_self&manage=update',
      'space:space.chatmo.direct?authority=self&collection=space.chatmo.message&action=create',
      'space:space.chatmo.direct?authority=self&collection=space.chatmo.message&action=delete',
      'space:space.chatmo.direct?authority=*&action=read',
    ];
    expect(SPACE_SCOPES).toEqual([...communityScopes, ...directScopes]);
    for (const scope of SPACE_SCOPES) {
      expect(scope).toMatch(/^space:space\.chatmo\.(community|direct)\?/);
      expect(SCOPE.split(' ')).toContain(scope);
    }
  });

  it('covers every direct-message grant (D39)', () => {
    const direct = SPACE_SCOPES.filter((scope) => scope.startsWith('space:space.chatmo.direct?'));
    expect(direct).toHaveLength(5);
    expect(direct.filter((scope) => scope.includes('authority=self'))).toHaveLength(4);
    expect(direct.filter((scope) => scope.includes('authority=*'))).toHaveLength(1);
    expect(SCOPE).toContain('space:space.chatmo.direct?authority=self&action=read_self&manage=create');
    expect(SCOPE).toContain('space:space.chatmo.direct?authority=self&action=read_self&manage=update');
    expect(SCOPE).toContain('space:space.chatmo.direct?authority=self&collection=space.chatmo.message&action=create');
    expect(SCOPE).toContain('space:space.chatmo.direct?authority=self&collection=space.chatmo.message&action=delete');
    expect(SCOPE).toContain('space:space.chatmo.direct?authority=*&action=read');
    expect(SPACE_SCOPES).toHaveLength(20);
  });

  it('covers the D42 home record with self create/update/delete grants only', () => {
    const home = SPACE_SCOPES.filter((scope) => scope.includes('collection=space.chatmo.home'));
    expect(home).toEqual([
      'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=create',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=update',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.home&action=delete',
    ]);
    expect(home.some((scope) => scope.includes('authority=*'))).toBe(false);
  });

  it('grants explicit blob scopes for every accepted media type and no others', () => {
    expect(ACCEPTED_MEDIA_MIME_TYPES).not.toContain('application/octet-stream');
    const parts = SCOPE.split(' ');
    for (const mime of ACCEPTED_MEDIA_MIME_TYPES) {
      expect(parts).toContain(`blob:${mime}`);
    }
    expect(parts.filter((p) => p.startsWith('blob:'))).toHaveLength(ACCEPTED_MEDIA_MIME_TYPES.length);
  });
});

describe('session scope re-consent check (D18)', () => {
  it('requires every configured token and accepts a superset', () => {
    expect(scopeCoversConfig('atproto blob:image/png', 'atproto blob:image/png')).toBe(true);
    expect(scopeCoversConfig('atproto blob:image/png extra', 'atproto blob:image/png')).toBe(true);
    expect(scopeCoversConfig('atproto', 'atproto blob:image/png')).toBe(false);
    expect(scopeCoversConfig('atproto blob:image/jpeg', 'atproto blob:image/png')).toBe(false);
  });

  it('treats sessions without a scope string (test agents) as current, others by scope', async () => {
    expect(await sessionHasCurrentScope({ scope: SCOPE })).toBe(true);
    expect(await sessionHasCurrentScope({ scope: 'atproto transition:generic' })).toBe(false);
    expect(await sessionHasCurrentScope({ did: 'did:plc:test' })).toBe(true);
    expect(await sessionHasCurrentScope(null)).toBe(false);
    expect(scopeCoversConfig(undefined)).toBe(false);
  });

  it('treats a session holding the old com.yapchat scopes as not current', async () => {
    const legacy = SCOPE.replaceAll('space.chatmo.', 'com.yapchat.');
    expect(legacy).toContain('space:com.yapchat.community?authority=*&action=read');
    expect(scopeCoversConfig(legacy)).toBe(false);
    expect(await sessionHasCurrentScope({ scope: legacy })).toBe(false);
    expect(
      await sessionHasCurrentScope({ getTokenInfo: async () => ({ scope: legacy }) }),
    ).toBe(false);
  });

  it('accepts PDS-expanded named-space tokens and requires re-consent for old collection=* wildcards', async () => {
    const did = 'did:plc:alice';
    const declared = [
      'space.chatmo.post',
      'space.chatmo.story',
      'space.chatmo.media',
      'space.chatmo.profile',
      'space.chatmo.member',
      'space.chatmo.storyComment',
      'space.chatmo.home',
    ];
    const declaredDirect = ['space.chatmo.message'];
    const expand = (token: string, collection: string | null): string => {
      if (!token.startsWith('space:space.chatmo.community?') && !token.startsWith('space:space.chatmo.direct?')) {
        return token;
      }
      const isDirect = token.startsWith('space:space.chatmo.direct?');
      const params = new URLSearchParams(token.slice(token.indexOf('?') + 1));
      if (params.get('authority') === 'self') params.set('authority', did);
      if (!params.has('collection')) {
        for (const entry of collection === null ? (isDirect ? declaredDirect : declared) : [collection]) {
          params.append('collection', entry);
        }
      }
      return `space:space.chatmo.${isDirect ? 'direct' : 'community'}?${params.toString()}`;
    };
    const expanded = SCOPE.split(' ')
      .map((token) => expand(token, null))
      .join(' ');
    expect(scopeCoversConfig(expanded, SCOPE, did)).toBe(true);
    expect(scopeCoversConfig(expanded, SCOPE, 'did:plc:bob')).toBe(false);
    expect(
      await sessionHasCurrentScope({
        did,
        getTokenInfo: async () => ({ scope: expanded }),
      }),
    ).toBe(true);

    // Old sessions carried collection=* on the read/manage grants; force them
    // through re-consent so they pick up the declaration-expanded grants.
    const wildcard = SCOPE.split(' ')
      .map((token) => expand(token, '*'))
      .join(' ');
    expect(scopeCoversConfig(wildcard, SCOPE, did)).toBe(false);

    // Permission semantics: read is collection-independent, manage and action
    // must cover the required operations, and named collection kinds must match.
    expect(
      scopeCoversConfig(
        'space:space.chatmo.community?authority=did:plc:alice&collection=space.chatmo.story&action=read',
        'space:space.chatmo.community?authority=self&action=read',
        did,
      ),
    ).toBe(true);
    expect(
      scopeCoversConfig(
        'space:space.chatmo.community?authority=did:plc:alice&collection=space.chatmo.story&action=create',
        'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=create',
        did,
      ),
    ).toBe(true);
    expect(
      scopeCoversConfig(
        'space:space.chatmo.community?authority=did:plc:alice&collection=space.chatmo.post&action=create',
        'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=create',
        did,
      ),
    ).toBe(false);
    expect(
      scopeCoversConfig(
        'space:space.chatmo.community?authority=did:plc:alice&action=read_self&manage=create',
        'space:space.chatmo.community?authority=self&action=read_self&manage=update',
        did,
      ),
    ).toBe(false);
  });

  it('reads the scope of real OAuthSession-like objects via getTokenInfo(false)', async () => {
    const calls: unknown[] = [];
    const session = {
      did: 'did:plc:test',
      getTokenInfo: async (refresh?: boolean | 'auto') => {
        calls.push(refresh);
        return { scope: SCOPE };
      },
    };
    expect(await sessionHasCurrentScope(session)).toBe(true);
    expect(calls).toEqual([false]);

    expect(
      await sessionHasCurrentScope({ getTokenInfo: async () => ({ scope: 'atproto' }) }),
    ).toBe(false);
    expect(
      await sessionHasCurrentScope({
        getTokenInfo: async () => {
          throw new Error('token revoked');
        },
      }),
    ).toBe(false);
    expect(
      await sessionHasCurrentScope({ getTokenInfo: async () => undefined }),
    ).toBe(false);
  });

  it('accepts authority=self grants resolved to the session DID at token issuance', async () => {
    const did = 'did:plc:alice';
    const granted = SCOPE.split(' ')
      .map((token) => token.replace(/([?&]authority=)self(?=$|&)/, `$1${did}`))
      .join(' ');
    expect(granted).not.toBe(SCOPE);
    expect(scopeCoversConfig(granted, SCOPE, did)).toBe(true);
    expect(scopeCoversConfig(granted, SCOPE, 'did:plc:bob')).toBe(false);
    expect(scopeCoversConfig(granted, SCOPE)).toBe(false);
    expect(
      await sessionHasCurrentScope({
        did,
        getTokenInfo: async () => ({ scope: granted }),
      }),
    ).toBe(true);
  });
});

describe('production configuration (#65)', () => {
  const origin = 'https://chatmo.example';
  const sessionKey = `test1:${Buffer.alloc(32, 7).toString('base64url')}`;

  it('accepts an https portless origin and a valid ES256 client key', () => {
    const jwk = validEs256Jwk();
    for (const rawOrigin of [origin, `${origin}/`]) {
      const config = loadConfig(
        {
          CHATMO_ORIGIN: rawOrigin,
          CHATMO_CLIENT_KEY: JSON.stringify(jwk),
          CHATMO_SESSION_KEY: sessionKey,
        },
        false,
      );
      expect(config.origin).toBe(origin);
      expect(config.clientId).toBe(`${origin}/client-metadata.json`);
      expect(config.redirectUri).toBe(`${origin}/oauth/callback`);
      expect(config.isDevelopment).toBe(false);
    }
  });

  it('rejects missing or invalid production origins', () => {
    const env = {
      CHATMO_CLIENT_KEY: JSON.stringify(validEs256Jwk()),
      CHATMO_SESSION_KEY: sessionKey,
    };
    for (const rawOrigin of [
      undefined,
      '',
      'http://chatmo.example',
      'https://chatmo.example:8443',
      'https://chatmo.example:443',
      'https://chatmo.example/path',
      'https://chatmo.example/?x=1',
      'https://chatmo.example?x=1',
      'https://user:pass@chatmo.example',
      'not a url',
    ]) {
      expect(() => loadConfig({ ...env, CHATMO_ORIGIN: rawOrigin }, false)).toThrow(
        /CHATMO_ORIGIN/,
      );
    }
  });

  it('requires a valid CHATMO_CLIENT_KEY in production without printing key material', () => {
    expect(() => loadConfig({
      CHATMO_ORIGIN: origin,
      CHATMO_SESSION_KEY: sessionKey,
    }, false)).toThrow(/CHATMO_CLIENT_KEY/);

    const jwk = validEs256Jwk();
    const sentinel = 'SENTINEL_KEY_MATERIAL_DO_NOT_PRINT';
    const invalidValues = [
      `not-json-${sentinel}`,
      JSON.stringify({ kty: 'EC', crv: 'P-256', x: sentinel, y: sentinel }),
      JSON.stringify({ ...jwk, d: undefined }),
      JSON.stringify({ ...jwk, crv: 'P-384' }),
      JSON.stringify({ ...jwk, x: sentinel }),
      JSON.stringify([sentinel]),
      'null',
    ];
    for (const value of invalidValues) {
      let message = '';
      try {
        loadConfig({
          CHATMO_ORIGIN: origin,
          CHATMO_CLIENT_KEY: value,
          CHATMO_SESSION_KEY: sessionKey,
        }, false);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/CHATMO_CLIENT_KEY/);
      expect(message).not.toContain(sentinel);
      expect(message).not.toContain(String(jwk.d));
    }
  });

  it('fails closed on missing or invalid production session keys without leaking them', () => {
    const env = {
      CHATMO_ORIGIN: origin,
      CHATMO_CLIENT_KEY: JSON.stringify(validEs256Jwk()),
    };
    expect(() => loadConfig(env, false)).toThrow(/CHATMO_SESSION_KEY.*required/);
    const sentinel = 'SENTINEL_SESSION_KEY_MATERIAL';
    for (const value of [
      sentinel,
      `bad:${Buffer.alloc(31).toString('base64url')}`,
      'bad id:' + Buffer.alloc(32).toString('base64url'),
    ]) {
      let message = '';
      try { loadConfig({ ...env, CHATMO_SESSION_KEY: value }, false); }
      catch (error) { message = String(error instanceof Error ? error.message : error); }
      expect(message).toMatch(/CHATMO_SESSION_KEY/);
      expect(message).not.toContain(sentinel);
      expect(message).not.toContain(value.slice(value.indexOf(':') + 1));
    }
  });

  it('rejects a client key with a mismatched kid or alg before startup', () => {
    const jwk = validEs256Jwk();
    expect(loadConfig({
      CHATMO_ORIGIN: origin,
      CHATMO_CLIENT_KEY: JSON.stringify({ ...jwk, kid: CLIENT_KEY_ID, alg: CLIENT_KEY_ALG }),
      CHATMO_SESSION_KEY: sessionKey,
    }, false).origin).toBe(origin);
    for (const bad of [
      { ...jwk, kid: 'yapchat-client-key-1' },
      { ...jwk, kid: 123 },
      { ...jwk, kid: null },
      { ...jwk, alg: 'ES384' },
      { ...jwk, alg: 'none' },
      { ...jwk, alg: 256 },
    ]) {
      let message = '';
      try {
        loadConfig({
          CHATMO_ORIGIN: origin,
          CHATMO_CLIENT_KEY: JSON.stringify(bad),
          CHATMO_SESSION_KEY: sessionKey,
        }, false);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/CHATMO_CLIENT_KEY/);
      expect(message).toMatch(/kid|alg/);
      expect(message).not.toContain(String(jwk.d));
    }
  });

  it('never reads the dev key file in production; development may use it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chatmo-config-test-'));
    const devKeyPath = join(dir, 'client-key.json');
    const jwk = validEs256Jwk();
    writeFileSync(devKeyPath, JSON.stringify(jwk));
    try {
      expect(() => loadClientJwk({}, devKeyPath, false)).toThrow(/CHATMO_CLIENT_KEY/);
      expect(loadClientJwk({ CHATMO_CLIENT_KEY: JSON.stringify(jwk) }, devKeyPath, false)).toEqual(
        jwk,
      );
      expect(loadClientJwk({}, devKeyPath, true)).toEqual(jwk);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('defines development explicitly as astro dev and rejects the fixture flag in production builds', () => {
    expect(isDevelopmentMode({}, true)).toBe(true);
    expect(isDevelopmentMode({}, false)).toBe(false);
    expect(isDevelopmentMode({ CHATMO_DEV_PLC_URL: 'http://127.0.0.1:1' }, false)).toBe(false);

    const dev = loadConfig({ CHATMO_SESSION_KEY: sessionKey }, true);
    expect(dev.origin).toBe('https://chatmo.localtest.me');
    expect(dev.isDevelopment).toBe(true);

    const fixtureDev = loadConfig(
      { CHATMO_DEV_PLC_URL: 'http://127.0.0.1:1', CHATMO_SESSION_KEY: sessionKey },
      true,
    );
    expect(fixtureDev.isDevelopment).toBe(true);
    expect(fixtureDev.devPlcUrl).toBe('http://127.0.0.1:1');

    expect(() =>
      loadConfig({ CHATMO_DEV_PLC_URL: 'http://127.0.0.1:1' }, false),
    ).toThrow(/CHATMO_DEV_PLC_URL.*development/);

    // Even a fully valid production config must fail fast on the fixture flag.
    expect(() =>
      loadConfig(
        {
          CHATMO_DEV_PLC_URL: 'http://127.0.0.1:1',
          CHATMO_ORIGIN: origin,
          CHATMO_CLIENT_KEY: JSON.stringify(validEs256Jwk()),
          CHATMO_SESSION_KEY: sessionKey,
        },
        false,
      ),
    ).toThrow(/CHATMO_DEV_PLC_URL.*development/);
  });
});
