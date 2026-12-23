import { describe, expect, it, vi } from 'vitest';
import { createSpaceService } from './space';
import type { FriendStore } from './friends';

const OWNER = 'did:plc:blobowner0000000000000000';
const OTHER = 'did:plc:blobother0000000000000000';
const CID = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';

function fakeAgentSession(did: string) {
  return {
    did,
    fetchHandler: async () => new Response('', { status: 200 }),
  };
}

function serviceWith(options: {
  restore: (did: string) => Promise<unknown>;
  getBlob?: (options: { repo: string; cid: string }) => Promise<{ body?: Uint8Array; encoding?: string }>;
  isMutual?: boolean;
}) {
  let restores = 0;
  const calls: { repo: string; cid: string }[] = [];
  const service = createSpaceService({
    getOAuthClient: async () =>
      ({
        restore: async (did: string) => {
          restores += 1;
          return options.restore(did);
        },
      }) as never,
    friendStore: { isMutual: () => options.isMutual ?? false } as unknown as FriendStore,
    openPersonalBlobSpace: () =>
      ({
        getBlob: async (request: { repo: string; cid: string }) => {
          calls.push(request);
          if (!options.getBlob) throw new Error('unexpected getBlob call');
          return options.getBlob(request);
        },
      }) as never,
  });
  return { service, calls, restores: () => restores };
}

describe('personal-space blob reads (#66)', () => {
  it('returns blob bytes from the personal space for own or mutual repos', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const { service, calls } = serviceWith({
      restore: async (did) => fakeAgentSession(did),
      getBlob: async () => ({ body: bytes, encoding: 'image/png' }),
    });
    expect(await service.getBlob(OWNER, OWNER, CID)).toEqual({
      data: bytes,
      mimeType: 'image/png',
    });
    expect(calls).toEqual([{ repo: OWNER, cid: CID }]);
  });

  it('answers null only for known not-found/forbidden errors', async () => {
    for (const error of [
      { status: 404 },
      { status: 403 },
      { status: 401 },
      { error: 'BlobNotFound' },
      { error: 'Forbidden' },
    ]) {
      const { service } = serviceWith({
        restore: async (did) => fakeAgentSession(did),
        getBlob: async () => {
          throw error;
        },
      });
      expect(await service.getBlob(OWNER, OWNER, CID)).toBeNull();
    }
  });

  it('logs a non-secret tag and surfaces unexpected blob errors', async () => {
    const error = Object.assign(new Error('upstream token=SUPERSECRET'), {
      status: 500,
      error: 'InternalServerError',
      code: 'ERR_UPSTREAM',
    });
    const logged: unknown[][] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      logged.push(args);
    });
    try {
      const { service } = serviceWith({
        restore: async (did) => fakeAgentSession(did),
        getBlob: async () => {
          throw error;
        },
      });
      await expect(service.getBlob(OWNER, OWNER, CID)).rejects.toBe(error);
      expect(logged).toHaveLength(1);
      const line = logged[0]?.join(' ') ?? '';
      expect(line).toContain('status=500');
      expect(line).toContain('error=InternalServerError');
      expect(line).not.toContain('SUPERSECRET');
      expect(line).not.toContain('upstream token');
    } finally {
      spy.mockRestore();
    }
  });

  it('has no legacy fallback on the personal-space path: a missing session restores once', async () => {
    const { service, restores } = serviceWith({
      restore: async () => null,
    });
    expect(await service.getBlob(OWNER, OWNER, CID)).toBeNull();
    expect(restores()).toBe(1);
  });

  it('does not call the legacy fallback for a mutual personal-space read failure', async () => {
    const error = Object.assign(new Error('boom'), { status: 502, error: 'BadGateway' });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { service, calls, restores } = serviceWith({
        restore: async (did) => fakeAgentSession(did),
        isMutual: true,
        getBlob: async () => {
          throw error;
        },
      });
      await expect(service.getBlob(OWNER, OTHER, CID)).rejects.toBe(error);
      expect(calls).toHaveLength(1);
      expect(restores()).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('reads own blobs even when no mutual edge exists', async () => {
    const { service } = serviceWith({
      restore: async (did) => fakeAgentSession(did),
      getBlob: async () => ({ body: new Uint8Array([9]), encoding: 'image/png' }),
      isMutual: false,
    });
    expect(await service.getBlob(OWNER, OWNER, CID)).toEqual({
      data: new Uint8Array([9]),
      mimeType: 'image/png',
    });
  });
});
