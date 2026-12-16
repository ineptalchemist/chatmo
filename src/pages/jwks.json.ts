import type { APIRoute } from 'astro';
import { oauthClient } from '../server/oauth';

export const GET: APIRoute = async () => {
  const client = await oauthClient();
  return new Response(JSON.stringify(client.jwks), {
    headers: { 'content-type': 'application/json' },
  });
};
