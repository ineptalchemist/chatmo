import type { APIRoute } from 'astro';
import { oauthClient } from '../../server/oauth';
import { loadConfig } from '../../server/config';

export const GET: APIRoute = async ({ url, cookies }) => {
  const client = await oauthClient();
  const { session } = await client.callback(url.searchParams);
  cookies.set('did', session.did, { path: '/', httpOnly: true, sameSite: 'lax' });
  return Response.redirect(loadConfig().origin + '/', 302);
};
