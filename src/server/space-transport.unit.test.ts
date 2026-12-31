import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpaceClient } from '@atproto/lex-space';
import { safeOAuthFetch } from './safe-oauth-fetch';

const mocks = vi.hoisted(() => ({
  createDidResolver: vi.fn(),
  buildSpaceCredentialProvider: vi.fn(),
}));

vi.mock('@atproto-labs/did-resolver', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@atproto-labs/did-resolver')>()),
  createDidResolver: mocks.createDidResolver,
}));

vi.mock('@atproto/lex-space', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@atproto/lex-space')>()),
  buildSpaceCredentialProvider: mocks.buildSpaceCredentialProvider,
}));

const { createSpaceService } = await import('./space');

const prevDevPlc = process.env.CHATMO_DEV_PLC_URL;
const communityType = 'space.chatmo.community';

interface CapturedSpaceOptions {
  agent?: { did?: string };
  didResolver?: unknown;
  fetch?: unknown;
  credentialProvider?: (space: { toString(): string }, options?: { renew?: boolean }) => Promise<unknown>;
}

function ownSpaceUri(did: string): string {
  return `at:space/${did}/${communityType}/self`;
}

function fakeSession(did: string, spaces: string[]) {
  return {
    did,
    fetchHandler: async () =>
      new Response(JSON.stringify({ spaces: spaces.map((space) => ({ space })) }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  };
}

function setup(options: {
  did: string;
  devPlcUrl?: string;
  didResolver?: unknown;
  spaces: string[];
  createUri?: string;
}) {
  const session = fakeSession(options.did, options.spaces);
  vi.spyOn(SpaceClient, 'openSpace').mockImplementation(() => ({}) as never);
  vi.spyOn(SpaceClient, 'createSpace').mockImplementation(async () =>
    ({ uri: options.createUri ?? ownSpaceUri(options.did) }) as never,
  );
  const service = createSpaceService({
    ...(options.devPlcUrl !== undefined ? { devPlcUrl: options.devPlcUrl } : {}),
    ...(options.didResolver !== undefined ? { didResolver: options.didResolver as never } : {}),
    getOAuthClient: async () => ({ restore: async () => session }) as never,
  });
  return { service, session };
}

beforeEach(() => {
  delete process.env.CHATMO_DEV_PLC_URL;
  mocks.createDidResolver.mockReset();
  mocks.createDidResolver.mockImplementation((resolverOptions: unknown) => ({
    resolverOptions,
  }));
  mocks.buildSpaceCredentialProvider.mockReset();
  mocks.buildSpaceCredentialProvider.mockReturnValue(
    async () => ({ needsRenewal: false }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  if (prevDevPlc === undefined) delete process.env.CHATMO_DEV_PLC_URL;
  else process.env.CHATMO_DEV_PLC_URL = prevDevPlc;
});

describe('lex-space production transport wiring', () => {
  it('passes the hardened DID resolver and safeOAuthFetch to openSpace and credential minting', async () => {
    const did = 'did:plc:spacetransportprodopen1111111111';
    const { service } = setup({ did, spaces: [ownSpaceUri(did)] });

    await service.createCommunitySpace(did);

    expect(mocks.createDidResolver).toHaveBeenCalledTimes(1);
    const resolverOptions = mocks.createDidResolver.mock.calls[0]?.[0] as
      | { fetch?: unknown; allowHttp?: unknown; plcDirectoryUrl?: unknown }
      | undefined;
    expect(resolverOptions?.allowHttp).toBe(false);
    expect(resolverOptions?.plcDirectoryUrl).toBeUndefined();
    expect(typeof resolverOptions?.fetch).toBe('function');
    expect(resolverOptions?.fetch).not.toBe(globalThis.fetch);
    expect(typeof (resolverOptions?.fetch as { bind?: unknown }).bind).toBe('function');
    const hardenedResolver = { resolverOptions };

    const openSpace = vi.mocked(SpaceClient.openSpace);
    expect(openSpace).toHaveBeenCalledTimes(1);
    const openOptions = openSpace.mock.calls[0]?.[2] as CapturedSpaceOptions;
    expect(openOptions.didResolver).toEqual(hardenedResolver);
    expect(openOptions.fetch).toBe(safeOAuthFetch);

    const credentialProvider = openOptions.credentialProvider;
    expect(credentialProvider).toBeTypeOf('function');
    await credentialProvider!({ toString: () => ownSpaceUri(did) }, { renew: true });

    expect(mocks.buildSpaceCredentialProvider).toHaveBeenCalledTimes(1);
    const mintOptions = mocks.buildSpaceCredentialProvider.mock.calls[0]?.[0] as {
      didResolver?: unknown;
      fetch?: unknown;
    };
    expect(mintOptions.didResolver).toBe(openOptions.didResolver);
    expect(mintOptions.fetch).toBe(safeOAuthFetch);
    // The hardened resolver is memoized inside the service.
    expect(mocks.createDidResolver).toHaveBeenCalledTimes(1);
  });

  it('passes the hardened DID resolver and safeOAuthFetch to createSpace', async () => {
    const did = 'did:plc:spacetransportprodcreate2222222';
    const createdUri = ownSpaceUri(did);
    const { service } = setup({ did, spaces: [], createUri: createdUri });

    expect(await service.createCommunitySpace(did)).toBe(createdUri);

    expect(mocks.createDidResolver).toHaveBeenCalledTimes(1);
    const createSpace = vi.mocked(SpaceClient.createSpace);
    expect(createSpace).toHaveBeenCalledTimes(1);
    const createOptions = createSpace.mock.calls[0]?.[3] as CapturedSpaceOptions;
    expect(createOptions.didResolver).toEqual({
      resolverOptions: mocks.createDidResolver.mock.calls[0]?.[0],
    });
    expect(createOptions.fetch).toBe(safeOAuthFetch);
    expect(createOptions.credentialProvider).toBeTypeOf('function');
  });

  it('keeps an injected DID resolver while still hardening outbound space fetches', async () => {
    const did = 'did:plc:spacetransportinjected333333';
    const injected = { resolve: vi.fn() };
    const { service } = setup({ did, didResolver: injected, spaces: [ownSpaceUri(did)] });

    await service.createCommunitySpace(did);

    expect(mocks.createDidResolver).not.toHaveBeenCalled();
    const openOptions = vi.mocked(SpaceClient.openSpace).mock.calls[0]?.[2] as CapturedSpaceOptions;
    expect(openOptions.didResolver).toBe(injected);
    expect(openOptions.fetch).toBe(safeOAuthFetch);
  });
});

describe('lex-space dev fixture transport wiring', () => {
  const devPlcUrl = 'http://127.0.0.1:2582';

  it('uses the dev PLC resolver and no fetch override for openSpace and credential minting', async () => {
    const did = 'did:plc:spacetransportdevopen44444444';
    const { service } = setup({ did, devPlcUrl, spaces: [ownSpaceUri(did)] });

    await service.createCommunitySpace(did);

    expect(mocks.createDidResolver).toHaveBeenCalledTimes(1);
    expect(mocks.createDidResolver).toHaveBeenCalledWith({
      plcDirectoryUrl: devPlcUrl,
      allowHttp: true,
    });
    const openSpace = vi.mocked(SpaceClient.openSpace);
    const openOptions = openSpace.mock.calls[0]?.[2] as CapturedSpaceOptions;
    expect(openOptions.didResolver).toEqual({
      resolverOptions: { plcDirectoryUrl: devPlcUrl, allowHttp: true },
    });
    expect(Object.hasOwn(openOptions, 'fetch')).toBe(false);
    expect(openOptions.fetch).toBeUndefined();

    await openOptions.credentialProvider!({ toString: () => ownSpaceUri(did) }, { renew: true });

    expect(mocks.buildSpaceCredentialProvider).toHaveBeenCalledTimes(1);
    const mintOptions = mocks.buildSpaceCredentialProvider.mock.calls[0]?.[0] as {
      didResolver?: unknown;
      fetch?: unknown;
    };
    expect(mintOptions.didResolver).toBe(openOptions.didResolver);
    expect(Object.hasOwn(mintOptions, 'fetch')).toBe(false);
    expect(mocks.createDidResolver).toHaveBeenCalledTimes(1);
  });

  it('uses the dev PLC resolver and no fetch override for createSpace', async () => {
    const did = 'did:plc:spacetransportdevcreate555555';
    const createdUri = ownSpaceUri(did);
    const { service } = setup({ did, devPlcUrl, spaces: [], createUri: createdUri });

    expect(await service.createCommunitySpace(did)).toBe(createdUri);

    expect(mocks.createDidResolver).toHaveBeenCalledWith({
      plcDirectoryUrl: devPlcUrl,
      allowHttp: true,
    });
    const createOptions = vi.mocked(SpaceClient.createSpace).mock.calls[0]?.[3] as CapturedSpaceOptions;
    expect(createOptions.didResolver).toEqual({
      resolverOptions: { plcDirectoryUrl: devPlcUrl, allowHttp: true },
    });
    expect(Object.hasOwn(createOptions, 'fetch')).toBe(false);
    expect(createOptions.fetch).toBeUndefined();
  });
});
