import { describe, expect, it } from 'vitest';
import { SCOPE, SPACE_SCOPES, scopeCoversConfig, sessionHasCurrentScope } from './config';
import { ACCEPTED_MEDIA_MIME_TYPES } from './space-view';

describe('OAuth scopes', () => {
  it('does not request the wildcard space type or transition:generic', () => {
    expect(SCOPE).not.toContain('space:*');
    expect(SCOPE).not.toContain('transition:generic');
  });

  it('names the community space type with every used grant', () => {
    expect(SCOPE).toContain('atproto');
    expect(SPACE_SCOPES).toEqual([
      'space:space.chatmo.community?authority=*&collection=*&action=read',
      'space:space.chatmo.community?authority=self&collection=*&action=read_self&manage=create',
      'space:space.chatmo.community?authority=self&collection=*&action=read_self&manage=update',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.post&action=create',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=create',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.story&action=delete',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.media&action=create',
      'space:space.chatmo.community?authority=*&collection=space.chatmo.profile&action=create',
      'space:space.chatmo.community?authority=*&collection=space.chatmo.profile&action=update',
      'space:space.chatmo.community?authority=*&collection=space.chatmo.storyComment&action=create',
      'space:space.chatmo.community?authority=*&collection=space.chatmo.storyComment&action=delete',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=create',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=update',
      'space:space.chatmo.community?authority=self&collection=space.chatmo.member&action=delete',
    ]);
    for (const scope of SPACE_SCOPES) {
      expect(scope).toMatch(/^space:space\.chatmo\.community\?/);
      expect(SCOPE.split(' ')).toContain(scope);
    }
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
    expect(legacy).toContain(
      'space:com.yapchat.community?authority=*&collection=*&action=read',
    );
    expect(scopeCoversConfig(legacy)).toBe(false);
    expect(await sessionHasCurrentScope({ scope: legacy })).toBe(false);
    expect(
      await sessionHasCurrentScope({ getTokenInfo: async () => ({ scope: legacy }) }),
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
