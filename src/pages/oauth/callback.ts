import type { APIRoute } from 'astro';
import { oauthClient } from '../../server/oauth';
import { loadConfig } from '../../server/config';
import { SIGN_IN_PATHS } from '../../server/sign-in-messages';
import {
  SESSION_COOKIE,
  createAppSession,
  sessionCookieOptions,
} from '../../server/session';

export const GET: APIRoute = async ({ url, cookies }) => {
  const origin = loadConfig().origin;
  try {
    const client = await oauthClient();
    const { session } = await client.callback(url.searchParams);
    const { sid } = await createAppSession(session.did);
    cookies.set(SESSION_COOKIE, sid, sessionCookieOptions(origin));
    // The old unsigned DID cookie is no longer accepted.
    cookies.delete('did', { path: '/' });
  } catch {
    // Bad/expired OAuth state, denial or provider errors land back on the
    // sign-in page with a fixed message (no exception text or credentials).
    return Response.redirect(origin + SIGN_IN_PATHS.error('signin'), 302);
  }
  return Response.redirect(origin + '/stories', 302);
};
