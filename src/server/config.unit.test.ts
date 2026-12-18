import { describe, expect, it } from 'vitest';
import { SCOPE, SPACE_SCOPES } from './config';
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
      'space:com.yapchat.community?authority=*&collection=com.yapchat.post&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.story&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.story&action=delete',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.media&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.profile&action=create',
      'space:com.yapchat.community?authority=*&collection=com.yapchat.profile&action=update',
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
