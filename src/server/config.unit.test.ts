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
      'space:com.yapchat.community?authority=*&collection=*&action=read',
      'space:com.yapchat.community?authority=*&collection=*&action=read_self&manage=create',
      'space:com.yapchat.community?authority=*&collection=*&action=read_self&manage=update',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.post&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.story&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.story&action=delete',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.media&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.profile&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.profile&action=update',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.storyComment&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.storyComment&action=delete',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.member&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.member&action=update',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.member&action=delete',
    ]);
    for (const scope of SPACE_SCOPES) {
      expect(scope).toMatch(/^space:com\.yapchat\.community\?/);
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

  it('treats sessions without a scope string (test agents) as current, others by scope', () => {
    expect(sessionHasCurrentScope({ scope: SCOPE })).toBe(true);
    expect(sessionHasCurrentScope({ scope: 'atproto transition:generic' })).toBe(false);
    expect(sessionHasCurrentScope({ did: 'did:plc:test' })).toBe(true);
    expect(sessionHasCurrentScope(null)).toBe(false);
  });
});
