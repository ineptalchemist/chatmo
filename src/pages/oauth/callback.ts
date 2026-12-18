import type { APIRoute } from 'astro';
import { oauthClient } from '../../server/oauth';
import { loadConfig } from '../../server/config';
import {
  SESSION_COOKIE,
  createAppSession,
  sessionCookieOptions,
} from '../../server/session';

export const GET: APIRoute = async ({ url, cookies }) => {
  const client = await oauthClient();
  const { session } = await client.callback(url.searchParams);
  const { sid } = await createAppSession(session.did);
  const origin = loadConfig().origin;
  cookies.set(SESSION_COOKIE, sid, sessionCookieOptions(origin));
  // The old unsigned DID cookie is no longer accepted.
  cookies.delete('did', { path: '/' });
  return Response.redirect(origin + '/', 302);
};
