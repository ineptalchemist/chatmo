// POST /logout: drops the app-session row, clears the sid cookie, and revokes the OAuth grant only when no other session remains for that DID.
// Covered by session.unit.test.ts and e2e/01-auth, 02-http.
import type { APIRoute } from 'astro';
import { requestLocalLock } from '@atproto/oauth-client-node';
import { oauthClient } from '../server/oauth';
import { clearViewerCaches } from '../server/space';
import { loadConfig } from '../server/config';
import { SIGN_IN_PATHS } from '../server/sign-in-messages';
import {
  SESSION_COOKIE,
  countAppSessionsForDid,
  destroyAppSession,
  sessionCookieDeleteOptions,
} from '../server/session';

// Sign out this browser: drop its app session row and clear the cookie. Only
// revoke the member's OAuth grant when no other app session remains for that
// DID, so signing out on one device does not disconnect the others.
export const POST: APIRoute = async ({ cookies }) => {
  const sid = cookies.get(SESSION_COOKIE)?.value;
  if (sid) {
    const did = await destroyAppSession(sid);
    if (did) {
      clearViewerCaches(did);
      // Serialize the count + revoke with the OAuth client's per-sub session
      // lock, so a concurrent callback cannot have a fresh grant revoked.
      await requestLocalLock(did, async () => {
        if ((await countAppSessionsForDid(did)) !== 0) return;
        try {
          const client = await oauthClient();
          await client.revoke(did as never);
        } catch {
          // The local session is gone; a failed or already-revoked grant must
          // not stop the sign-out redirect.
        }
      });
    }
  }
  const origin = loadConfig().origin;
  cookies.delete(SESSION_COOKIE, sessionCookieDeleteOptions(origin));
  cookies.delete('did', { path: '/' });
  return Response.redirect(origin + SIGN_IN_PATHS.signedOut, 302);
};
