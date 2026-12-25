import { describe, expect, it, vi } from 'vitest';
import { createSpaceService } from './space';
import type { FriendStore } from './friends';
import { evaluateMutual } from './mutual-rules';

const OWNER = 'did:plc:blobowner0000000000000000';
const OTHER = 'did:plc:blobother0000000000000000';
const CID = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';

function fakeAgentSession(did: string) {
  return {
    did,
    fetchHandler: async () => new Response('', { status: 200 }),
  };
}

interface BlobResponse {
  body?: Uint8Array;
  encoding?: string;
}

function serviceWith(options: {
  restore: (did: string) => Promise<unknown>;
  getBlob?: (options: { repo: string; cid: string }) => Promise<BlobResponse>;
  legacyGetBlob?: (options: { repo: string; cid: string }) => Promise<BlobResponse>;
  legacySpace?: boolean;
  isMutual?: boolean;
}) {
  let restores = 0;
  let legacyOpens = 0;
  const calls: { repo: string; cid: string }[] = [];
  const legacyCalls: { repo: string; cid: string }[] = [];
  const lexClients: unknown[] = [];
  const service = createSpaceService({
    getOAuthClient: async () =>
      ({
        restore: async (did: string) => {
          restores += 1;
          return options.restore(did);
        },
      }) as never,
    friendStore: { isMutual: () => options.isMutual ?? false } as unknown as FriendStore,
    mutualVerifier: async (viewerDid, otherDid) => {
      const record = (subject: string) => ({
        subject,
        role: 'friend',
        addedAt: '2026-12-25T00:00:00.000Z',
      });
      const mutual = options.isMutual ?? false;
      return evaluateMutual({
        viewerDid,
        otherDid,
        own: {
          roster: mutual ? [record(otherDid)] : [],
          members: mutual ? [otherDid] : [],
        },
        other: {
          readable: mutual,
          roster: mutual ? [record(viewerDid)] : [],
        },
      });
    },
    openPersonalBlobSpace: () =>
      ({
        getBlob: async (request: { repo: string; cid: string }) => {
          calls.push(request);
          if (!options.getBlob) throw new Error('unexpected getBlob call');
          return options.getBlob(request);
        },
      }) as never,
    openLegacyBlobSpace: (lexClient) => {
      if (options.legacySpace === false) return null;
      legacyOpens += 1;
      lexClients.push(lexClient);
      return {
        getBlob: async (request: { repo: string; cid: string }) => {
          legacyCalls.push(request);
          if (!options.legacyGetBlob) throw new Error('unexpected legacy getBlob call');
          return options.legacyGetBlob(request);
        },
      } as never;
    },
  });
  return {
    service,
    calls,
    legacyCalls,
    restores: () => restores,
    legacyOpens: () => legacyOpens,
    lexClients: () => lexClients,
  };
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
    const { service, restores, legacyOpens } = serviceWith({
      restore: async () => null,
    });
    expect(await service.getBlob(OWNER, OWNER, CID)).toBeNull();
    expect(restores()).toBe(1);
    expect(legacyOpens()).toBe(0);
  });

  it('does not call the legacy fallback for a mutual personal-space read failure', async () => {
    const error = Object.assign(new Error('boom'), { status: 502, error: 'BadGateway' });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { service, calls, restores, legacyOpens } = serviceWith({
        restore: async (did) => fakeAgentSession(did),
        isMutual: true,
        getBlob: async () => {
          throw error;
        },
      });
      await expect(service.getBlob(OWNER, OTHER, CID)).rejects.toBe(error);
      expect(calls).toHaveLength(1);
      expect(restores()).toBe(1);
      expect(legacyOpens()).toBe(0);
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

describe('non-mutual legacy shared-space blob fallback (#67)', () => {
  it('serves a non-mutual blob only through the legacy shared space', async () => {
    const bytes = new Uint8Array([7, 8, 9]);
    const { service, calls, legacyCalls, restores, legacyOpens, lexClients } = serviceWith({
      restore: async (did) => fakeAgentSession(did),
      legacyGetBlob: async () => ({ body: bytes, encoding: 'image/jpeg' }),
      isMutual: false,
    });
    expect(await service.getBlob(OWNER, OTHER, CID)).toEqual({
      data: bytes,
      mimeType: 'image/jpeg',
    });
    expect(calls).toEqual([]);
    expect(legacyCalls).toEqual([{ repo: OTHER, cid: CID }]);
    expect(restores()).toBe(1);
    expect(legacyOpens()).toBe(1);
    expect(lexClients()).toHaveLength(1);
  });

  it('answers null when the viewer session or legacy space is unavailable', async () => {
    // No viewer session: restore fails before the legacy space opens.
    const noSession = serviceWith({
      restore: async () => null,
      isMutual: false,
    });
    expect(await noSession.service.getBlob(OWNER, OTHER, CID)).toBeNull();
    expect(noSession.calls).toEqual([]);
    expect(noSession.legacyCalls).toEqual([]);
    expect(noSession.legacyOpens()).toBe(0);

    // Session exists but no legacy shared space is found.
    const noSpace = serviceWith({
      restore: async (did) => fakeAgentSession(did),
      isMutual: false,
      legacySpace: false,
    });
    expect(await noSpace.service.getBlob(OWNER, OTHER, CID)).toBeNull();
    expect(noSpace.calls).toEqual([]);
    expect(noSpace.legacyCalls).toEqual([]);
    expect(noSpace.legacyOpens()).toBe(0);
  });

  it('returns null for known legacy not-found/forbidden errors', async () => {
    for (const error of [{ status: 404 }, { status: 403 }, { error: 'BlobNotFound' }]) {
      const { service } = serviceWith({
        restore: async (did) => fakeAgentSession(did),
        isMutual: false,
        legacyGetBlob: async () => {
          throw error;
        },
      });
      expect(await service.getBlob(OWNER, OTHER, CID)).toBeNull();
    }
  });

  it('logs a non-secret tag and surfaces unexpected legacy blob errors', async () => {
    const error = Object.assign(new Error('legacy token=SUPERSECRET'), {
      status: 500,
      error: 'InternalServerError',
      code: 'ERR_LEGACY',
    });
    const logged: unknown[][] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      logged.push(args);
    });
    try {
      const { service } = serviceWith({
        restore: async (did) => fakeAgentSession(did),
        isMutual: false,
        legacyGetBlob: async () => {
          throw error;
        },
      });
      await expect(service.getBlob(OWNER, OTHER, CID)).rejects.toBe(error);
      expect(logged).toHaveLength(1);
      const line = logged[0]?.join(' ') ?? '';
      expect(line).toContain('legacy shared-space blob read failed');
      expect(line).toContain('status=500');
      expect(line).toContain('error=InternalServerError');
      expect(line).not.toContain('SUPERSECRET');
      expect(line).not.toContain('legacy token');
    } finally {
      spy.mockRestore();
    }
  });
});
