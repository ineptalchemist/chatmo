import { beforeEach, describe, expect, it, vi } from 'vitest';

const cacheMocks = vi.hoisted(() => ({ clearViewerCaches: vi.fn() }));
vi.mock('./space', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./space')>()),
  clearViewerCaches: cacheMocks.clearViewerCaches,
}));
import {
  CurrentSessionRevokeError,
  createSessionManagementService,
} from './session-management';

const DID = 'did:plc:session-management';
const CURRENT = 'sa_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER = 'sa_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const summaries = [
  {
    id: CURRENT,
    createdAt: '2025-01-02T00:00:00Z',
    lastUsedAt: '2025-01-03T00:00:00Z',
    expiresAt: '2025-02-01T00:00:00Z',
    isCurrent: true,
  },
  {
    id: OTHER,
    createdAt: '2025-01-01T00:00:00Z',
    lastUsedAt: '2025-01-04T00:00:00Z',
    expiresAt: '2025-01-31T00:00:00Z',
    isCurrent: false,
  },
];

function store() {
  return {
    listForDid: vi.fn(async () => summaries),
    revokeForDid: vi.fn(async () => true),
    destroyAllForDid: vi.fn(async () => 2),
  };
}

describe('session management service', () => {
  beforeEach(() => cacheMocks.clearViewerCaches.mockReset());
  it('revokes only a listed non-current session and never the OAuth grant', async () => {
    const appSessions = store();
    const revokeGrant = vi.fn();
    const service = createSessionManagementService({ appSessions, revokeGrant });

    await expect(service.revokeOtherSession(DID, 'current-sid', OTHER)).resolves.toBe(true);
    expect(appSessions.listForDid).toHaveBeenCalledWith(DID, 'current-sid');
    expect(appSessions.revokeForDid).toHaveBeenCalledWith(DID, OTHER);
    expect(revokeGrant).not.toHaveBeenCalled();
    expect(cacheMocks.clearViewerCaches).not.toHaveBeenCalled();
  });

  it('rejects the current action id before deleting anything', async () => {
    const appSessions = store();
    const service = createSessionManagementService({ appSessions });

    await expect(service.revokeOtherSession(DID, 'current-sid', CURRENT)).rejects.toBeInstanceOf(
      CurrentSessionRevokeError,
    );
    expect(appSessions.revokeForDid).not.toHaveBeenCalled();
  });

  it('makes an action for another DID a no-op', async () => {
    const appSessions = store();
    const service = createSessionManagementService({ appSessions });

    await expect(
      service.revokeOtherSession(DID, 'current-sid', 'sa_cccccccccccccccccccccccccccccccc'),
    ).resolves.toBe(false);
    expect(appSessions.revokeForDid).not.toHaveBeenCalled();
  });

  it('destroys all local rows and awaits one grant revocation under the DID lock', async () => {
    const events: string[] = [];
    const appSessions = store();
    appSessions.destroyAllForDid.mockImplementation(async () => {
      events.push('destroy-all');
      return 2;
    });
    const revokeGrant = vi.fn(async () => {
      events.push('revoke-grant');
    });
    const withLock = vi.fn(async (did: string, work: () => Promise<{ destroyed: number; grantRevoked: boolean }>) => {
      events.push(`lock:${did}`);
      return work();
    });
    const service = createSessionManagementService({ appSessions, revokeGrant, withLock });

    await expect(service.signOutEverywhere(DID)).resolves.toEqual({
      destroyed: 2,
      grantRevoked: true,
    });
    expect(withLock).toHaveBeenCalledOnce();
    expect(revokeGrant).toHaveBeenCalledOnce();
    expect(revokeGrant).toHaveBeenCalledWith(DID);
    expect(events).toEqual([`lock:${DID}`, 'destroy-all', 'revoke-grant']);
    expect(cacheMocks.clearViewerCaches).toHaveBeenCalledWith(DID);
  });

  it('propagates local destruction failure without attempting remote revocation', async () => {
    const appSessions = store();
    appSessions.destroyAllForDid.mockRejectedValue(
      new Error('local database failure containing private details'),
    );
    const revokeGrant = vi.fn();
    const logRevokeFailure = vi.fn();
    const service = createSessionManagementService({
      appSessions,
      revokeGrant,
      logRevokeFailure,
    });

    await expect(service.signOutEverywhere(DID)).rejects.toThrow('local database failure');
    expect(revokeGrant).not.toHaveBeenCalled();
    expect(logRevokeFailure).not.toHaveBeenCalled();
  });

  it('keeps local sign-out complete and reports a generic remote failure', async () => {
    const appSessions = store();
    const logRevokeFailure = vi.fn();
    const service = createSessionManagementService({
      appSessions,
      revokeGrant: vi.fn(async () => {
        throw new Error('PDS refresh token and private payload');
      }),
      logRevokeFailure,
    });

    await expect(service.signOutEverywhere(DID)).resolves.toEqual({
      destroyed: 2,
      grantRevoked: false,
    });
    expect(appSessions.destroyAllForDid).toHaveBeenCalledWith(DID);
    expect(logRevokeFailure).toHaveBeenCalledWith();
    expect(JSON.stringify(logRevokeFailure.mock.calls)).not.toContain('refresh token');
  });
});
