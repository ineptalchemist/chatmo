// Focused D42 #86 orchestration for web BFF app sessions and the shared web
// OAuth grant. The route owns cookies; this service owns DID-scoped revocation.
// Tests: session-management.unit.test.ts.
import { requestLocalLock } from '@atproto/oauth-client-node';
import { oauthClient } from './oauth';
import { clearViewerCaches } from './space';
import {
  appSessionStore,
  type AppSessionSummary,
} from './session';

export class CurrentSessionRevokeError extends Error {
  constructor() {
    super('current session cannot be revoked individually');
    this.name = 'CurrentSessionRevokeError';
  }
}

export interface SignOutEverywhereResult {
  destroyed: number;
  grantRevoked: boolean;
}

interface SessionManagementStore {
  listForDid(did: string, currentSid: string): Promise<AppSessionSummary[]>;
  revokeForDid(did: string, actionId: string): Promise<boolean>;
  destroyAllForDid(did: string): Promise<number>;
}

interface SessionManagementDeps {
  appSessions?: SessionManagementStore;
  withLock?: (
    did: string,
    work: () => Promise<SignOutEverywhereResult>,
  ) => Promise<SignOutEverywhereResult>;
  revokeGrant?: (did: string) => Promise<void>;
  logRevokeFailure?: () => void;
}

async function revokeStoredOAuthGrant(did: string): Promise<void> {
  const client = await oauthClient();
  await client.revoke(did as never);
}

async function productionLock(
  did: string,
  work: () => Promise<SignOutEverywhereResult>,
): Promise<SignOutEverywhereResult> {
  return await requestLocalLock(did, work);
}

function logGenericRevokeFailure(): void {
  console.error('chatmo: could not revoke OAuth grant during sign-out-everywhere');
}

export function createSessionManagementService(deps: SessionManagementDeps = {}) {
  const appSessions = deps.appSessions ?? appSessionStore();
  const withLock = deps.withLock ?? productionLock;
  const revokeGrant = deps.revokeGrant ?? revokeStoredOAuthGrant;
  const logRevokeFailure = deps.logRevokeFailure ?? logGenericRevokeFailure;

  return {
    async revokeOtherSession(did: string, currentSid: string, actionId: string): Promise<boolean> {
      const sessions = await appSessions.listForDid(did, currentSid);
      const target = sessions.find((session) => session.id === actionId);
      if (target?.isCurrent) throw new CurrentSessionRevokeError();
      if (!target) return false;
      // The current app session always remains, so revoking another row must
      // never revoke the member's shared web OAuth grant.
      return appSessions.revokeForDid(did, actionId);
    },

    async signOutEverywhere(did: string): Promise<SignOutEverywhereResult> {
      return withLock(did, async () => {
        const destroyed = await appSessions.destroyAllForDid(did);
        clearViewerCaches(did);
        try {
          await revokeGrant(did);
          return { destroyed, grantRevoked: true };
        } catch {
          // Local sign-out is irreversible and authoritative. A remote revoke
          // failure is logged without PDS details and must not resurrect rows.
          logRevokeFailure();
          return { destroyed, grantRevoked: false };
        }
      });
    },
  };
}

const service = createSessionManagementService();

export function revokeOtherSession(
  did: string,
  currentSid: string,
  actionId: string,
): Promise<boolean> {
  return service.revokeOtherSession(did, currentSid, actionId);
}

export function signOutEverywhere(did: string): Promise<SignOutEverywhereResult> {
  return service.signOutEverywhere(did);
}
