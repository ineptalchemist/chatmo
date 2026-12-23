// Sign-in browser binding (#62). POST /login creates a short-lived random
// token and sets it in an HttpOnly cookie; its SHA-256 hash goes into the
// OAuth state's appState. GET /oauth/callback only exchanges the authorization
// code when the callback's state row carries the hash of the cookie in this
// browser, so an attacker cannot make a victim's browser finish the attacker's
// sign-in. The cookie is cleared after every callback attempt.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NodeSavedState } from '@atproto/oauth-client-node';
import type { Store } from './stores';

export const OAUTH_BIND_COOKIE = 'oauth_bind';
export const OAUTH_BIND_COOKIE_MAX_AGE = 10 * 60; // seconds
export const OAUTH_BIND_TTL_MS = OAUTH_BIND_COOKIE_MAX_AGE * 1000;

export function createOAuthBindToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashOAuthBindToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function oauthBindCookieOptions(origin: string) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    maxAge: OAUTH_BIND_COOKIE_MAX_AGE,
    ...(origin.startsWith('https://') ? { secure: true } : {}),
  };
}

export function oauthBindCookieDeleteOptions(origin: string) {
  const { maxAge: _maxAge, ...options } = oauthBindCookieOptions(origin);
  return options;
}

export type OAuthBindStateStore = Pick<Store<NodeSavedState>, 'get'>;

// True only when the state row exists, carries an appState hash, and the
// browser's cookie hashes to exactly that value.
export async function oauthStateMatchesBind(
  state: string | null | undefined,
  bindCookie: string | undefined,
  store: OAuthBindStateStore,
): Promise<boolean> {
  if (!state || !bindCookie) return false;
  const stateData = await store.get(state);
  const expected = typeof stateData?.appState === 'string' ? stateData.appState : '';
  if (!expected) return false;
  const actual = hashOAuthBindToken(bindCookie);
  const expectedBytes = Buffer.from(expected, 'utf8');
  const actualBytes = Buffer.from(actual, 'utf8');
  if (expectedBytes.length !== actualBytes.length) return false;
  return timingSafeEqual(expectedBytes, actualBytes);
}
