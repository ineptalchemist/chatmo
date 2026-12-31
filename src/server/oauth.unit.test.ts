import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from './config';
import { safeOAuthFetch } from './safe-oauth-fetch';

const captured: Array<Record<string, unknown>> = [];

vi.mock('@atproto/oauth-client-node', () => ({
  NodeOAuthClient: class {
    constructor(options: Record<string, unknown>) {
      captured.push(options);
    }
  },
  requestLocalLock: () => Promise.resolve(),
}));

const { createOAuthClient } = await import('./oauth');

const baseConfig: AppConfig = {
  origin: 'https://chatmo.example',
  clientId: 'https://chatmo.example/client-metadata.json',
  redirectUri: 'https://chatmo.example/oauth/callback',
  devPlcUrl: undefined,
  isDevelopment: false,
  spaceScopes: [],
  scope: 'atproto',
};

const store = {
  get: async () => undefined,
  set: async () => {},
  del: async () => {},
};

beforeEach(() => {
  captured.length = 0;
});

describe('createOAuthClient fetch wiring', () => {
  it('passes the hardened OAuth fetch in production', async () => {
    await createOAuthClient({
      config: baseConfig,
      keyset: [],
      stateStore: store,
      sessionStore: store,
    });
    expect(captured).toHaveLength(1);
    expect(captured[0]?.fetch).toBe(safeOAuthFetch);
    expect(captured[0]?.allowHttp).toBeUndefined();
  });

  it('keeps the default fetch in development and honours deps.fetch', async () => {
    await createOAuthClient({
      config: { ...baseConfig, isDevelopment: true },
      keyset: [],
      stateStore: store,
      sessionStore: store,
    });
    expect(captured[0]?.fetch).toBeUndefined();

    const injected = vi.fn(async () => new Response('{}')) as unknown as typeof fetch;
    await createOAuthClient({
      config: baseConfig,
      keyset: [],
      stateStore: store,
      sessionStore: store,
      fetch: injected,
    });
    expect(captured[1]?.fetch).toBe(injected);
  });
});
