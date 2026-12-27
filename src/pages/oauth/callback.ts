// GET /oauth/callback: verifies the oauth_bind cookie against OAuth state, exchanges the code server-side, sets the sid app-session cookie and redirects to /stories.
// Covered by oauth-binding.unit.test.ts, auth-errors.unit.test.ts and e2e/01-auth.
import type { APIRoute } from 'astro';
import { oauthClient } from '../../server/oauth';
import { clearViewerCaches } from '../../server/space';
import { loadConfig } from '../../server/config';
import {
  OAUTH_BIND_COOKIE,
  oauthBindCookieDeleteOptions,
  oauthStateMatchesBind,
} from '../../server/oauth-binding';
import { SIGN_IN_PATHS } from '../../server/sign-in-messages';
import { logAuthFailure } from '../../server/auth-errors';
import { stateStore } from '../../server/stores';
import {
  SESSION_COOKIE,
  createAppSession,
  sessionCookieOptions,
} from '../../server/session';

export const GET: APIRoute = async ({ url, cookies }) => {
  const origin = loadConfig().origin;
  const clearBind = () => cookies.delete(OAUTH_BIND_COOKIE, oauthBindCookieDeleteOptions(origin));
  try {
    const client = await oauthClient();
    // Verify the browser binding before client.callback: a missing or
    // mismatched cookie never exchanges the authorization code, so no OAuth
    // token grant or app session is created. The state row left behind stays
    // usable only with the matching cookie.
    const bound = await oauthStateMatchesBind(
      url.searchParams.get('state'),
      cookies.get(OAUTH_BIND_COOKIE)?.value,
      stateStore,
    );
    if (!bound) {
      logAuthFailure('callback-bind-missing-or-mismatch');
      clearBind();
      return Response.redirect(origin + SIGN_IN_PATHS.error('signin'), 302);
    }
    const { session } = await client.callback(url.searchParams);
    clearViewerCaches(session.did);
    const { sid } = await createAppSession(session.did);
    cookies.set(SESSION_COOKIE, sid, sessionCookieOptions(origin));
    // The old unsigned DID cookie is no longer accepted.
    cookies.delete('did', { path: '/' });
    clearBind();
  } catch (error) {
    logAuthFailure('callback', error);
    // Bad/expired OAuth state, denial or provider errors land back on the
    // sign-in page with a fixed message (no exception text or credentials).
    clearBind();
    return Response.redirect(origin + SIGN_IN_PATHS.error('signin'), 302);
  }
  return Response.redirect(origin + '/stories', 302);
};
