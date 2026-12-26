import { describe, expect, it, vi } from 'vitest';
import { Client } from '@atproto/lex';
import { DataLayerError } from '../src/data/errors';
import {
  AppSession,
  SessionManager,
  sessionDid,
  type SessionLike,
} from '../src/data/session';

const ALICE = 'did:plc:alicealicealicealicealice';
const BOB = 'did:plc:bobbobbobbobbobbobbobbob';

function fakeOAuthSession(did: string, responseText = 'ok') {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const fetchHandler = vi.fn(async (path: `/${string}`, init?: RequestInit) => {
    calls.push({ path, init });
    return new Response(responseText, { status: 200 });
  });
  const session: SessionLike = { did, fetchHandler };
  return { session, calls, fetchHandler };
}

describe('AppSession', () => {
  it('wraps the OAuth session into an authenticated lex Client and fetch', async () => {
    const oauth = fakeOAuthSession(ALICE);
    const app = new AppSession(oauth.session);
    expect(app.did).toBe(ALICE);
    expect(app.client).toBeInstanceOf(Client);
    expect(app.client.did).toBe(ALICE);
    expect(app.agent.did).toBe(ALICE);

    const response = await app.fetch('/xrpc/com.atproto.server.getSession', {
      headers: { accept: 'application/json' },
    });
    expect(await response.text()).toBe('ok');
    expect(oauth.calls).toHaveLength(1);
    expect(oauth.calls[0]?.path).toBe('/xrpc/com.atproto.server.getSession');
    expect((oauth.calls[0]?.init?.headers as Record<string, string>)?.accept).toBe(
      'application/json',
    );
  });

  it('rejects missing DIDs and non-path fetches', async () => {
    expect(() => sessionDid({ fetchHandler: async () => new Response('') })).toThrow(
      DataLayerError,
    );
    const oauth = fakeOAuthSession(ALICE);
    const app = new AppSession(oauth.session);
    await expect(app.fetch('https://evil.example/xrpc' as never)).rejects.toMatchObject({
      code: 'invalid_fetch_path',
    });
    expect(oauth.fetchHandler).not.toHaveBeenCalled();
  });
});

describe('SessionManager', () => {
  it('keeps one session object per signed-in DID', async () => {
    const manager = new SessionManager();
    const firstOAuth = fakeOAuthSession(ALICE);
    const secondOAuth = fakeOAuthSession(ALICE);
    const first = await manager.establish(firstOAuth.session);
    const second = await manager.establish(secondOAuth.session);
    expect(second).toBe(first);
    expect(manager.current).toBe(first);
    expect(manager.did).toBe(ALICE);
    expect(manager.requireSession()).toBe(first);
  });

  it('replaces the session on a different DID and runs clear hooks first', async () => {
    const manager = new SessionManager();
    const events: string[] = [];
    manager.onClear((did) => {
      events.push(`clear:${did}`);
    });
    await manager.establish(fakeOAuthSession(ALICE).session);
    const bob = await manager.establish(fakeOAuthSession(BOB).session);
    expect(bob.did).toBe(BOB);
    expect(manager.current).toBe(bob);
    expect(events).toEqual([`clear:${ALICE}`]);
  });

  it('requires a session and clears it on sign-out', async () => {
    const manager = new SessionManager();
    expect(() => manager.requireSession()).toThrow(DataLayerError);
    await expect(Promise.resolve().then(() => manager.requireSession())).rejects.toMatchObject({
      code: 'session_missing',
      kind: 'scope-or-auth',
    });
    const cleared: string[] = [];
    manager.onClear((did) => {
      cleared.push(did);
    });
    await manager.establish(fakeOAuthSession(ALICE).session);
    await manager.clear();
    expect(manager.current).toBeNull();
    expect(manager.did).toBeNull();
    expect(cleared).toEqual([ALICE]);
  });

  it('restores from the OAuth service and signs out through it', async () => {
    const manager = new SessionManager();
    const oauth = fakeOAuthSession(ALICE);
    const source = {
      restoreSession: vi.fn(async () => oauth.session),
      signOut: vi.fn(async () => ({ revoked: true })),
    };
    expect(await manager.restoreFrom({ restoreSession: async () => null })).toBeNull();
    const restored = await manager.restoreFrom(source);
    expect(restored?.did).toBe(ALICE);
    expect(source.restoreSession).toHaveBeenCalledTimes(1);

    const cleared: string[] = [];
    manager.onClear((did) => {
      cleared.push(did);
    });
    await manager.signOutWith(source);
    expect(source.signOut).toHaveBeenCalledTimes(1);
    expect(manager.current).toBeNull();
    expect(cleared).toEqual([ALICE]);

    const failing = {
      restoreSession: async () => oauth.session,
      signOut: async () => {
        throw new Error('revoke failed');
      },
    };
    await manager.establish(oauth.session);
    await expect(manager.signOutWith(failing)).rejects.toThrow('revoke failed');
    expect(manager.current).toBeNull();
  });
});
