import { describe, expect, it } from 'vitest';
import type { NodeSavedState } from '@atproto/oauth-client-node';
import {
  OAUTH_BIND_COOKIE,
  OAUTH_BIND_COOKIE_MAX_AGE,
  OAUTH_BIND_TTL_MS,
  createOAuthBindToken,
  hashOAuthBindToken,
  oauthBindCookieDeleteOptions,
  oauthBindCookieOptions,
  oauthStateMatchesBind,
} from './oauth-binding';
import { createMemoryStateStore } from './stores';

function stateWith(appState?: string): NodeSavedState {
  return { appState, dpopJwk: { kty: 'EC' } } as unknown as NodeSavedState;
}

describe('OAuth sign-in binding', () => {
  it('creates a random 256-bit token and stores only its sha256 hash in appState', async () => {
    const token = createOAuthBindToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createOAuthBindToken()).not.toBe(token);
    expect(hashOAuthBindToken(token)).toMatch(/^[0-9a-f]{64}$/);

    const store = createMemoryStateStore();
    await store.set('state-1', stateWith(hashOAuthBindToken(token)));
    expect(await oauthStateMatchesBind('state-1', token, store)).toBe(true);
    expect(JSON.stringify(await store.get('state-1'))).not.toContain(token);
  });

  it('rejects missing state, missing cookie, missing appState and a mismatched cookie', async () => {
    const store = createMemoryStateStore();
    const token = createOAuthBindToken();
    await store.set('state-1', stateWith(hashOAuthBindToken(token)));
    await store.set('state-no-bind', stateWith(undefined));

    expect(await oauthStateMatchesBind('state-1', undefined, store)).toBe(false);
    expect(await oauthStateMatchesBind('state-1', '', store)).toBe(false);
    expect(await oauthStateMatchesBind('missing', token, store)).toBe(false);
    expect(await oauthStateMatchesBind(null, token, store)).toBe(false);
    expect(await oauthStateMatchesBind('state-1', createOAuthBindToken(), store)).toBe(false);
    expect(await oauthStateMatchesBind('state-1', `${token}x`, store)).toBe(false);
    expect(await oauthStateMatchesBind('state-no-bind', token, store)).toBe(false);
  });

  it('sets an HttpOnly SameSite=Lax cookie, Secure only on https, and clears it without maxAge', () => {
    expect(OAUTH_BIND_COOKIE).toBe('oauth_bind');
    expect(OAUTH_BIND_TTL_MS).toBe(OAUTH_BIND_COOKIE_MAX_AGE * 1000);
    expect(OAUTH_BIND_COOKIE_MAX_AGE).toBeLessThanOrEqual(15 * 60);

    expect(oauthBindCookieOptions('https://chatmo.example')).toEqual({
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: OAUTH_BIND_COOKIE_MAX_AGE,
      secure: true,
    });
    expect(oauthBindCookieOptions('http://localhost:4321')).toEqual({
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: OAUTH_BIND_COOKIE_MAX_AGE,
    });
    expect(oauthBindCookieDeleteOptions('https://chatmo.example')).toEqual({
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
    });
  });
});
