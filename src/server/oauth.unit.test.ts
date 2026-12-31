import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from './config';
import { safeOAuthFetch } from './safe-oauth-fetch';

const captured: Array<Record<string, unknown>> = [];
const resolverMocks = vi.hoisted(() => ({
  createDidResolver: vi.fn(),
}));

vi.mock('@atproto-labs/did-resolver', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@atproto-labs/did-resolver')>()),
  createDidResolver: resolverMocks.createDidResolver,
}));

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
  resolverMocks.createDidResolver.mockReset();
  resolverMocks.createDidResolver.mockImplementation(() => ({ resolver: true }));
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

describe('createOAuthClient DID resolver wiring', () => {
  it('uses a hardened DID resolver with the pinned fetch in production', async () => {
    await createOAuthClient({
      config: baseConfig,
      keyset: [],
      stateStore: store,
      sessionStore: store,
    });
    expect(resolverMocks.createDidResolver).toHaveBeenCalledTimes(1);
    const resolverOptions = resolverMocks.createDidResolver.mock.calls[0]?.[0] as
      | { fetch?: unknown; allowHttp?: unknown; plcDirectoryUrl?: unknown }
      | undefined;
    expect(resolverOptions?.allowHttp).toBe(false);
    expect(resolverOptions?.plcDirectoryUrl).toBeUndefined();
    expect(typeof resolverOptions?.fetch).toBe('function');
    expect(resolverOptions?.fetch).not.toBe(globalThis.fetch);
    expect(captured[0]?.didResolver).toBe(
      resolverMocks.createDidResolver.mock.results[0]?.value,
    );
    expect(captured[0]?.allowHttp).toBeUndefined();
  });

  it('uses allowHttp with the real PLC in development without the fixture', async () => {
    await createOAuthClient({
      config: { ...baseConfig, isDevelopment: true, devPlcUrl: undefined },
      keyset: [],
      stateStore: store,
      sessionStore: store,
    });
    expect(resolverMocks.createDidResolver).toHaveBeenCalledTimes(1);
    expect(resolverMocks.createDidResolver.mock.calls[0]?.[0]).toEqual({ allowHttp: true });
    const resolverOptions = resolverMocks.createDidResolver.mock.calls[0]?.[0] as {
      fetch?: unknown;
    };
    expect(Object.hasOwn(resolverOptions, 'fetch')).toBe(false);
    expect(captured[0]?.fetch).toBeUndefined();
  });

  it('points the dev resolver at the fixture PLC when devPlcUrl is set', async () => {
    const devPlcUrl = 'http://127.0.0.1:2582';
    await createOAuthClient({
      config: { ...baseConfig, isDevelopment: true, devPlcUrl },
      keyset: [],
      stateStore: store,
      sessionStore: store,
    });
    expect(resolverMocks.createDidResolver).toHaveBeenCalledTimes(1);
    expect(resolverMocks.createDidResolver.mock.calls[0]?.[0]).toEqual({
      plcDirectoryUrl: devPlcUrl,
      allowHttp: true,
    });
    expect(captured[0]?.allowHttp).toBe(true);
  });
});
