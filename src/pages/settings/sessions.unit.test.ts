import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  viewer: null as null | { did: string; view: Record<string, never> },
  summaries: [] as Array<{
    id: string;
    createdAt: string;
    lastUsedAt: string;
    expiresAt: string;
    isCurrent: boolean;
  }>,
  listError: false,
  revokeResult: true,
  revokeError: null as Error | null,
  signOutResult: { destroyed: 2, grantRevoked: true },
  signOutError: null as Error | null,
}));

vi.mock('../../server/space-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/space-view')>();
  return { ...actual, resolveViewer: async () => state.viewer };
});

vi.mock('../../server/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/session')>();
  return {
    ...actual,
    listForDid: async () => {
      if (state.listError) throw new Error('raw PDS or database failure');
      return state.summaries;
    },
  };
});

vi.mock('../../server/session-management', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/session-management')>();
  return {
    ...actual,
    revokeOtherSession: async () => {
      if (state.revokeError) throw state.revokeError;
      return state.revokeResult;
    },
    signOutEverywhere: async () => {
      if (state.signOutError) throw state.signOutError;
      return state.signOutResult;
    },
  };
});

vi.mock('../../server/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/config')>();
  return { ...actual, loadConfig: () => ({ ...actual.loadConfig(), origin: 'https://chatmo.test' }) };
});

import { CurrentSessionRevokeError } from '../../server/session-management';
import SessionsPage from './sessions.astro';

const SID = 'raw-secret-cookie-43-bytes-do-not-render';
const RAW_HASH = 'a'.repeat(64);
const ACTION = 'sa_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_ACTION = 'sa_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function request(method = 'GET', body?: URLSearchParams) {
  return new Request('https://chatmo.test/settings/sessions', {
    method,
    headers: {
      cookie: `sid=${SID}`,
      ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    ...(body ? { body } : {}),
  });
}

beforeEach(() => {
  state.viewer = null;
  state.summaries = [
    {
      id: ACTION,
      createdAt: '2025-02-02T12:00:00.000Z',
      lastUsedAt: '2025-02-02T12:45:00.000Z',
      expiresAt: '2025-03-04T12:00:00.000Z',
      isCurrent: true,
    },
    {
      id: OTHER_ACTION,
      createdAt: '2025-02-01T10:00:00.000Z',
      lastUsedAt: '2025-02-02T09:30:00.000Z',
      expiresAt: '2025-03-03T10:00:00.000Z',
      isCurrent: false,
    },
  ];
  state.listError = false;
  state.revokeResult = true;
  state.revokeError = null;
  state.signOutResult = { destroyed: 2, grantRevoked: true };
  state.signOutError = null;
});

describe('/settings/sessions', () => {
  it('redirects signed-out requests to /', async () => {
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SessionsPage, { request: request() });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/');
  });

  it('lists only safe summaries and marks the current session without a revoke action', async () => {
    state.viewer = { did: 'did:plc:alice', view: {} };
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SessionsPage, { request: request() });
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('2 active web sessions');
    expect(html).toContain('Current session');
    expect(html).toContain('Created 2025-02-02 12:00 UTC');
    expect(html).toContain('Last used 2025-02-02 12:45 UTC');
    expect(html).toContain('Expires 2025-03-04 12:00 UTC');
    expect(html).toContain(OTHER_ACTION);
    expect(html.match(/value="sa_/g)).toHaveLength(1);
    expect(html).not.toContain(ACTION);
    expect(html).not.toContain(SID);
    expect(html).not.toContain(RAW_HASH);
    expect(html).not.toMatch(/token|refresh|oauth session/i);
  });

  it('maps load failure to fixed copy', async () => {
    state.viewer = { did: 'did:plc:alice', view: {} };
    state.listError = true;
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SessionsPage, { request: request() });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain("Couldn&#39;t load your sessions. Refresh to try again.");
    expect(html).not.toContain('raw PDS or database failure');
  });

  it('returns 405 with GET and POST allowed', async () => {
    state.viewer = { did: 'did:plc:alice', view: {} };
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SessionsPage, {
      request: request('PUT'),
    });
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, POST');
  });

  it('rejects malformed and current-session actions without mutation redirects', async () => {
    state.viewer = { did: 'did:plc:alice', view: {} };
    const container = await AstroContainer.create();
    const malformed = await container.renderToResponse(SessionsPage, {
      request: request('POST', new URLSearchParams({ intent: 'delete-all' })),
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.text()).toContain("That session action isn&#39;t available.");

    const invalidEncoding = await container.renderToResponse(SessionsPage, {
      request: new Request('https://chatmo.test/settings/sessions', {
        method: 'POST',
        headers: {
          cookie: `sid=${SID}`,
          'content-type': 'application/json',
        },
        body: '{"intent":"revoke-all"}',
      }),
    });
    expect(invalidEncoding.status).toBe(400);
    expect(await invalidEncoding.text()).toContain("That session action isn&#39;t available.");

    state.revokeError = new CurrentSessionRevokeError();
    const current = await container.renderToResponse(SessionsPage, {
      request: request(
        'POST',
        new URLSearchParams({ intent: 'revoke', session: ACTION }),
      ),
    });
    expect(current.status).toBe(400);
    expect(await current.text()).toContain("can&#39;t revoke the session you&#39;re using");
  });

  it('redirects a successful other-session revoke back to the page', async () => {
    state.viewer = { did: 'did:plc:alice', view: {} };
    state.revokeResult = false;
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SessionsPage, {
      request: request(
        'POST',
        new URLSearchParams({ intent: 'revoke', session: OTHER_ACTION }),
      ),
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/settings/sessions');
  });

  it('keeps the authenticated session and reports fixed copy when local sign-out fails', async () => {
    state.viewer = { did: 'did:plc:alice', view: {} };
    state.signOutError = new Error('database is locked: private details');
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SessionsPage, {
      request: request('POST', new URLSearchParams({ intent: 'revoke-all' })),
    });
    const html = await response.text();

    expect(response.status).toBe(500);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(html).toContain("Couldn&#39;t update your sessions. Try again.");
    expect(html).toContain('Current session');
    expect(html).not.toContain('database is locked: private details');
    expect(html).not.toContain(SID);
  });

  it('signs out everywhere, clears cookies and uses the configured origin', async () => {
    state.viewer = { did: 'did:plc:alice', view: {} };
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SessionsPage, {
      request: request('POST', new URLSearchParams({ intent: 'revoke-all' })),
    });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://chatmo.test/?signedout=1');
    const source = await readFile(fileURLToPath(new URL('./sessions.astro', import.meta.url)), 'utf8');
    expect(source).toContain('Astro.cookies.delete(SESSION_COOKIE, sessionCookieDeleteOptions(origin))');
    expect(source).toContain("Astro.cookies.delete('did', { path: '/' })");
  });
});
